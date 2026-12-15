-- Apply the Làm Thêm migrations in an isolated database before running this test.
begin;

do $$
declare
  moment timestamptz := statement_timestamp();
  active_user uuid := md5('lamthem-cleanup-fixture-504')::uuid;
  renewed_user uuid := md5('lamthem-cleanup-fixture-505')::uuid;
  at_cutoff_user uuid := md5('lamthem-cleanup-fixture-503')::uuid;
  schedule_snapshot jsonb;
  removed integer;
begin
  if has_function_privilege('anon', 'lamthem.purge_expired_live_availability()', 'EXECUTE')
    or has_function_privilege('authenticated', 'lamthem.purge_expired_live_availability()', 'EXECUTE')
    or has_function_privilege('service_role', 'lamthem.purge_expired_live_availability()', 'EXECUTE') then
    raise exception 'An application role can run the cleanup';
  end if;

  insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
    select md5('lamthem-cleanup-fixture-' || i)::uuid, 'lamthem-cleanup-' || i || '@example.invalid',
      '{"provider":"google"}', '{}'
    from generate_series(1, 505) as fixture(i);
  insert into lamthem.profiles (user_id)
    select md5('lamthem-cleanup-fixture-' || i)::uuid from generate_series(1, 505) as fixture(i);
  insert into lamthem.live_availability (user_id, started_at, ends_at, latitude, longitude, located_at)
    select md5('lamthem-cleanup-fixture-' || i)::uuid, moment - interval '3 hours',
      case i when 504 then moment + interval '1 hour' when 503 then moment
        else moment - i * interval '1 second' end, 12.2, 109.2, moment - interval '3 hours'
    from generate_series(1, 505) as fixture(i);

  update lamthem.live_availability
    set started_at = moment, ends_at = moment + interval '2 hours', located_at = moment
    where user_id = renewed_user;

  insert into lamthem.schedule_rules (user_id, day_key, slots) values
    (at_cutoff_user, '6', '[{"start":"08:00","end":"12:00"}]'),
    (active_user, ((moment at time zone 'Asia/Ho_Chi_Minh')::date + 1)::text, '[]');
  select jsonb_agg(to_jsonb(r) order by r.user_id, r.day_key) into schedule_snapshot
    from lamthem.schedule_rules as r;

  if lamthem.purge_expired_live_availability() <> 500 then raise exception 'Cleanup exceeded or missed its batch limit'; end if;
  if not exists (select 1 from lamthem.live_availability where user_id = at_cutoff_user) then
    raise exception 'Cleanup did not process oldest expirations first';
  end if;
  removed := lamthem.purge_expired_live_availability();
  if removed <> 3 or exists (select 1 from lamthem.live_availability where ends_at <= moment) then
    raise exception 'Cleanup left expired positions or missed the exact expiration cutoff';
  end if;
  if lamthem.purge_expired_live_availability() <> 0 then raise exception 'Repeated cleanup is not idempotent'; end if;
  if (select array_agg(user_id order by user_id) from lamthem.live_availability)
    is distinct from (select array_agg(id order by id) from unnest(array[active_user, renewed_user]) as kept(id)) then
    raise exception 'Cleanup touched a current or renewed position';
  end if;
  if (select jsonb_agg(to_jsonb(r) order by r.user_id, r.day_key) from lamthem.schedule_rules as r)
    is distinct from schedule_snapshot then
    raise exception 'Cleanup changed weekly rules or date exceptions';
  end if;
  if (select count(*) from lamthem.profiles) <> 505 then raise exception 'Cleanup changed user profiles'; end if;
end $$;

rollback;
