begin;

set local lock_timeout = '250ms';

-- Private matching data. Booking and reputation writers belong to their own phases.
create table lamthem.match_reference_locations (
  worker_id uuid primary key,
  address_label text not null check (char_length(trim(address_label)) between 1 and 240),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180)
);

create table lamthem.match_job_locations (
  job_id uuid not null,
  job_revision integer not null check (job_revision > 0),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  primary key (job_id, job_revision)
);

create table lamthem.match_worker_status (
  worker_id uuid primary key,
  suspended boolean not null default false,
  worker_average numeric check (worker_average between 1 and 5),
  worker_review_count integer not null default 0 check (worker_review_count >= 0),
  check ((worker_average is null) = (worker_review_count = 0))
);

create table lamthem.match_favorites (
  requester_id uuid not null,
  worker_id uuid not null,
  primary key (requester_id, worker_id),
  check (requester_id <> worker_id)
);
create index match_favorites_worker_idx on lamthem.match_favorites (worker_id);

create table lamthem.match_bookings (
  worker_id uuid not null,
  job_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  primary key (worker_id, job_id, starts_at)
);
create index match_bookings_job_idx on lamthem.match_bookings (job_id);
create index match_bookings_worker_start_idx on lamthem.match_bookings (worker_id, starts_at, ends_at);

-- An authorized future source may confirm or reject the indispensable requirements
-- for this exact job revision. An absent fact is neither approval nor rejection.
create table lamthem.match_requirement_checks (
  job_id uuid not null,
  job_revision integer not null check (job_revision > 0),
  worker_id uuid not null,
  satisfied boolean not null,
  primary key (job_id, job_revision, worker_id)
);
create index match_requirement_checks_worker_idx on lamthem.match_requirement_checks (worker_id);

-- A trusted boundary may contain several polygons (longitude, latitude).
create table lamthem.match_zones (
  code text primary key check (code = 'nha_trang'),
  boundary polygon[] not null check (cardinality(boundary) > 0 and array_position(boundary, null::polygon) is null)
);

alter table lamthem.match_reference_locations enable row level security;
alter table lamthem.match_reference_locations force row level security;
alter table lamthem.match_job_locations enable row level security;
alter table lamthem.match_job_locations force row level security;
alter table lamthem.match_worker_status enable row level security;
alter table lamthem.match_worker_status force row level security;
alter table lamthem.match_favorites enable row level security;
alter table lamthem.match_favorites force row level security;
alter table lamthem.match_bookings enable row level security;
alter table lamthem.match_bookings force row level security;
alter table lamthem.match_requirement_checks enable row level security;
alter table lamthem.match_requirement_checks force row level security;
alter table lamthem.match_zones enable row level security;
alter table lamthem.match_zones force row level security;

revoke all on lamthem.match_reference_locations, lamthem.match_job_locations, lamthem.match_worker_status,
  lamthem.match_favorites, lamthem.match_bookings, lamthem.match_requirement_checks, lamthem.match_zones
  from public, anon, authenticated, service_role;

create policy own_match_reference_location on lamthem.match_reference_locations for all to authenticated
  using (worker_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false')
  with check (worker_id = (select auth.uid()) and (select coalesce(auth.jwt()->>'is_anonymous','false')) = 'false');
grant select (worker_id,address_label), insert (worker_id,address_label,latitude,longitude),
  update (address_label,latitude,longitude), delete on lamthem.match_reference_locations to authenticated;

create function public.lamthem_match_reference(p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
begin
  if p_owner is null or p_owner is distinct from auth.uid()
    or coalesce(auth.jwt()->>'is_anonymous','false') <> 'false' then
    raise exception 'LAMTHEM_MATCH_FORBIDDEN' using errcode = '42501';
  end if;
  return jsonb_build_object('owner', p_owner, 'label', (select address_label from lamthem.match_reference_locations
    where worker_id = p_owner));
end $$;

create function public.lamthem_set_match_reference(p_owner uuid, p_label text, p_latitude double precision, p_longitude double precision)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform public.lamthem_match_reference(p_owner);
  if p_label is null and p_latitude is null and p_longitude is null then
    delete from lamthem.match_reference_locations where worker_id = p_owner;
  else
    if p_label is null or char_length(trim(p_label)) not between 1 and 240
      or p_latitude is null or p_latitude not between -90 and 90
      or p_longitude is null or p_longitude not between -180 and 180 then
      raise exception 'LAMTHEM_MATCH_LOCATION_INVALID' using errcode = '22023';
    end if;
    insert into lamthem.match_reference_locations (worker_id,address_label,latitude,longitude)
      values (p_owner,trim(p_label),p_latitude,p_longitude)
      on conflict (worker_id) do update set address_label = trim(p_label), latitude = p_latitude, longitude = p_longitude;
  end if;
  return public.lamthem_match_reference(p_owner);
end $$;

-- A point belongs to one explicitly confirmed version of an owned request.
create function lamthem.set_match_job_location(p_owner uuid, p_job_id uuid, p_revision integer,
  p_latitude double precision, p_longitude double precision)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform lamthem.recruitment_actor(p_owner);
  if not exists (
    select from lamthem.jobs j join lamthem.job_locations l on l.job_id = j.id
    where j.id = p_job_id and j.requester_id = p_owner and j.state = 'confirmed'
      and j.version = p_revision and trim(l.address_snapshot) <> ''
  ) then
    raise exception 'LAMTHEM_MATCH_FORBIDDEN' using errcode = '42501';
  end if;
  if p_latitude is null or p_latitude not between -90 and 90
    or p_longitude is null or p_longitude not between -180 and 180 then
    raise exception 'LAMTHEM_MATCH_LOCATION_INVALID' using errcode = '22023';
  end if;
  insert into lamthem.match_job_locations (job_id,job_revision,latitude,longitude)
    values (p_job_id,p_revision,p_latitude,p_longitude) on conflict do nothing;
  if not found and not exists (select from lamthem.match_job_locations
    where job_id = p_job_id and job_revision = p_revision and latitude = p_latitude and longitude = p_longitude) then
    raise exception 'LAMTHEM_MATCH_LOCATION_FIXED' using errcode = '40001';
  end if;
  return jsonb_build_object('owner',p_owner,'located',true);
end $$;

create function public.lamthem_set_match_job_location(p_owner uuid, p_job_id uuid, p_revision integer,
  p_latitude double precision, p_longitude double precision)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.set_match_job_location(p_owner,p_job_id,p_revision,p_latitude,p_longitude)
$$;

create function lamthem.match_candidate_key(p_context uuid, p_worker uuid)
returns text language sql immutable strict set search_path = '' as $$
  select encode(sha256(convert_to(p_context::text || ':' || p_worker::text,'UTF8')),'hex')
$$;

create function lamthem.list_match_favorites(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  saved jsonb;
begin
  perform lamthem.recruitment_actor(p_owner);
  select jsonb_agg(jsonb_build_object('id',lamthem.match_candidate_key(p_owner,f.worker_id),
    'name',p.display_name) order by p.display_name,f.worker_id)
  into saved from lamthem.match_favorites f join lamthem.profiles p on p.user_id = f.worker_id
  where f.requester_id = p_owner;
  return jsonb_build_object('owner',p_owner,'items',coalesce(saved,'[]'::jsonb));
end $$;

create function lamthem.set_match_favorite(p_owner uuid, p_job_id uuid, p_candidate text, p_favorite boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  job_activity uuid;
  candidate_id uuid;
begin
  perform lamthem.recruitment_actor(p_owner);
  if p_candidate is null or p_candidate !~ '^[0-9a-f]{64}$' or p_favorite is null
    or (p_favorite and p_job_id is null) then
    raise exception 'LAMTHEM_MATCH_FAVORITE_INVALID' using errcode = '22023';
  end if;

  if p_job_id is not null then
    select j.activity_id into job_activity from lamthem.jobs j
      where j.id = p_job_id and j.requester_id = p_owner and j.state = 'confirmed';
    if not found then raise exception 'LAMTHEM_MATCH_FORBIDDEN' using errcode = '42501'; end if;
  end if;

  if p_favorite then
    select w.worker_id into candidate_id from lamthem.worker_activities w
      where w.activity_id = job_activity and w.active and w.worker_id <> p_owner
        and lamthem.match_candidate_key(p_job_id,w.worker_id) = p_candidate;
    if not found then raise exception 'LAMTHEM_MATCH_FORBIDDEN' using errcode = '42501'; end if;
    insert into lamthem.match_favorites (requester_id,worker_id) values (p_owner,candidate_id) on conflict do nothing;
  else
    delete from lamthem.match_favorites f where f.requester_id = p_owner
      and lamthem.match_candidate_key(coalesce(p_job_id,p_owner),f.worker_id) = p_candidate;
  end if;
  return jsonb_build_object('owner',p_owner,'favorite',p_favorite);
end $$;

create function public.lamthem_match_favorites(p_owner uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.list_match_favorites(p_owner)
$$;

create function public.lamthem_set_match_favorite(p_owner uuid, p_job_id uuid, p_candidate text, p_favorite boolean)
returns jsonb language sql security invoker set search_path = '' as $$
  select lamthem.set_match_favorite(p_owner,p_job_id,p_candidate,p_favorite)
$$;

-- The Edge function authenticates the requester before passing p_actor.
-- Coordinates stay in PostgreSQL. Compare every slot within one statement snapshot.
create function lamthem.match_snapshot(p_actor uuid, p_job_id uuid, p_radius text, p_mode text,
  p_expand_favorites boolean, p_now timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  request_row lamthem.jobs%rowtype;
  mission_point lamthem.match_job_locations%rowtype;
  mission_activity text;
  local_today date := (p_now at time zone 'Asia/Ho_Chi_Minh')::date;
  first_start timestamptz;
  last_end timestamptz;
  live_end timestamptz;
  slot_seconds numeric;
  slots_valid boolean;
  same_day boolean;
  needs_live boolean;
  needs_planning boolean;
  remaining integer;
  chosen_mode text;
  radius_m integer;
  zone_boundary polygon[];
  query_started timestamptz := clock_timestamp();
  results jsonb;
begin
  select * into request_row from lamthem.jobs where id = p_job_id and requester_id = p_actor;
  if not found then raise exception 'LAMTHEM_MATCH_FORBIDDEN' using errcode = '42501'; end if;
  if request_row.state <> 'confirmed' then return jsonb_build_object('status','unconfirmed'); end if;
  if nullif(trim(request_row.description),'') is null or request_row.headcount is null or request_row.pay_vnd is null
    or request_row.pay_type is null or request_row.timing is null
    or not exists (select from lamthem.job_locations where job_id = p_job_id and trim(address_snapshot) <> '') then
    return jsonb_build_object('status','incomplete');
  end if;
  select a.name_vi into mission_activity from lamthem.activities a
    join lamthem.categories c on c.id = a.category_id where a.id = request_row.activity_id and a.active and c.active;
  if not found then return jsonb_build_object('status','activity_unavailable'); end if;

  select min(starts_at), max(ends_at), sum(extract(epoch from ends_at - starts_at)),
    bool_and(ends_at > starts_at and (previous_end is null or starts_at >= previous_end)
      and ends_at at time zone 'Asia/Ho_Chi_Minh' <= date_trunc('day', starts_at at time zone 'Asia/Ho_Chi_Minh') + interval '1 day'),
    bool_and((starts_at at time zone 'Asia/Ho_Chi_Minh')::date = local_today)
  into first_start, last_end, slot_seconds, slots_valid, same_day
  from (
    select s.*, lag(ends_at) over (order by starts_at) as previous_end
    from lamthem.job_slots s where job_id = p_job_id
  ) slots;
  if first_start is null or slots_valid is distinct from true then return jsonb_build_object('status','incomplete'); end if;
  if first_start <= p_now then return jsonb_build_object('status','started'); end if;
  needs_live := request_row.timing = 'instant';
  if needs_live and (first_start at time zone 'Asia/Ho_Chi_Minh')::date <> local_today then
    return jsonb_build_object('status','instant_day_required');
  end if;
  needs_planning := not needs_live or not same_day;
  if needs_live then
    if same_day then
      live_end := last_end;
    else
      select ends_at into live_end from lamthem.job_slots where job_id = p_job_id and starts_at = first_start;
    end if;
  end if;

  chosen_mode := coalesce(p_mode, request_row.mode, 'manual');
  if chosen_mode not in ('manual','favorites','auto')
    or p_radius is null or p_radius not in ('1000','3000','5000','10000','15000','20000','nha_trang') then
    raise exception 'LAMTHEM_MATCH_CRITERIA_INVALID' using errcode = '22023';
  end if;
  select * into mission_point from lamthem.match_job_locations where job_id = p_job_id and job_revision = request_row.version;
  if not found then return jsonb_build_object('status','job_location_required'); end if;
  if p_radius = 'nha_trang' then
    select boundary into zone_boundary from lamthem.match_zones where code = 'nha_trang';
    if not found then return jsonb_build_object('status','zone_unavailable'); end if;
  else
    radius_m := p_radius::integer;
  end if;

  select greatest(0, request_row.headcount - count(distinct b.worker_id))::integer into remaining
    from lamthem.match_bookings b where b.job_id = p_job_id;

  with slots as materialized (
    select starts_at, ends_at, starts_at at time zone 'Asia/Ho_Chi_Minh' as local_start,
      ends_at at time zone 'Asia/Ho_Chi_Minh' as local_end,
      needs_live and (same_day or starts_at = first_start) as is_immediate
    from lamthem.job_slots s where s.job_id = p_job_id
  ), declared_activity as materialized (
    select w.worker_id, w.min_hourly_vnd from lamthem.worker_activities w
      where w.activity_id = request_row.activity_id and w.active
  ), activity as materialized (
    select w.worker_id, w.min_hourly_vnd, p.display_name, p.avatar_url, p.radius_m as worker_radius,
      m.worker_average, coalesce(m.worker_review_count,0) as worker_review_count,
      f.worker_id is not null as favorite
    from declared_activity w join lamthem.profiles p on p.user_id = w.worker_id
    left join lamthem.match_worker_status m on m.worker_id = w.worker_id
    left join lamthem.match_favorites f on f.requester_id = p_actor and f.worker_id = w.worker_id
    where w.worker_id <> p_actor
      and not coalesce(m.suspended, false) and (chosen_mode <> 'favorites' or p_expand_favorites or f.worker_id is not null)
  ), payable as materialized (
    select * from activity w where w.min_hourly_vnd is null
      or (request_row.pay_type = 'hourly' and request_row.pay_vnd >= w.min_hourly_vnd)
      or (request_row.pay_type = 'fixed' and request_row.pay_vnd::numeric * 3600 >= w.min_hourly_vnd::numeric * slot_seconds)
  ), available as materialized (
    select w.*, g.latitude as live_latitude, g.longitude as live_longitude,
      r.latitude as reference_latitude, r.longitude as reference_longitude
    from payable w
    left join lamthem.live_availability g on needs_live and g.user_id = w.worker_id
      and g.started_at <= p_now and g.ends_at > p_now and g.ends_at >= live_end
      and g.located_at between g.started_at - interval '2 minutes' and least(p_now, g.started_at + interval '30 seconds')
    left join lamthem.match_reference_locations r on needs_planning and r.worker_id = w.worker_id
    where (not needs_live or g.user_id is not null)
      and (not needs_planning or not exists (
        select from slots s
        left join lamthem.schedule_rules e on e.user_id = w.worker_id and e.day_key = to_char(s.local_start, 'YYYY-MM-DD')
        left join lamthem.schedule_rules week on week.user_id = w.worker_id and week.day_key = extract(isodow from s.local_start)::text
        where not s.is_immediate and not coalesce((select range_agg(tsrange(
            s.local_start::date + (v->>'start')::time, s.local_start::date + (v->>'end')::time, '[)'
          )) @> tsrange(s.local_start,s.local_end,'[)') from jsonb_array_elements(coalesce(e.slots,week.slots)) v), false)
      ))
  ), unbooked as materialized (
    select w.* from available w where not exists (
      select from slots s join lamthem.match_bookings b on b.worker_id = w.worker_id
        and b.starts_at < s.ends_at and b.ends_at > s.starts_at
    )
  ), located as materialized (
    select w.*, (not needs_live or live_latitude is not null and live_longitude is not null)
      and (not needs_planning or reference_latitude is not null and reference_longitude is not null) as has_location,
      least(coalesce(radius_m,w.worker_radius),w.worker_radius) as allowed_meters
    from unbooked w
  ), measured as materialized (
    select w.*, distance.meters
    from located w cross join lateral (
      select max(6371008.8 * 2 * asin(sqrt(least(1.0,
        power(sin(radians(p.latitude - mission_point.latitude) / 2), 2) +
        cos(radians(p.latitude)) * cos(radians(mission_point.latitude)) *
        power(sin(radians(p.longitude - mission_point.longitude) / 2), 2)
      )))) as meters
      from (values (w.live_latitude,w.live_longitude),(w.reference_latitude,w.reference_longitude)) p(latitude,longitude)
      where p.latitude is not null and p.longitude is not null
    ) distance
    where w.has_location
      and (not needs_live or abs(w.live_latitude - mission_point.latitude) <= degrees(w.allowed_meters / 6371008.8) + 1e-9)
      and (not needs_planning or abs(w.reference_latitude - mission_point.latitude) <= degrees(w.allowed_meters / 6371008.8) + 1e-9)
  ), nearby as materialized (
    select w.* from measured w where meters <= allowed_meters
      and (zone_boundary is null or (
        (not needs_live or exists (select from unnest(zone_boundary) area where area @> point(w.live_longitude,w.live_latitude)))
        and (not needs_planning or exists (select from unnest(zone_boundary) area where area @> point(w.reference_longitude,w.reference_latitude)))
      ))
  ), checked_requirements as materialized (
    select w.*, case when trim(coalesce(request_row.requirements->>'text','')) = '' then true
      else evidence.satisfied end as requirements_satisfied
    from nearby w left join lamthem.match_requirement_checks evidence on evidence.job_id = p_job_id
      and evidence.job_revision = request_row.version and evidence.worker_id = w.worker_id
  ), accepted_requirements as materialized (
    select * from checked_requirements where requirements_satisfied is true
  )
  select jsonb_build_object('status','ok','mode',chosen_mode,'remaining',remaining,'activity',mission_activity,
    'counts',jsonb_build_object('declared_activity',(select count(*) from declared_activity),
      'activity',(select count(*) from activity),'pay',(select count(*) from payable),
      'schedule',(select count(*) from available),'conflicts',(select count(*) from unbooked),
      'unknown_location',(select count(*) from located where not has_location),
      'radius',(select count(*) from nearby),'requirements',(select count(*) from accepted_requirements),
      'requirements_failed',(select count(*) from checked_requirements where requirements_satisfied is false),
      'requirements_unknown',(select count(*) from checked_requirements where requirements_satisfied is null)),
    'candidates',coalesce((select jsonb_agg(jsonb_build_object(
        'id',lamthem.match_candidate_key(p_job_id,w.worker_id),
        'name', w.display_name,'avatar',w.avatar_url,'rating',w.worker_average,'review_count',w.worker_review_count,
        'distance_m',(round(w.meters / 500.0) * 500)::int,'favorite',w.favorite)
      order by w.worker_average desc nulls last, w.worker_id) from accepted_requirements w), '[]'::jsonb))
  into results;
  return results || jsonb_build_object('sql_ms',round(extract(epoch from clock_timestamp() - query_started)*1000,2));
end $$;

create function public.lamthem_match_snapshot(p_actor uuid, p_job_id uuid, p_radius text, p_mode text,
  p_expand_favorites boolean)
returns jsonb language sql stable security definer set search_path = '' as $$
  select lamthem.match_snapshot(p_actor,p_job_id,p_radius,p_mode,p_expand_favorites,statement_timestamp())
$$;

revoke all on function lamthem.match_snapshot(uuid,uuid,text,text,boolean,timestamptz),
  public.lamthem_match_snapshot(uuid,uuid,text,text,boolean),
  lamthem.set_match_job_location(uuid,uuid,integer,double precision,double precision),
  public.lamthem_set_match_job_location(uuid,uuid,integer,double precision,double precision),
  public.lamthem_match_reference(uuid),
  public.lamthem_set_match_reference(uuid,text,double precision,double precision),
  lamthem.match_candidate_key(uuid,uuid), lamthem.list_match_favorites(uuid), public.lamthem_match_favorites(uuid),
  lamthem.set_match_favorite(uuid,uuid,text,boolean),
  public.lamthem_set_match_favorite(uuid,uuid,text,boolean) from public, anon, authenticated, service_role;
grant execute on function public.lamthem_match_snapshot(uuid,uuid,text,text,boolean) to service_role;
grant execute on function lamthem.set_match_job_location(uuid,uuid,integer,double precision,double precision),
  public.lamthem_set_match_job_location(uuid,uuid,integer,double precision,double precision),
  public.lamthem_match_reference(uuid),
  public.lamthem_set_match_reference(uuid,text,double precision,double precision),
  lamthem.list_match_favorites(uuid), public.lamthem_match_favorites(uuid),
  lamthem.set_match_favorite(uuid,uuid,text,boolean), public.lamthem_set_match_favorite(uuid,uuid,text,boolean) to authenticated;

-- Allow later dates in an immediate request while keeping the first date in Vietnam today.
-- Patch only the validated phase 5 timing check and leave all other request validation in place.
do $migration$
declare
  definition text := replace(pg_get_functiondef('lamthem.save_recruitment(uuid,uuid,integer,uuid,jsonb,boolean)'::regprocedure), E'\r\n', E'\n');
  old_check text := $old$    if slot_day::date <> today_local and timing = 'instant' then
      raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INSTANT_DATE';
    end if;
$old$;
  overlap_check text := E'  if exists (\n    select from (\n      select s.start_at, lag(s.end_at) over (order by s.start_at, s.end_at) as previous_end';
  new_check text := $new$  if timing = 'instant' and (
    select min(nullif(value->>'day', '')) from jsonb_array_elements(slots)
  ) <> to_char(today_local, 'YYYY-MM-DD') then
    raise exception using errcode = '22023', message = 'LAMTHEM_RECRUITMENT_INSTANT_DATE';
  end if;

$new$;
begin
  if length(definition) - length(replace(definition,old_check,'')) <> length(old_check)
     or length(definition) - length(replace(definition,overlap_check,'')) <> length(overlap_check) then
    raise exception 'LAMTHEM_RECRUITMENT_TIMING_BASELINE_CHANGED';
  end if;
  execute replace(replace(definition,old_check,''),overlap_check,new_check || overlap_check);
end $migration$;

lock table only lamthem.profiles, only lamthem.jobs in share row exclusive mode nowait;
alter table lamthem.match_reference_locations add foreign key (worker_id) references lamthem.profiles(user_id) on delete cascade;
alter table lamthem.match_worker_status add foreign key (worker_id) references lamthem.profiles(user_id) on delete cascade;
alter table lamthem.match_job_locations add foreign key (job_id) references lamthem.jobs(id) on delete cascade;
alter table lamthem.match_favorites add foreign key (requester_id) references lamthem.profiles(user_id) on delete cascade,
  add foreign key (worker_id) references lamthem.profiles(user_id) on delete cascade;
alter table lamthem.match_bookings add foreign key (worker_id) references lamthem.profiles(user_id),
  add foreign key (job_id) references lamthem.jobs(id);
alter table lamthem.match_requirement_checks add foreign key (job_id) references lamthem.jobs(id) on delete cascade,
  add foreign key (worker_id) references lamthem.profiles(user_id) on delete cascade;

commit;
