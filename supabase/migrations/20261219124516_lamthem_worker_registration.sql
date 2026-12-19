begin;

-- Reuse the worker catalogue, preferences and aggregate demand already exposed to the account.
create function public.lamthem_get_worker_registration(p_owner uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  selection jsonb := public.lamthem_get_worker_activities(p_owner);
  demand jsonb := public.lamthem_recruitment_suggestions(p_owner);
  catalogue jsonb;
begin
  select coalesce(jsonb_agg(
    item || jsonb_build_object('code', a.code, 'synonyms', a.synonyms || c.synonyms)
    order by position
  ), '[]'::jsonb) into catalogue
  from jsonb_array_elements(selection -> 'catalogue') with ordinality as listed(item, position)
  join lamthem.activities a on a.id = (item ->> 'id')::uuid
  join lamthem.categories c on c.id = a.category_id;

  return selection || jsonb_build_object(
    'catalogue', catalogue,
    'radius_m', (select radius_m from lamthem.profiles where user_id = p_owner),
    'label', public.lamthem_match_reference(p_owner) -> 'label',
    'rules', public.lamthem_get_schedule(p_owner) -> 'rules',
    'suggestions', jsonb_build_object('popular', demand -> 'popular', 'defaults', demand -> 'defaults')
  );
end;
$$;

-- One confirmation is one transaction. Existing individual editors still use their own RPCs.
create function public.lamthem_save_worker_registration(p_owner uuid, p_changes jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  part jsonb;
  weekday record;
  old_radius integer;
  radius integer;
  old_label text;
  label text;
begin
  if p_owner is null or p_owner is distinct from auth.uid()
    or coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false' then
    raise exception 'LAMTHEM_SIGN_IN_REQUIRED' using errcode = '42501';
  end if;
  if jsonb_typeof(p_changes) is distinct from 'object'
    or p_changes - array['activities','radius','reference','week'] <> '{}'::jsonb then
    raise exception 'LAMTHEM_REGISTRATION_INVALID' using errcode = '22023';
  end if;

  -- Acquire the same advisory lock first to keep its order relative to the profile foreign key.
  if p_changes ? 'activities' then
    perform pg_advisory_xact_lock(hashtextextended('lamthem.worker_activities:' || p_owner::text, 0));
  end if;
  select radius_m into old_radius from lamthem.profiles where user_id = p_owner for update;
  if not found then
    raise exception 'LAMTHEM_SIGN_IN_REQUIRED' using errcode = '42501';
  end if;

  if p_changes ? 'activities' then
    part := p_changes -> 'activities';
    perform public.lamthem_save_worker_activities(p_owner, part ->> 'revision', part -> 'values');
  end if;

  if p_changes ? 'radius' then
    part := p_changes -> 'radius';
    radius := (part ->> 'value')::integer;
    if radius is null then raise exception 'LAMTHEM_REGISTRATION_INVALID' using errcode = '22023'; end if;
    if old_radius is distinct from radius then
      if old_radius is distinct from (part ->> 'before')::integer then
        raise exception 'LAMTHEM_REGISTRATION_STALE' using errcode = '40001';
      end if;
      update lamthem.profiles set radius_m = radius where user_id = p_owner;
    end if;
  end if;

  if p_changes ? 'reference' then
    part := p_changes -> 'reference';
    label := nullif(btrim(part ->> 'label'), '');
    if label is null or not (part ? 'before') then
      raise exception 'LAMTHEM_REGISTRATION_INVALID' using errcode = '22023';
    end if;
    select address_label into old_label from lamthem.match_reference_locations
      where worker_id = p_owner for update;
    if old_label is distinct from (part ->> 'before') and old_label is distinct from label then
      raise exception 'LAMTHEM_REGISTRATION_STALE' using errcode = '40001';
    end if;
    perform public.lamthem_set_match_reference(p_owner, label,
      (part ->> 'latitude')::double precision, (part ->> 'longitude')::double precision);
  end if;

  if p_changes ? 'week' then
    if jsonb_typeof(p_changes -> 'week') is distinct from 'object' then
      raise exception 'LAMTHEM_REGISTRATION_INVALID' using errcode = '22023';
    end if;
    for weekday in select key, value from jsonb_each(p_changes -> 'week') order by key loop
      if weekday.key !~ '^[1-7]$'
        or jsonb_typeof(weekday.value -> 'before') is distinct from 'array'
        or jsonb_typeof(weekday.value -> 'slots') is distinct from 'array' then
        raise exception 'LAMTHEM_REGISTRATION_INVALID' using errcode = '22023';
      end if;
      perform public.lamthem_set_schedule(p_owner, weekday.key, weekday.value -> 'before', weekday.value -> 'slots');
    end loop;
  end if;

  return jsonb_build_object('owner', p_owner);
end;
$$;

revoke all on function public.lamthem_get_worker_registration(uuid),
  public.lamthem_save_worker_registration(uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.lamthem_get_worker_registration(uuid),
  public.lamthem_save_worker_registration(uuid,jsonb) to authenticated;

commit;
