-- NGC shop board document store.
-- Plain Postgres only: no extensions and nothing that needs a paid plan.
-- Rollback: supabase/migrations/rollback/20270102013829_ngc_document_store.down.sql

-- Marks this database as the live or the test project. Set once.
create table public.ngc_environment (
  id boolean primary key default true check (id),
  environment text not null check (environment in ('live', 'test')),
  created_at timestamptz not null default now()
);

create table public.ngc_documents (
  key text primary key check (length(key) between 1 and 200),
  doc jsonb not null,
  revision bigint not null check (revision >= 0),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- One row per write, inserted by ngc_write_document in the same transaction.
create table public.ngc_document_history (
  id bigint generated always as identity primary key,
  key text not null references public.ngc_documents (key),
  revision bigint not null,
  doc jsonb not null,
  doc_bytes integer not null default 0,
  operation text not null check (operation in ('create', 'update', 'delete', 'restore')),
  source text not null default 'app',
  updated_at timestamptz not null,
  deleted_at timestamptz,
  unique (key, revision)
);

-- Index of the files kept in the private ngc-photos bucket.
create table public.ngc_photos (
  key text primary key check (length(key) between 1 and 300),
  content_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- RLS on with no policies: only the server's service role gets through.
alter table public.ngc_environment enable row level security;
alter table public.ngc_documents enable row level security;
alter table public.ngc_document_history enable row level security;
alter table public.ngc_photos enable row level security;

revoke all on table public.ngc_environment, public.ngc_documents, public.ngc_document_history, public.ngc_photos
  from public, anon, authenticated, service_role;
grant select, insert on table public.ngc_environment to service_role;
grant select, insert, update on table public.ngc_documents to service_role;
grant select, insert, delete on table public.ngc_document_history to service_role;
grant select, insert, update on table public.ngc_photos to service_role;

-- Refuses a caller meant for the other environment. With p_claim, an
-- unmarked database takes the caller's environment.
create function public.ngc_check_environment(p_environment text, p_claim boolean default false)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_environment text;
begin
  if p_environment is null or p_environment not in ('live', 'test') then
    raise exception 'ngc: environment must be live or test' using errcode = '22023';
  end if;
  select e.environment into v_environment from public.ngc_environment e;
  if v_environment is null and p_claim then
    insert into public.ngc_environment (environment) values (p_environment) on conflict (id) do nothing;
    select e.environment into v_environment from public.ngc_environment e;
  end if;
  if v_environment is not null and v_environment <> p_environment then
    raise exception 'ngc: this database is marked % but the caller expected %', v_environment, p_environment
      using errcode = '42501';
  end if;
  return v_environment;
end;
$$;

-- Reads one document. Pass the revision you hold to skip the body when unchanged.
create function public.ngc_read_document(p_environment text, p_key text, p_known_revision bigint default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row public.ngc_documents;
begin
  perform public.ngc_check_environment(p_environment, false);
  select d.* into v_row from public.ngc_documents d where d.key = p_key;
  if not found then
    return jsonb_build_object('status', 'missing', 'revision', null);
  end if;
  if v_row.deleted_at is not null then
    return jsonb_build_object('status', 'missing', 'revision', v_row.revision);
  end if;
  if p_known_revision is not null and p_known_revision = v_row.revision then
    return jsonb_build_object('status', 'unchanged', 'revision', v_row.revision);
  end if;
  return jsonb_build_object('status', 'ok', 'revision', v_row.revision, 'updated_at', v_row.updated_at, 'doc', v_row.doc);
end;
$$;

-- The only way documents change. Compare-and-set: the write happens only when
-- the stored revision equals p_expected_revision (null means the key is new).
-- p_delete soft-deletes. Writing to a deleted key restores it.
-- The document and its history row are written in one transaction.
create function public.ngc_write_document(
  p_environment text,
  p_key text,
  p_doc jsonb,
  p_expected_revision bigint,
  p_delete boolean default false,
  p_source text default 'app'
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  -- Full copies add up on the free plan's 500 MB, so each key keeps its newest
  -- 200 versions, up to about 16 MB of JSON, and always at least 5.
  c_keep constant integer := 200;
  c_keep_bytes constant bigint := 16777216;
  c_keep_min constant integer := 5;
  v_row public.ngc_documents;
  v_exists boolean;
  v_doc jsonb;
  v_doc_revision bigint;
  v_revision bigint;
  v_operation text;
  v_now timestamptz := clock_timestamp();
  v_deleted_at timestamptz;
begin
  perform public.ngc_check_environment(p_environment, true);

  select d.* into v_row from public.ngc_documents d where d.key = p_key for update;
  v_exists := found;

  if (v_exists and p_expected_revision is distinct from v_row.revision)
     or (not v_exists and p_expected_revision is not null) then
    return jsonb_build_object('status', 'conflict', 'revision', case when v_exists then v_row.revision end);
  end if;

  if p_delete then
    if not v_exists or v_row.deleted_at is not null then
      raise exception 'ngc: % does not exist', p_key using errcode = 'P0002';
    end if;
    v_doc := v_row.doc;
    v_deleted_at := v_now;
    v_operation := 'delete';
  else
    if p_doc is null or jsonb_typeof(p_doc) <> 'object' then
      raise exception 'ngc: document must be a JSON object' using errcode = '22023';
    end if;
    v_doc := p_doc;
    v_operation := case when not v_exists then 'create' when v_row.deleted_at is not null then 'restore' else 'update' end;
    -- Follow the counter inside the document when it has one, so the column
    -- matches the revision the API reports.
    if jsonb_typeof(v_doc -> 'revision') = 'number' and (v_doc ->> 'revision') ~ '^[0-9]{1,15}$' then
      v_doc_revision := (v_doc ->> 'revision')::bigint;
    end if;
  end if;

  if not v_exists then
    v_revision := coalesce(v_doc_revision, 1);
    insert into public.ngc_documents (key, doc, revision, updated_at)
    values (p_key, v_doc, v_revision, v_now)
    on conflict (key) do nothing;
    if not found then
      return jsonb_build_object('status', 'conflict', 'revision', (select d.revision from public.ngc_documents d where d.key = p_key));
    end if;
  else
    v_revision := greatest(v_row.revision + 1, coalesce(v_doc_revision, 0));
    update public.ngc_documents d
       set doc = v_doc, revision = v_revision, updated_at = v_now, deleted_at = v_deleted_at
     where d.key = p_key and d.revision = p_expected_revision;
  end if;

  insert into public.ngc_document_history (key, revision, doc, doc_bytes, operation, source, updated_at, deleted_at)
  values (p_key, v_revision, v_doc, octet_length(v_doc::text), v_operation, coalesce(p_source, 'app'), v_now, v_deleted_at);

  delete from public.ngc_document_history h
   where h.key = p_key
     and h.revision <= (
       select max(o.revision) from (
         select r.revision,
                row_number() over (order by r.revision desc) as n,
                sum(r.doc_bytes) over (order by r.revision desc) as total
           from public.ngc_document_history r
          where r.key = p_key
       ) o
        where o.n > c_keep or (o.n > c_keep_min and o.total > c_keep_bytes)
     );

  return jsonb_build_object('status', 'ok', 'revision', v_revision, 'updated_at', v_now, 'operation', v_operation);
end;
$$;

create function public.ngc_record_photo(p_environment text, p_key text, p_content_type text, p_size_bytes bigint, p_sha256 text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.ngc_check_environment(p_environment, true);
  insert into public.ngc_photos as p (key, content_type, size_bytes, sha256)
  values (p_key, p_content_type, p_size_bytes, p_sha256)
  on conflict (key) do update
    set content_type = excluded.content_type, size_bytes = excluded.size_bytes,
        sha256 = excluded.sha256, updated_at = now(), deleted_at = null;
  return jsonb_build_object('status', 'ok');
end;
$$;

create function public.ngc_list_photos(p_environment text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.ngc_check_environment(p_environment, false);
  return coalesce((select jsonb_agg(to_jsonb(p) order by p.key) from public.ngc_photos p), '[]'::jsonb);
end;
$$;

-- Everything in one statement, so documents, history, and photos agree.
create function public.ngc_export_snapshot(p_environment text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_environment text;
  v_result jsonb;
begin
  v_environment := public.ngc_check_environment(p_environment, false);
  select jsonb_build_object(
    'environment', v_environment,
    'taken_at', statement_timestamp(),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) order by d.key) from public.ngc_documents d), '[]'::jsonb),
    'history', coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from public.ngc_document_history h), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(to_jsonb(p) order by p.key) from public.ngc_photos p), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.ngc_check_environment(text, boolean) from public, anon, authenticated;
revoke all on function public.ngc_read_document(text, text, bigint) from public, anon, authenticated;
revoke all on function public.ngc_write_document(text, text, jsonb, bigint, boolean, text) from public, anon, authenticated;
revoke all on function public.ngc_record_photo(text, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.ngc_list_photos(text) from public, anon, authenticated;
revoke all on function public.ngc_export_snapshot(text) from public, anon, authenticated;

grant execute on function public.ngc_check_environment(text, boolean) to service_role;
grant execute on function public.ngc_read_document(text, text, bigint) to service_role;
grant execute on function public.ngc_write_document(text, text, jsonb, bigint, boolean, text) to service_role;
grant execute on function public.ngc_record_photo(text, text, text, bigint, text) to service_role;
grant execute on function public.ngc_list_photos(text) to service_role;
grant execute on function public.ngc_export_snapshot(text) to service_role;

notify pgrst, 'reload schema';
