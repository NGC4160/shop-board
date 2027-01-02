-- Private bucket for technician and chat photos. No storage policies are
-- added, so only the server's service role can read or write it.
-- The app accepts photos up to 3.5 MB.
-- Rollback: supabase/migrations/rollback/20270102013830_ngc_photo_bucket.down.sql

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ngc-photos', 'ngc-photos', false, 5242880, array['image/*'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
