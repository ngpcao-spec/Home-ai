-- Run against a local database only. Direct storage rows model the Storage service in this test.
begin;

insert into auth.users (id, raw_user_meta_data)
values ('b1eec000-0000-4000-8000-000000000001', '{}'),
       ('b1eec000-0000-4000-8000-000000000002', '{}'),
       ('b1eec000-0000-4000-8000-000000000003', '{}');
insert into lamthem.profiles (user_id, display_name)
values ('b1eec000-0000-4000-8000-000000000001', 'Recette photo 1'),
       ('b1eec000-0000-4000-8000-000000000002', 'Recette photo 2');

do $$
begin
  if not exists (
    select 1 from storage.buckets
    where id = 'lamthem-profile-photos' and not public
      and file_size_limit = 430080 and allowed_mime_types = array['image/jpeg']
  ) then raise exception 'Expected a private bucket with JPEG and size limits'; end if;
end;
$$;

set local role authenticated;
set local "request.jwt.claim.sub" = 'b1eec000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"b1eec000-0000-4000-8000-000000000001","role":"authenticated"}';

do $$
declare
  path constant text := 'b1eec000-0000-4000-8000-000000000001/photo.jpg';
begin
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('lamthem-profile-photos', path, auth.uid()::text, '{"size":100}');
  insert into storage.objects (bucket_id, name, owner_id, metadata)
  values ('lamthem-profile-photos', path, auth.uid()::text, '{"size":200}')
  on conflict (bucket_id, name) do update set metadata = excluded.metadata;

  if (select count(*) from storage.objects where bucket_id = 'lamthem-profile-photos'
      and name = path and metadata->>'size' = '200') <> 1 then
    raise exception 'The owner must be able to read and replace their single photo';
  end if;

  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('lamthem-profile-photos', auth.uid()::text || '/other.jpg', auth.uid()::text);
    raise exception 'A second filename was allowed';
  exception when insufficient_privilege then null;
  end;

  begin
    update storage.objects set owner_id = 'b1eec000-0000-4000-8000-000000000002'
    where bucket_id = 'lamthem-profile-photos' and name = path;
    raise exception 'Reassigning a photo was allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local "request.jwt.claim.sub" = 'b1eec000-0000-4000-8000-000000000002';
set local "request.jwt.claims" = '{"sub":"b1eec000-0000-4000-8000-000000000002","role":"authenticated"}';

do $$
declare
  path constant text := 'b1eec000-0000-4000-8000-000000000001/photo.jpg';
begin
  if exists (select 1 from storage.objects where bucket_id = 'lamthem-profile-photos' and name = path) then
    raise exception 'Another account can read the photo';
  end if;
  update storage.objects set metadata = '{}' where bucket_id = 'lamthem-profile-photos' and name = path;
  if found then raise exception 'Another account modified the photo'; end if;
  delete from storage.objects where bucket_id = 'lamthem-profile-photos' and name = path;
  if found then raise exception 'Another account deleted the photo'; end if;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('lamthem-profile-photos', path, auth.uid()::text);
    raise exception 'Another account used the owner path';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local "request.jwt.claim.sub" = 'b1eec000-0000-4000-8000-000000000003';
set local "request.jwt.claims" = '{"sub":"b1eec000-0000-4000-8000-000000000003","role":"authenticated"}';
do $$
begin
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('lamthem-profile-photos', auth.uid()::text || '/photo.jpg', auth.uid()::text);
    raise exception 'An account without a Làm Thêm profile uploaded a photo';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local "request.jwt.claim.sub" = 'b1eec000-0000-4000-8000-000000000001';
set local "request.jwt.claims" = '{"sub":"b1eec000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":true}';
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'lamthem-profile-photos') then
    raise exception 'An anonymous Auth session can read the photo';
  end if;
end;
$$;

set local role anon;
do $$
begin
  if exists (select 1 from storage.objects where bucket_id = 'lamthem-profile-photos') then
    raise exception 'The anon role can read the photo';
  end if;
end;
$$;

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"b1eec000-0000-4000-8000-000000000001","role":"authenticated"}';
do $$
begin
  delete from storage.objects
  where bucket_id = 'lamthem-profile-photos' and name = auth.uid()::text || '/photo.jpg';
  if not found then raise exception 'The owner cannot delete the photo'; end if;
end;
$$;

rollback;