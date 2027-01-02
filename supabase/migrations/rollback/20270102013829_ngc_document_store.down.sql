-- Rolls back 20270102013829_ngc_document_store.sql.
-- This deletes every stored document. Run scripts/export-supabase.ts first.

drop function if exists public.ngc_export_snapshot(text);
drop function if exists public.ngc_list_photos(text);
drop function if exists public.ngc_record_photo(text, text, text, bigint, text);
drop function if exists public.ngc_write_document(text, text, jsonb, bigint, boolean, text);
drop function if exists public.ngc_read_document(text, text, bigint);
drop function if exists public.ngc_check_environment(text, boolean);

drop table if exists public.ngc_photos;
drop table if exists public.ngc_document_history;
drop table if exists public.ngc_documents;
drop table if exists public.ngc_environment;

notify pgrst, 'reload schema';
