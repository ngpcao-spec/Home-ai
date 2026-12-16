-- Load only into an isolated fixture database. The caller owns the transaction.
create function pg_temp.match_id(n integer)
returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid
$$;

create function pg_temp.match_job(n integer, timing text, ranges tstzrange[],
  pay_type text default 'hourly', pay bigint default 35000, requirements text default '',
  longitude double precision default 109.193, coordinate boolean default true, party integer default 2)
returns void language plpgsql as $$
declare
  job uuid := pg_temp.match_id(n);
  owner_id uuid := pg_temp.match_id(900001);
  local_slots jsonb;
begin
  select jsonb_agg(jsonb_build_object('day',to_char(lower(r) at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'),
    'start',to_char(lower(r) at time zone 'Asia/Ho_Chi_Minh','HH24:MI'),
    'end',to_char(upper(r) at time zone 'Asia/Ho_Chi_Minh','HH24:MI')) order by lower(r))
  into local_slots from unnest(ranges) r;
  insert into lamthem.jobs (id,requester_id,description,activity_id,headcount,timing,mode,pay_type,pay_vnd,
    requirements,notes,draft_slots,state,version,last_request_key,last_request_hash)
  values (job,owner_id,'Nhu cầu thử nghiệm', (select id from lamthem.activities where code='restaurant_service'),
    party,timing,'manual',pay_type,pay,jsonb_build_object('text',requirements),'',local_slots,'confirmed',1,job,'\x01');
  insert into lamthem.job_locations values (job,'Nha Trang','Địa chỉ thử nghiệm','');
  insert into lamthem.job_slots select job,lower(r),upper(r) from unnest(ranges) r;
  if coordinate then insert into lamthem.match_job_locations values (job,1,12.244,longitude); end if;
end $$;

create function pg_temp.match_seed(size integer, moment timestamptz)
returns void language plpgsql as $$
declare start_day timestamptz := date_trunc('day',moment at time zone 'Asia/Ho_Chi_Minh') at time zone 'Asia/Ho_Chi_Minh';
  future_slot tstzrange := tstzrange(start_day+interval '32 hours',start_day+interval '36 hours');
  instant_slot tstzrange := tstzrange(start_day+interval '18 hours',start_day+interval '22 hours');
  three_slots tstzrange[] := array[future_slot,
    tstzrange(start_day+interval '62 hours',start_day+interval '66 hours'),
    tstzrange(start_day+interval '80 hours',start_day+interval '84 hours')];
begin
  if current_setting('lamthem.match_fixture',true) is distinct from 'enabled' then
    raise exception 'Use the matching seed in an isolated test transaction.';
  end if;
  if size < 30 or size > 10000 then raise exception 'Unsupported fixture size'; end if;

  insert into auth.users (id,email) select pg_temp.match_id(n),'match-' || n || '@example.invalid'
    from (select generate_series(1,size) n union all values(900001),(900002)) a;
  insert into lamthem.profiles (user_id,display_name,city,area,radius_m)
  select pg_temp.match_id(n),case n when 1 then 'Trần Văn Nam' when 2 then 'Lê Thị Hoa' when 3 then 'Nguyễn Minh Anh'
    when 4 then 'Phạm Tuấn' when 900001 then 'Người tuyển thử nghiệm' else 'Ứng viên ' || n end, 'Nha Trang','Khu thử nghiệm',
    case when n=25 then 1000 else 5000 end
  from (select generate_series(1,size) n union all values(900001),(900002)) a;
  insert into lamthem.worker_activities (worker_id,activity_id,min_hourly_vnd,active)
  select pg_temp.match_id(n), a.id,
    case when n=1 then 30000 when n=5 then 40000 when n=20 then 60000 when n=21 then 60001
         when n=29 or (n>30 and n%7=0) then 70000
         when n>30 and n%3=0 then 30000 else null end,
    n not in (11,29) and (n<=30 or n%11<>0)
  from (select generate_series(1,size) n union all values(900001)) series
  join lamthem.activities a on a.code = case when n in (12,30) or (n>30 and n%5=0) then 'home_cleaning' else 'restaurant_service' end;

  insert into lamthem.match_worker_status (worker_id,worker_average,worker_review_count,suspended)
  select pg_temp.match_id(n),case when n in (1,2) then 4.9 when n=3 then 4.8
                                 when n in (5,14) then 5.0 when n>30 then 3.0+(n%18)/10.0 else 4.2 end,
    case when n=1 then 6 when n=2 then 80 else 3 end,n=14
  from generate_series(1,size) n where n<>4 and (n<=30 or n%8<>0);

  insert into lamthem.match_reference_locations (worker_id,address_label,latitude,longitude)
  select pg_temp.match_id(n),'Địa chỉ tham chiếu thử nghiệm',12.244,
    109.193 + case n when 1 then .020 when 2 then .005 when 3 then .010 when 4 then .013
      when 13 then .100 when 25 then .020 when 29 then .100 else (n%11)/1000.0+.006+n*0.0000007 end
  from generate_series(1,size) n where n not in (17,28) and (n<=30 or n%9<>0);

  insert into lamthem.schedule_rules (user_id,day_key,slots)
  select pg_temp.match_id(n),d::text,case when n=15 then '[{"start":"08:00","end":"10:00"},{"start":"10:00","end":"12:00"},{"start":"14:00","end":"22:00"}]'::jsonb
    when n=16 then '[{"start":"08:00","end":"09:59"},{"start":"10:00","end":"22:00"}]'
    else '[{"start":"08:00","end":"22:00"}]' end
    from generate_series(1,size) n cross join generate_series(1,7) d
    where n<>22 and (n<>6 or d=extract(isodow from (start_day+interval '1 day') at time zone 'Asia/Ho_Chi_Minh'))
      and (n<=30 or n%6<>0);
  insert into lamthem.schedule_rules values
    (pg_temp.match_id(10),to_char((start_day+interval '32 hours') at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'),'[]'),
    (pg_temp.match_id(22),to_char((start_day+interval '32 hours') at time zone 'Asia/Ho_Chi_Minh','YYYY-MM-DD'),'[{"start":"08:00","end":"12:00"}]');

  insert into lamthem.live_availability
  select pg_temp.match_id(n),moment-interval '1 hour',
    case when n=8 then moment-interval '1 second' when n=26 then start_day+interval '21 hours'
      else start_day+interval '22 hours' end,
    12.244,109.193 + case n when 1 then .021 when 2 then .006 when 13 then .100 else (n%10)/1000.0+.006+n*0.0000007 end,
    moment-case when n=27 then interval '1h 5 minutes' else interval '1 hour' end
  from generate_series(1,size) n where n not in (9,28) and (n<=30 or n%4<>0);

  insert into lamthem.match_favorites values
    (pg_temp.match_id(900001),pg_temp.match_id(2)),(pg_temp.match_id(900001),pg_temp.match_id(5)),
    (pg_temp.match_id(900002),pg_temp.match_id(1));

  perform pg_temp.match_job(910001,'instant',array[instant_slot]);
  perform pg_temp.match_job(910002,'planned',array[future_slot]);
  perform pg_temp.match_job(910003,'planned',three_slots);
  perform pg_temp.match_job(910004,'planned',array[future_slot,three_slots[2]], 'hourly',35000,'Cần có thiết bị riêng');
  perform pg_temp.match_job(910005,'planned',array[tstzrange(lower(future_slot),lower(future_slot)+interval '3 hours')],'fixed',180000);
  perform pg_temp.match_job(910006,'instant',array[instant_slot,future_slot]);
  perform pg_temp.match_job(910007,'planned',array[future_slot],'fixed',110000);
  perform pg_temp.match_job(910008,'planned',array[future_slot],'hourly',35000,'',110.0);
  perform pg_temp.match_job(910009,'planned',array[future_slot],'hourly',35000,'',109.193,false);
  perform pg_temp.match_job(910010,'planned',array[tstzrange(lower(future_slot),lower(future_slot)+interval '2 hours'),
    tstzrange(lower(future_slot)+interval '3 hours',upper(future_slot))]);
  perform pg_temp.match_job(910011,'instant',array[tstzrange(lower(instant_slot),lower(instant_slot)+interval '2 hours'),
    tstzrange(lower(instant_slot)+interval '2 hours',upper(instant_slot))]);
  perform pg_temp.match_job(910012,'instant',array[tstzrange(lower(instant_slot),lower(instant_slot)+interval '2 hours'),
    tstzrange(lower(instant_slot)+interval '2 hours',upper(instant_slot)),future_slot]);
  perform pg_temp.match_job(910013,'instant',array[future_slot]);

  perform pg_temp.match_job(920001,'planned',array[tstzrange(lower(future_slot)-interval '1 hour',lower(future_slot)+interval '1 hour')]);
  perform pg_temp.match_job(920002,'planned',array[tstzrange(lower(three_slots[3])+interval '1 hour',lower(three_slots[3])+interval '2 hours')]);
  perform pg_temp.match_job(920003,'planned',array[tstzrange(lower(future_slot)-interval '1 hour',lower(future_slot))],'hourly',35000,'',109.210);
  perform pg_temp.match_job(920004,'planned',array[tstzrange(upper(future_slot),upper(future_slot)+interval '1 hour')]);
  perform pg_temp.match_job(920005,'planned',array[tstzrange(upper(future_slot)+interval '3 hours',upper(future_slot)+interval '4 hours')],
    'hourly',35000,'',109.193,false);

  insert into lamthem.match_bookings (worker_id,job_id,starts_at,ends_at)
  select pg_temp.match_id(f.worker),s.job_id,s.starts_at,s.ends_at
  from (values (7,920001),(18,920003),(19,920002),(23,920004),(23,920001),(24,920004),(28,920005),(3,920005)) f(worker,job)
  join lamthem.job_slots s on s.job_id=pg_temp.match_id(f.job);
end $$;

create function pg_temp.match_has(result jsonb, job integer, worker integer)
returns boolean language sql immutable as $$
  select exists(select from jsonb_array_elements(result->'candidates') c
    where c->>'id' = encode(sha256(convert_to(pg_temp.match_id(job)::text || ':' || pg_temp.match_id(worker)::text,'UTF8')),'hex'))
$$;
