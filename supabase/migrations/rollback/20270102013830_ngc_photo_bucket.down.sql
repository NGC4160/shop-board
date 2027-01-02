-- Rolls back 20270102013830_ngc_photo_bucket.sql.
-- Supabase blocks deleting buckets with SQL. Empty and delete the ngc-photos
-- bucket in the dashboard (Storage) or with the Storage API. This step only
-- keeps the bucket private and stops new uploads until then.

update storage.buckets
   set public = false,
       file_size_limit = 0
 where id = 'ngc-photos';
