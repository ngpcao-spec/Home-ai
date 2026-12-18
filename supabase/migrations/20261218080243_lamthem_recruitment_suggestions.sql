begin;

set local lock_timeout = '1s';
set local statement_timeout = '10s';

alter table lamthem.admin_settings
  add column recruitment_activity_defaults text[] not null
    default array['restaurant_service','barista','kitchen_help','home_cleaning','loading','sales']
    check (cardinality(recruitment_activity_defaults) = 6 and array_position(recruitment_activity_defaults,null) is null);

create index lamthem_jobs_confirmed_at_idx on lamthem.jobs (updated_at desc) where state='confirmed';

create table lamthem.recruitment_suggestion_cache (
  singleton boolean primary key default true check (singleton),
  refreshed_at timestamptz,
  suggestions jsonb not null default '{"popular":[],"hours":{}}'
);
insert into lamthem.recruitment_suggestion_cache default values;
alter table lamthem.recruitment_suggestion_cache enable row level security;
alter table lamthem.recruitment_suggestion_cache force row level security;
revoke all on lamthem.recruitment_suggestion_cache from public,anon,authenticated,service_role;

-- A confirmed job is immutable, so updated_at is its confirmation time.
-- Use the configured city boundary when both it and the mission point exist.
-- Without those data, count only locations that explicitly identify Nha Trang.
create function lamthem.shared_recruitment_suggestions()
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  checked_at timestamptz := statement_timestamp();
  cached lamthem.recruitment_suggestion_cache%rowtype;
begin
  select * into cached from lamthem.recruitment_suggestion_cache where singleton;
  if (cached.refreshed_at is not null and cached.refreshed_at > checked_at - interval '30 minutes')
    or not pg_try_advisory_xact_lock(hashtextextended('lamthem-recruitment-suggestions',0)) then
    return cached.suggestions;
  end if;

  select * into cached from lamthem.recruitment_suggestion_cache where singleton;
  if cached.refreshed_at is not null and cached.refreshed_at > checked_at - interval '30 minutes' then
    return cached.suggestions;
  end if;

  with eligible as materialized (
    select j.id,a.code
    from lamthem.jobs j
    join lamthem.activities a on a.id=j.activity_id and a.active
    join lamthem.categories c on c.id=a.category_id and c.active
    join lamthem.job_locations l on l.job_id=j.id
    left join lamthem.match_zones z on z.code='nha_trang'
    left join lamthem.match_job_locations p on p.job_id=j.id and p.job_revision=j.version
    where j.state='confirmed' and j.updated_at between checked_at - interval '30 days' and checked_at
      and not exists(select from lamthem.admin_recipe_jobs r where r.job_id=j.id)
      and case when z.boundary is not null and p.job_id is not null
        then exists(select from unnest(z.boundary) b where b @> point(p.longitude,p.latitude))
        else concat(l.area,' ',l.address_snapshot) ~* '(^|[^[:alnum:]])nha[[:space:]]+trang([^[:alnum:]]|$)'
      end
  ), popularity as (
    select code,count(*) as demand from eligible group by code order by demand desc,code limit 6
  ), local_slots as (
    select e.id,e.code,to_char(s.starts_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI') as start,
      to_char(s.ends_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI') as finish
    from eligible e join lamthem.job_slots s on s.job_id=e.id
  ), time_counts as (
    select code,start,finish,count(distinct id) as demand from local_slots group by code,start,finish
  ), time_rank as (
    select *,row_number() over(partition by code order by demand desc,start,finish) as rank from time_counts
  ), times as (
    select code,jsonb_agg(jsonb_build_object('start',start,'end',finish) order by rank) as list
    from time_rank where rank<=3 group by code
  )
  select jsonb_build_object(
    'popular',coalesce((select jsonb_agg(code order by demand desc,code) from popularity),'[]'),
    'hours',coalesce((select jsonb_object_agg(code,list) from times),'{}')
  ) into cached.suggestions;

  update lamthem.recruitment_suggestion_cache set refreshed_at=checked_at,suggestions=cached.suggestions where singleton;
  return cached.suggestions;
end;
$$;

create function lamthem.recruitment_suggestions(p_owner uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := lamthem.recruitment_actor(p_owner);
  shared jsonb := lamthem.shared_recruitment_suggestions();
  own jsonb;
begin
  with recent as materialized (
    select j.id,j.updated_at,a.code,j.pay_type,j.pay_vnd,j.requirements->>'text' as requirements,j.notes
    from lamthem.jobs j join lamthem.activities a on a.id=j.activity_id
    where j.requester_id=actor and j.state='confirmed'
      and not exists(select from lamthem.admin_recipe_jobs r where r.job_id=j.id)
    order by j.updated_at desc,j.id limit 60
  ), habits as (
    select code,count(*) as times,max(updated_at) as last_used from recent
    group by code having count(*)>=2 order by times desc,last_used desc,code limit 6
  ), own_slots as (
    select distinct r.id,r.code,r.updated_at,to_char(s.starts_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI') as start,
      to_char(s.ends_at at time zone 'Asia/Ho_Chi_Minh','HH24:MI') as finish
    from recent r join lamthem.job_slots s on s.job_id=r.id
  ), own_slot_rank as (
    select code,start,finish,row_number() over(partition by code order by count(*) desc,max(updated_at) desc,start,finish) as rank
    from own_slots group by code,start,finish
  ), own_hours as (
    select code,jsonb_agg(jsonb_build_object('start',start,'end',finish) order by rank) as list
    from own_slot_rank where rank<=3 group by code
  ), rates as (
    select pay_type,pay_vnd,max(updated_at) as last_used
    from recent group by pay_type,pay_vnd order by last_used desc,pay_type,pay_vnd limit 8
  ), places as (
    select distinct on (lower(l.address_snapshot)) l.address_snapshot as address,l.alias,l.area,r.updated_at
    from recent r join lamthem.job_locations l on l.job_id=r.id where l.address_snapshot<>''
    order by lower(l.address_snapshot),r.updated_at desc,r.id
  ), last_places as (
    select address,alias,area,updated_at from places order by updated_at desc,address limit 12
  ), criteria as (
    select requirements,notes,max(updated_at) as last_used from recent
    where requirements<>'' or notes<>'' group by requirements,notes order by last_used desc,requirements,notes limit 3
  )
  select jsonb_build_object(
    'owner',actor,
    'defaults',(select to_jsonb(recruitment_activity_defaults) from lamthem.admin_settings where singleton),
    'habits',coalesce((select jsonb_agg(code order by times desc,last_used desc,code) from habits),'[]'),
    'usual_hours',coalesce((select jsonb_object_agg(code,list) from own_hours),'{}'),
    'rates',coalesce((select jsonb_agg(jsonb_build_object('type',pay_type,'amount',pay_vnd::text)
      order by last_used desc,pay_type,pay_vnd) from rates),'[]'),
    'locations',coalesce((select jsonb_agg(jsonb_build_object('address',address,'alias',alias,'area',area)
      order by updated_at desc,address) from last_places),'[]'),
    'criteria',coalesce((select jsonb_agg(jsonb_build_object('requirements',requirements,'notes',notes)
      order by last_used desc,requirements,notes) from criteria),'[]')
  ) into own;
  return shared || own;
end;
$$;

create function public.lamthem_recruitment_suggestions(p_owner uuid)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select lamthem.recruitment_suggestions(p_owner)
$$;

create function lamthem.admin_recruitment_activity_options()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform lamthem.admin_actor('edit_settings');
  return jsonb_build_object(
    'defaults',(select recruitment_activity_defaults from lamthem.admin_settings where singleton),
    'activities',coalesce((
      select jsonb_agg(jsonb_build_object('code',a.code,'label',a.name_vi) order by c.sort_order,a.sort_order)
      from lamthem.activities a join lamthem.categories c on c.id=a.category_id where a.active and c.active
    ),'[]')
  );
end;
$$;

create function public.lamthem_admin_recruitment_activity_options()
returns jsonb language sql stable security invoker set search_path = '' as $$
  select lamthem.admin_recruitment_activity_options()
$$;

create function lamthem.admin_recruitment_activity_defaults(p_codes text[],p_reason text,p_request_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid;
  reason text := trim(p_reason);
  token bytea;
  prior lamthem.admin_journal%rowtype;
  previous text[];
  result jsonb;
begin
  if auth.uid() is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('lamthem-membership:'||auth.uid(),0));
  end if;
  actor := lamthem.admin_actor('edit_settings');
  if p_request_id is null or coalesce(char_length(reason),0) not between 3 and 500
    or cardinality(p_codes) is distinct from 6 or array_ndims(p_codes) is distinct from 1
    or coalesce(pg_column_size(p_codes),0)>2048 then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  token := sha256(convert_to(jsonb_build_array('recruitment_activities',p_codes,reason)::text,'UTF8'));
  perform pg_advisory_xact_lock(hashtextextended('lamthem-administration:'||actor||':'||p_request_id,0));
  select * into prior from lamthem.admin_journal where actor_id=actor and request_id=p_request_id;
  if found then
    if prior.fingerprint is distinct from token then raise exception 'LAMTHEM_ADMIN_CONFLICT' using errcode='55000'; end if;
    return prior.new_state;
  end if;

  -- Serialize with catalogue changes so all configured activities are active at save time.
  perform pg_advisory_xact_lock_shared(hashtextextended('lamthem-catalogue',0));
  if (select count(*) from lamthem.activities a join lamthem.categories c on c.id=a.category_id
      where a.code=any(p_codes) and a.active and c.active)<>6 then
    raise exception 'LAMTHEM_ADMIN_INPUT' using errcode='22023';
  end if;
  select recruitment_activity_defaults into previous from lamthem.admin_settings where singleton for update;
  update lamthem.admin_settings set recruitment_activity_defaults=p_codes where singleton;
  result := jsonb_build_object('recruitment_activity_defaults',p_codes);
  insert into lamthem.admin_journal(actor_id,action,reason,old_state,new_state,request_id,fingerprint)
    values(actor,'recruitment_activities',reason,jsonb_build_object('recruitment_activity_defaults',previous),result,p_request_id,token);
  return result;
end;
$$;

create function public.lamthem_admin_recruitment_activity_defaults(p_codes text[],p_reason text,p_request_id uuid)
returns jsonb language sql volatile security invoker set search_path = '' as $$
  select lamthem.admin_recruitment_activity_defaults(p_codes,p_reason,p_request_id)
$$;

revoke all on function lamthem.shared_recruitment_suggestions(),lamthem.recruitment_suggestions(uuid),
  public.lamthem_recruitment_suggestions(uuid),lamthem.admin_recruitment_activity_options(),public.lamthem_admin_recruitment_activity_options(),
  lamthem.admin_recruitment_activity_defaults(text[],text,uuid),public.lamthem_admin_recruitment_activity_defaults(text[],text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function lamthem.recruitment_suggestions(uuid),public.lamthem_recruitment_suggestions(uuid),
  lamthem.admin_recruitment_activity_options(),public.lamthem_admin_recruitment_activity_options(),
  lamthem.admin_recruitment_activity_defaults(text[],text,uuid),public.lamthem_admin_recruitment_activity_defaults(text[],text,uuid)
  to authenticated;

commit;
