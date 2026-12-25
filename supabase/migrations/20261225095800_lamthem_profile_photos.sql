-- One private profile photo per Làm Thêm account. Replace the object through Storage.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('lamthem-profile-photos', 'lamthem-profile-photos', false, 430080, array['image/jpeg']);

create policy lamthem_profile_photos_own on storage.objects
  for all to authenticated
  using (
    bucket_id = 'lamthem-profile-photos'
    and owner_id = (select auth.uid())::text
    and name = (select auth.uid())::text || '/photo.jpg'
    and exists (select 1 from lamthem.profiles where user_id = (select auth.uid()))
  )
  with check (
    bucket_id = 'lamthem-profile-photos'
    and owner_id = (select auth.uid())::text
    and name = (select auth.uid())::text || '/photo.jpg'
    and exists (select 1 from lamthem.profiles where user_id = (select auth.uid()))
  );