-- Rollback for 202612090011_phase10_avatar_storage.sql
-- Removes the avatar policies only. Supabase blocks direct SQL deletion of storage
-- buckets/objects: to remove the bucket itself, empty and delete it from
-- Dashboard -> Storage (or via the Storage API). Existing profiles.avatar_url values
-- are untouched.
DROP POLICY IF EXISTS "avatars_select_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "avatars_insert_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "avatars_update_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "avatars_delete_own_folder" ON storage.objects;
