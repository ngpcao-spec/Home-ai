-- Preparation only. Run separately after authorizing the pilot.
-- Create Vault entries lamthem_push_dispatch_key and lamthem_push_project_url first.
-- The dispatch key is purpose-specific and does not grant access to Auth, SQL or Storage.
begin;
create or replace function lamthem.push_wake()
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  dispatch_key text;
  project_url text;
begin
  if not exists (select from lamthem.push_settings where singleton and enabled)
    or not exists (select from lamthem.push_deliveries where status in ('pending','leased') and next_at<=statement_timestamp()) then
    return null;
  end if;
  select decrypted_secret into dispatch_key from vault.decrypted_secrets where name='lamthem_push_dispatch_key';
  select decrypted_secret into project_url from vault.decrypted_secrets where name='lamthem_push_project_url';
  if not coalesce(dispatch_key ~ '^[a-f0-9]{64}$',false)
    or not coalesce(project_url ~ '^https://[a-z0-9]{20}\.supabase\.co$',false) then
    return null;
  end if;
  -- Retain the dedicated credential inside this project. No dynamic endpoint input.
  return net.http_post(url=>project_url||'/functions/v1/lamthem-web-push',
    headers=>jsonb_build_object('Content-Type','application/json','x-lamthem-push-key',dispatch_key),
    body=>'{}'::jsonb,timeout_milliseconds=>45000);
end;
$$;
revoke all on function lamthem.push_wake() from public,anon,authenticated,service_role;
select cron.schedule('lamthem_web_push','20 seconds','select lamthem.push_wake()');
commit;
