begin;

set local lock_timeout = '250ms';
set local statement_timeout = '5s';
set local idle_in_transaction_session_timeout = '5s';

create table lamthem.categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_vi text not null,
  active boolean not null default true,
  sort_order smallint not null unique
);

create table lamthem.activities (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references lamthem.categories(id),
  code text not null unique,
  name_vi text not null,
  active boolean not null default true,
  sort_order smallint not null,
  unique (category_id, sort_order)
);

create table lamthem.worker_activities (
  worker_id uuid not null,
  activity_id uuid not null references lamthem.activities(id),
  min_hourly_vnd bigint check (min_hourly_vnd >= 0),
  active boolean not null default true,
  experience text,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default statement_timestamp(),
  updated_at timestamptz not null default statement_timestamp(),
  primary key (worker_id, activity_id)
);

create index worker_activities_by_activity on lamthem.worker_activities (activity_id, active, min_hourly_vnd);

-- Initial catalogue from CATALOGUE.csv. Codes stay stable as labels evolve.
insert into lamthem.categories (code, name_vi, sort_order)
values ('food', 'Nhà hàng', 1), ('hotel', 'Khách sạn', 2), ('home', 'Dịch vụ tại nhà', 3),
  ('event', 'Sự kiện', 4), ('shop', 'Bán hàng', 5), ('handling', 'Bốc xếp', 6),
  ('delivery', 'Giao hàng', 7), ('education', 'Giáo dục', 8), ('pets', 'Chăm sóc thú cưng', 9),
  ('tourism', 'Du lịch', 10), ('media', 'Đa phương tiện', 11), ('office', 'Văn phòng', 12),
  ('promotion', 'Quảng bá', 13);

insert into lamthem.activities (category_id, code, name_vi, sort_order)
select c.id, item.code, item.name_vi, item.sort_order
from (values
  ('food', 'restaurant_service', 'Phục vụ nhà hàng', 1),
  ('food', 'dishwashing', 'Rửa bát', 2),
  ('food', 'kitchen_help', 'Phụ bếp', 3),
  ('food', 'barista', 'Pha chế', 4),
  ('food', 'cashier', 'Thu ngân', 5),
  ('hotel', 'reception', 'Lễ tân', 1),
  ('hotel', 'housekeeping', 'Dọn phòng', 2),
  ('hotel', 'porter', 'Hỗ trợ hành lý', 3),
  ('home', 'home_cleaning', 'Dọn dẹp nhà cửa', 1),
  ('home', 'ironing', 'Ủi quần áo', 2),
  ('home', 'errands', 'Đi chợ hộ', 3),
  ('event', 'event_service', 'Phục vụ tiệc', 1),
  ('event', 'welcome', 'Đón khách', 2),
  ('event', 'setup', 'Lắp đặt sự kiện', 3),
  ('event', 'decor', 'Trang trí', 4),
  ('shop', 'sales', 'Bán hàng', 1),
  ('shop', 'inventory', 'Kiểm kê', 2),
  ('shop', 'stock', 'Sắp xếp hàng hóa', 3),
  ('handling', 'moving', 'Chuyển nhà', 1),
  ('handling', 'packing', 'Đóng gói', 2),
  ('handling', 'loading', 'Bốc xếp hàng hóa', 3),
  ('delivery', 'meals', 'Giao đồ ăn', 1),
  ('delivery', 'parcel', 'Giao bưu kiện', 2),
  ('delivery', 'documents', 'Giao tài liệu', 3),
  ('education', 'tutoring', 'Gia sư', 1),
  ('education', 'languages', 'Dạy ngoại ngữ', 2),
  ('pets', 'walking', 'Dắt chó đi dạo', 1),
  ('pets', 'sitting', 'Trông thú cưng', 2),
  ('tourism', 'companion', 'Đồng hành cùng du khách', 1),
  ('tourism', 'translation', 'Phiên dịch', 2),
  ('media', 'photo', 'Chụp ảnh', 1),
  ('media', 'video', 'Quay video', 2),
  ('media', 'content', 'Sáng tạo nội dung', 3),
  ('office', 'data_entry', 'Nhập liệu', 1),
  ('office', 'assistant', 'Hỗ trợ hành chính', 2),
  ('promotion', 'flyers', 'Phát tờ rơi', 1),
  ('promotion', 'animation', 'Hoạt náo', 2)
) as item(category_code, code, name_vi, sort_order)
join lamthem.categories as c on c.code = item.category_code;

alter table lamthem.categories enable row level security;
alter table lamthem.categories force row level security;
alter table lamthem.activities enable row level security;
alter table lamthem.activities force row level security;
alter table lamthem.worker_activities enable row level security;
alter table lamthem.worker_activities force row level security;

create policy catalogue_for_members on lamthem.categories
  for select to authenticated
  using ((select exists(select 1 from lamthem.profiles where user_id = (select auth.uid()))));

create policy catalogue_for_members on lamthem.activities
  for select to authenticated
  using ((select exists(select 1 from lamthem.profiles where user_id = (select auth.uid()))));

create policy own_worker_activities on lamthem.worker_activities
  for all to authenticated
  using (
    worker_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  )
  with check (
    worker_id = (select auth.uid())
    and (select coalesce(auth.jwt() ->> 'is_anonymous', 'false')) = 'false'
  );

revoke all on lamthem.categories, lamthem.activities, lamthem.worker_activities
  from public, anon, authenticated, service_role;
grant select on lamthem.categories, lamthem.activities to authenticated;
grant select (worker_id, activity_id, min_hourly_vnd, active),
  insert (worker_id, activity_id, min_hourly_vnd, active),
  update (min_hourly_vnd, active), delete on lamthem.worker_activities to authenticated;

create trigger lamthem_worker_activity_version
  before update on lamthem.worker_activities
  for each row execute function lamthem.advance_profile_version();

create function public.lamthem_get_worker_activities(p_expected_user_id uuid)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  selection jsonb;
  catalogue jsonb;
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id
    or coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false'
    or not exists (select 1 from lamthem.profiles where user_id = owner_id) then
    raise exception using errcode = '42501', message = 'LAMTHEM_SIGN_IN_REQUIRED';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'activity_id', w.activity_id, 'active', w.active, 'min_hourly_vnd', w.min_hourly_vnd::text
  ) order by w.activity_id), '[]'::jsonb)
  into selection
  from lamthem.worker_activities w where w.worker_id = owner_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'name_vi', a.name_vi, 'category_code', c.code, 'category_name_vi', c.name_vi,
    'available', a.active and c.active
  ) order by c.sort_order, a.sort_order), '[]'::jsonb)
  into catalogue
  from lamthem.activities a
  join lamthem.categories c on c.id = a.category_id
  left join lamthem.worker_activities w on w.activity_id = a.id and w.worker_id = owner_id
  where (a.active and c.active) or w.activity_id is not null;

  return jsonb_build_object('user_id', owner_id, 'catalogue', catalogue, 'activities', selection,
    'revision', encode(sha256(convert_to(selection::text, 'UTF8')), 'hex'));
end;
$$;

create function public.lamthem_save_worker_activities(
  p_expected_user_id uuid, p_revision text, p_activities jsonb
)
returns jsonb
language plpgsql security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved jsonb;
  selection jsonb;
begin
  if owner_id is null or owner_id is distinct from p_expected_user_id
    or coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false' then
    raise exception using errcode = '42501', message = 'LAMTHEM_SIGN_IN_REQUIRED';
  end if;
  if p_revision is null or p_revision !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_activities) is distinct from 'array' then
    raise exception using errcode = '22023', message = 'LAMTHEM_ACTIVITY_INVALID';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('lamthem.worker_activities:' || owner_id::text, 0));
  saved := public.lamthem_get_worker_activities(owner_id);

  -- Text carries the entire bigint range without rounding amounts in JavaScript.
  if jsonb_array_length(p_activities) > (select count(*) from lamthem.activities)
    or exists (
      select 1 from jsonb_array_elements(p_activities) as item
      where jsonb_typeof(item) <> 'object' or not (item ?& array['activity_id', 'active', 'min_hourly_vnd'])
        or jsonb_typeof(item -> 'activity_id') <> 'string'
        or (item ->> 'activity_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or jsonb_typeof(item -> 'active') <> 'boolean'
        or (item -> 'min_hourly_vnd' <> 'null'::jsonb and (
          jsonb_typeof(item -> 'min_hourly_vnd') <> 'string'
          or (item ->> 'min_hourly_vnd') !~ '^(0|[1-9][0-9]{0,18})$'
        ))
    ) then
    raise exception using errcode = '22023', message = 'LAMTHEM_ACTIVITY_INVALID';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_activities) as item
    where (item ->> 'min_hourly_vnd')::numeric > 9223372036854775807
  ) or (
    select count(distinct item ->> 'activity_id') from jsonb_array_elements(p_activities) as item
  ) <> jsonb_array_length(p_activities) then
    raise exception using errcode = '22023', message = 'LAMTHEM_ACTIVITY_INVALID';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'activity_id', item -> 'activity_id', 'active', item -> 'active', 'min_hourly_vnd', item -> 'min_hourly_vnd'
  ) order by (item ->> 'activity_id')::uuid), '[]'::jsonb)
  into selection
  from jsonb_array_elements(p_activities) item;

  -- The same payload can be retried after a response is lost.
  if selection = saved -> 'activities' then return saved; end if;
  if p_revision <> saved ->> 'revision' then
    raise exception using errcode = '40001', message = 'LAMTHEM_ACTIVITY_VERSION_CONFLICT';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(selection) as incoming(activity_id uuid, active boolean)
    left join lamthem.activities a on a.id = incoming.activity_id
    left join lamthem.categories c on c.id = a.category_id
    left join lamthem.worker_activities w on w.worker_id = owner_id and w.activity_id = a.id
    where a.id is null or (not (a.active and c.active) and (w.activity_id is null or (incoming.active and not w.active)))
  ) then
    raise exception using errcode = '22023', message = 'LAMTHEM_ACTIVITY_UNAVAILABLE';
  end if;

  delete from lamthem.worker_activities w
  where w.worker_id = owner_id and not exists (
    select 1 from jsonb_to_recordset(selection) as incoming(activity_id uuid) where incoming.activity_id = w.activity_id
  );

  insert into lamthem.worker_activities as w (worker_id, activity_id, min_hourly_vnd, active)
  select owner_id, incoming.activity_id, incoming.min_hourly_vnd, incoming.active
  from jsonb_to_recordset(selection) as incoming(activity_id uuid, min_hourly_vnd bigint, active boolean)
  on conflict (worker_id, activity_id) do update set active = excluded.active, min_hourly_vnd = excluded.min_hourly_vnd
  where (w.active, w.min_hourly_vnd) is distinct from (excluded.active, excluded.min_hourly_vnd);

  return public.lamthem_get_worker_activities(owner_id);
end;
$$;

-- For future matching. For a flat rate, use the total amount for this worker
-- and all minutes. For an hourly offer use the hourly amount and 60 minutes.
create function lamthem.worker_activity_accepts_offer(
  p_worker_active boolean, p_catalogue_active boolean, p_min_hourly_vnd bigint,
  p_offer_vnd bigint, p_offer_minutes integer default 60
)
returns boolean
language sql immutable security invoker
set search_path = ''
as $$
  select coalesce(p_worker_active and p_catalogue_active and p_offer_vnd >= 0 and p_offer_minutes > 0
    and (p_min_hourly_vnd is null or p_offer_vnd::numeric * 60 >= p_min_hourly_vnd::numeric * p_offer_minutes), false);
$$;

revoke all on function lamthem.worker_activity_accepts_offer(boolean, boolean, bigint, bigint, integer)
  from public, anon, authenticated, service_role;
revoke all on function public.lamthem_get_worker_activities(uuid),
  public.lamthem_save_worker_activities(uuid, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.lamthem_get_worker_activities(uuid),
  public.lamthem_save_worker_activities(uuid, text, jsonb) to authenticated;

-- The only preexisting target of foreign-key DDL is the Làm Thêm profile table.
lock table only lamthem.profiles in share row exclusive mode nowait;
alter table lamthem.worker_activities add constraint worker_activities_worker_id_fkey
  foreign key (worker_id) references lamthem.profiles(user_id) on delete cascade;

commit;
