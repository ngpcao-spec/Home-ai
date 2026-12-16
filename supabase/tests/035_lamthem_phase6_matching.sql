begin;
set local lamthem.match_fixture = 'enabled';

create function pg_temp.match_assert(label text, condition boolean)
returns void language plpgsql as $$
begin
  if condition is distinct from true then raise exception 'Matching check failed: %',label; end if;
end $$;

select pg_temp.match_seed(30,'2027-01-04 16:00:00+07');
create function pg_temp.match_search(n integer, mode text default 'manual', expanded boolean default false,
  radius text default '5000')
returns jsonb language sql as $$
  select lamthem.match_snapshot(pg_temp.match_id(900001),pg_temp.match_id(n),radius,mode,expanded,'2027-01-04 16:00:00+07')
$$;

do $$
declare
  a jsonb := pg_temp.match_search(910001);
  future jsonb := pg_temp.match_search(910002);
  multi jsonb := pg_temp.match_search(910003);
  mixed jsonb := pg_temp.match_search(910006);
  favorites jsonb := pg_temp.match_search(910002,'favorites');
  reserved jsonb;
begin
  perform pg_temp.match_assert('A complete confirmed request',a->>'status'='ok');
  perform pg_temp.match_assert('A exact activity, owner excluded, active workers only',
    pg_temp.match_has(a,910001,1) and pg_temp.match_has(a,910001,4)
    and not pg_temp.match_has(a,910001,11) and not pg_temp.match_has(a,910001,12)
    and not pg_temp.match_has(a,910001,14) and not pg_temp.match_has(a,910001,900001));
  perform pg_temp.match_assert('A requester radius and worker radius both apply',
    not pg_temp.match_has(a,910001,13) and not pg_temp.match_has(future,910002,25)
    and pg_temp.match_has(pg_temp.match_search(910001,'manual',false,'1000'),910001,2)
    and not pg_temp.match_has(pg_temp.match_search(910001,'manual',false,'1000'),910001,1));
  perform pg_temp.match_assert('B high minimum, exact/minimum and null',
    not pg_temp.match_has(a,910001,5) and pg_temp.match_has(a,910001,1) and pg_temp.match_has(a,910001,4));
  perform pg_temp.match_assert('C insufficient coverage, merged adjacent ranges and an actual gap',
    not pg_temp.match_has(multi,910003,6) and pg_temp.match_has(future,910002,15)
    and not pg_temp.match_has(future,910002,16));
  perform pg_temp.match_assert('C dated override can add or block a day',
    pg_temp.match_has(future,910002,22) and not pg_temp.match_has(future,910002,10)
    and not pg_temp.match_has(multi,910003,22));
  perform pg_temp.match_assert('D overlap and multiple bookings with one overlap',
    not pg_temp.match_has(future,910002,7) and not pg_temp.match_has(future,910002,23)
    and not pg_temp.match_has(multi,910003,19));
  perform pg_temp.match_assert('D adjacent reservations have no overlap',
    pg_temp.match_has(future,910002,18) and pg_temp.match_has(future,910002,24));
  perform pg_temp.match_assert('E expiry, incomplete immediate coverage and old sample',
    not pg_temp.match_has(a,910001,8) and not pg_temp.match_has(a,910001,26)
    and not pg_temp.match_has(a,910001,27));
  perform pg_temp.match_assert('F independent location and availability inputs',
    pg_temp.match_has(future,910002,8) and pg_temp.match_has(future,910002,9)
    and not pg_temp.match_has(a,910001,9)
    and not pg_temp.match_has(future,910002,17) and pg_temp.match_has(a,910001,17));
  perform pg_temp.match_assert('G one participant must cover the whole job',
    pg_temp.match_has(multi,910003,1) and not pg_temp.match_has(multi,910003,6)
    and not pg_temp.match_has(multi,910003,19) and pg_temp.match_has(pg_temp.match_search(910010),910010,1));
  perform pg_temp.match_assert('G mixed requires a valid immediate point and every subsequent scheduled slot',
    mixed->>'status'='ok' and pg_temp.match_has(mixed,910006,1) and pg_temp.match_has(mixed,910006,22)
    and not pg_temp.match_has(mixed,910006,8) and not pg_temp.match_has(mixed,910006,9)
    and not pg_temp.match_has(mixed,910006,10) and not pg_temp.match_has(mixed,910006,17)
    and (mixed->'counts'->>'unknown_location')::int > 0);
  perform pg_temp.match_assert('G immediate today covers both slots, mixed uses live only for the first',
    not pg_temp.match_has(pg_temp.match_search(910011),910011,26)
    and pg_temp.match_has(pg_temp.match_search(910012),910012,26)
    and not pg_temp.match_has(pg_temp.match_search(910012),910012,6)
    and pg_temp.match_search(910013)->>'status'='instant_day_required');
  perform pg_temp.match_assert('G candidate payload omits exact points and all route data',
    not exists (select from jsonb_array_elements(mixed->'candidates') c
      where (c-'id'-'name'-'avatar'-'rating'-'review_count'-'distance_m'-'favorite') <> '{}'::jsonb));
  update lamthem.match_reference_locations set longitude=109.26 where worker_id=pg_temp.match_id(2);
  perform pg_temp.match_assert('G far reference excludes a worker from mixed only when planning is needed',
    pg_temp.match_has(pg_temp.match_search(910001),910001,2)
    and not pg_temp.match_has(pg_temp.match_search(910006),910006,2));
  update lamthem.match_reference_locations set longitude=109.198 where worker_id=pg_temp.match_id(2);
  update lamthem.live_availability set longitude=109.26 where user_id=pg_temp.match_id(2);
  perform pg_temp.match_assert('G far live position cannot be replaced by the planned reference',
    pg_temp.match_has(pg_temp.match_search(910002),910002,2)
    and not pg_temp.match_has(pg_temp.match_search(910006),910006,2));
  update lamthem.live_availability set longitude=109.199 where user_id=pg_temp.match_id(2);
  perform pg_temp.match_assert('H newcomer has no score',
    a->'candidates'->(jsonb_array_length(a->'candidates')-1)->'rating'='null'::jsonb and pg_temp.match_has(a,910001,4));
  perform pg_temp.match_assert('I UUID tie order independent of reviews and distance',
    a->'candidates'->0->>'name'='Trần Văn Nam' and a->'candidates'->1->>'name'='Lê Thị Hoa'
    and (a->'candidates'->0->>'distance_m')::integer > (a->'candidates'->1->>'distance_m')::integer
    and (a->'candidates'->0->>'review_count')::int < (a->'candidates'->1->>'review_count')::int);
  update lamthem.live_availability set longitude=109.194 where user_id=pg_temp.match_id(1);
  perform pg_temp.match_assert('I changing distance within range leaves the order stable',
    pg_temp.match_search(910001)->'candidates'->0->>'id'=a->'candidates'->0->>'id');
  update lamthem.live_availability set longitude=109.214 where user_id=pg_temp.match_id(1);
  perform pg_temp.match_assert('J no nearby candidate',jsonb_array_length(pg_temp.match_search(910008)->'candidates')=0);
  perform pg_temp.match_assert('K favorites source explicit and restricted to owner',
    pg_temp.match_has(favorites,910002,2) and not pg_temp.match_has(favorites,910002,5)
    and not pg_temp.match_has(favorites,910002,1) and pg_temp.match_has(pg_temp.match_search(910002,'favorites',true),910002,1));
  perform pg_temp.match_assert('L exact individual fixed comparison',
    pg_temp.match_has(pg_temp.match_search(910005),910005,20)
    and not pg_temp.match_has(pg_temp.match_search(910005),910005,21)
    and not pg_temp.match_has(pg_temp.match_search(910007),910007,1));
  perform pg_temp.match_assert('O ranking reproducible',a-'sql_ms'=pg_temp.match_search(910001)-'sql_ms');
  perform pg_temp.match_assert('mandatory requirements require evidence',
    jsonb_array_length(pg_temp.match_search(910004)->'candidates')=0
    and (pg_temp.match_search(910004)->'counts'->>'radius')::int > 0);
  insert into lamthem.match_requirement_checks values
    (pg_temp.match_id(910004),1,pg_temp.match_id(1),true),
    (pg_temp.match_id(910004),1,pg_temp.match_id(2),false);
  perform pg_temp.match_assert('mandatory requirements only accept the verified facts for the revision',
    pg_temp.match_has(pg_temp.match_search(910004),910004,1) and not pg_temp.match_has(pg_temp.match_search(910004),910004,2)
    and (pg_temp.match_search(910004)->'counts'->>'requirements_failed')::int=1
    and (pg_temp.match_search(910004)->'counts'->>'requirements_unknown')::int>0);
  perform pg_temp.match_assert('missing job point and undefined city geometry',
    pg_temp.match_search(910009)->>'status'='job_location_required'
    and pg_temp.match_search(910002,'manual',false,'nha_trang')->>'status'='zone_unavailable');
  insert into lamthem.match_zones values ('nha_trang',array[polygon '((109.181,12.230),(109.206,12.230),(109.206,12.250),(109.181,12.250))']);
  perform pg_temp.match_assert('trusted zone geometry replaces the requester radius only',
    pg_temp.match_has(pg_temp.match_search(910002,'manual',false,'nha_trang'),910002,2)
    and not pg_temp.match_has(pg_temp.match_search(910002,'manual',false,'nha_trang'),910002,1));

  update lamthem.live_availability set ends_at='2027-01-04 22:00:00+07' where user_id=pg_temp.match_id(8);
  perform pg_temp.match_assert('N fresh search reads renewal',pg_temp.match_has(pg_temp.match_search(910001),910001,8));
  update lamthem.jobs set version=2 where id=pg_temp.match_id(910002);
  perform pg_temp.match_assert('N changed job revision needs its own point',pg_temp.match_search(910002)->>'status'='job_location_required');
  update lamthem.jobs set state='draft' where id=pg_temp.match_id(910002);
  perform pg_temp.match_assert('unconfirmed refused',pg_temp.match_search(910002)->>'status'='unconfirmed');

  reserved := pg_temp.match_search(910005);
  insert into lamthem.match_bookings
    select pg_temp.match_id(4),job_id,starts_at,ends_at from lamthem.job_slots where job_id=pg_temp.match_id(910005);
  perform pg_temp.match_assert('D an accepted member occupies one place, search writes nothing',
    (reserved->>'remaining')::int = 2 and (pg_temp.match_search(910005)->>'remaining')::int=1
    and not pg_temp.match_has(pg_temp.match_search(910005),910005,4)
    and (select count(*) from lamthem.match_bookings where job_id=pg_temp.match_id(910005))=1);
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"is_anonymous":false}',true);
select set_config('request.jwt.claim.sub',pg_temp.match_id(900002)::text,true);
do $$
begin
  begin
    perform public.lamthem_match_snapshot(pg_temp.match_id(900001),pg_temp.match_id(910001),'5000','manual',false);
    raise exception 'browser can call private search';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_set_match_job_location(pg_temp.match_id(900002),pg_temp.match_id(910009),1,12.244,109.193);
    raise exception 'browser can set another job point';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.match_assert('M reference addresses hidden between users',
    (select count(address_label) from lamthem.match_reference_locations)=0);
  perform pg_temp.match_assert('update only the owner reference',
    public.lamthem_set_match_reference(pg_temp.match_id(900002),'Điểm thử nghiệm',12.244,109.193)->>'label'='Điểm thử nghiệm');
  perform pg_temp.match_assert('update existing reference',
    public.lamthem_set_match_reference(pg_temp.match_id(900002),'Điểm thử nghiệm sửa',12.245,109.193)->>'label'='Điểm thử nghiệm sửa');
  perform pg_temp.match_assert('remove own reference',
    public.lamthem_set_match_reference(pg_temp.match_id(900002),null,null,null)->'label'='null'::jsonb);
  begin
    perform public.lamthem_match_favorites(pg_temp.match_id(900001));
    raise exception 'browser read another private favorites list';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.lamthem_set_match_favorite(pg_temp.match_id(900002),pg_temp.match_id(910001),repeat('a',64),true);
    raise exception 'browser edited favorites through another recruiter request';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.match_assert('K direct favorite table read and write forbidden',
    not has_table_privilege('authenticated','lamthem.match_favorites','select,insert,delete')
    and not has_function_privilege('anon','public.lamthem_match_favorites(uuid)','execute')
    and not has_function_privilege('anon','public.lamthem_set_match_favorite(uuid,uuid,text,boolean)','execute'));
end $$;

select set_config('request.jwt.claim.sub',pg_temp.match_id(900001)::text,true);
do $$
declare
  local_minute timestamp := date_trunc('minute',statement_timestamp() at time zone 'Asia/Ho_Chi_Minh');
  today_slot jsonb := jsonb_build_object('day',to_char(local_minute,'YYYY-MM-DD'),
    'start',to_char(local_minute,'HH24:MI'),'end',to_char(local_minute+interval '1 minute','HH24:MI'));
  tomorrow_slot jsonb := jsonb_build_object('day',to_char(local_minute+interval '1 day','YYYY-MM-DD'),'start','08:00','end','12:00');
  actor uuid := pg_temp.match_id(900001);
  result jsonb;
begin
  result := public.lamthem_save_recruitment(actor,gen_random_uuid(),0,gen_random_uuid(),
    jsonb_build_object('description','Thử nghiệm hỗn hợp','activity_code','restaurant_service','headcount',2,
      'timing','instant','pay_type','hourly','pay_vnd_per_person','35000','address','Địa chỉ thử nghiệm',
      'slots',jsonb_build_array(tomorrow_slot,today_slot)),true);
  perform pg_temp.match_assert('G a mixed request can be confirmed without reordering the input slots',
    result->>'timing' = 'instant' and result->>'state' = 'confirmed');
end $$;

do $$
declare
  actor uuid := pg_temp.match_id(900001);
  job uuid := pg_temp.match_id(910001);
  worker uuid := pg_temp.match_id(4);
  match_id text := encode(sha256(convert_to(job::text || ':' || worker::text,'UTF8')),'hex');
  favorite_id text := encode(sha256(convert_to(actor::text || ':' || worker::text,'UTF8')),'hex');
  result jsonb;
begin
  begin
    perform public.lamthem_set_match_favorite(actor,job,repeat('a',64),true);
    raise exception 'browser favorited an unknown candidate';
  exception when insufficient_privilege then null;
  end;
  perform public.lamthem_set_match_favorite(actor,job,match_id,true);
  perform public.lamthem_set_match_favorite(actor,job,match_id,true);
  result := public.lamthem_match_favorites(actor)->'items';
  perform pg_temp.match_assert('K favorite write is persistent, private and idempotent',
    jsonb_array_length(result)=3
    and result @> jsonb_build_array(jsonb_build_object('id',favorite_id,'name','Phạm Tuấn'))
    and not exists (select from jsonb_array_elements(result) f where (f-'name'-'id') <> '{}'::jsonb));
  perform public.lamthem_set_match_favorite(actor,job,match_id,false);
  perform pg_temp.match_assert('K removal from matching cards',
    jsonb_array_length(public.lamthem_match_favorites(actor)->'items')=2);
  perform public.lamthem_set_match_favorite(actor,job,match_id,true);
  perform public.lamthem_set_match_favorite(actor,null,favorite_id,false);
  perform pg_temp.match_assert('K removal outside a request using an owner-scoped identifier',
    jsonb_array_length(public.lamthem_match_favorites(actor)->'items')=2);
end $$;

reset role;
set local role service_role;
do $$
begin
  begin
    perform public.lamthem_match_snapshot(pg_temp.match_id(900002),pg_temp.match_id(910001),'5000','manual',false);
    raise exception 'server accepted a foreign request';
  exception when insufficient_privilege then null;
  end;
  perform pg_temp.match_assert('service role can use one scoped function',
    public.lamthem_match_snapshot(pg_temp.match_id(900001),pg_temp.match_id(910005),'5000','manual',false)->>'status'='ok');
end $$;
reset role;

rollback;
