begin;

set local lock_timeout = '500ms';

-- Run after the review registry migration, before publishing the reviews RPCs.
-- References were matched to the production recipe evidence. The project owner
-- confirmed the two P9 fixtures associated with the alternate worker account.
do $register$
declare
  expected record;
  observed uuid[];
  recipe_requester uuid := 'b88cd498-5c93-4900-ace5-49c2f4c1c5b7';
  private_job uuid := 'b6d3fc8c-9f1c-41ce-b937-6eb279f5bf31';
  private_worker uuid := '2040840f-10c6-4acf-a800-1640e1520f4b';
begin
  for expected in
    select * from (values
      ('49d74177-33d8-4755-bc15-7c1939978622'::uuid,'5483afbd-96c0-47f3-a79f-3d6175a9afb6'::uuid),
      ('fd068ea1-3728-41bb-bc9d-cfb86e90526e',null),
      ('eaa51a57-c082-42a8-b80e-fed630c123ef','d87c53c8-3aa7-413f-8045-59b75493d967'),
      ('bfc843e5-7d01-4f1d-a481-d16cd65ff67e','108e4bd5-9a90-477f-81bd-6468009f527e'),
      ('2ce051f6-d49c-4caf-83de-758203f1736e','4cbba273-bd47-45d6-806f-f8c8e05bc40d'),
      ('7d1c9c2b-f1dd-460b-aa2f-f2a0ed455608','d3a00bc0-d6e3-4597-9b37-284d97c2c330'),
      ('d0f7f77d-7c88-4e6b-b335-6340fa0da238','54abf9fd-b7f2-4d44-8845-3fcd38fe09da'),
      ('b6d3fc8c-9f1c-41ce-b937-6eb279f5bf31','e1eed0a4-1cf8-4404-933b-2111273f067f')
    ) ids(job_id,invitation_id) order by ids.job_id
  loop
    perform 1 from lamthem.jobs j where j.id=expected.job_id and j.requester_id=recipe_requester for no key update;
    if not found then raise exception 'LAMTHEM_REVIEW_RECIPE_OWNER_CHANGED'; end if;

    select coalesce(array_agg(i.id order by i.id),'{}') into observed
    from lamthem.invitations i where i.job_id=expected.job_id;
    if observed is distinct from array_remove(array[expected.invitation_id],null) then
      raise exception 'LAMTHEM_REVIEW_RECIPE_INVITATIONS_CHANGED';
    end if;

    if expected.job_id=private_job and not exists (
      select from lamthem.invitations i
      join lamthem.payment_recipe_jobs p on p.job_id=i.job_id
      where i.id=expected.invitation_id and i.worker_id=private_worker and i.state='accepted'
    ) then
      raise exception 'LAMTHEM_REVIEW_PRIVATE_RECIPE_NOT_AUTHORIZED';
    end if;

    insert into lamthem.review_recipe_jobs(job_id,private_invitation_id)
    values (expected.job_id,case when expected.job_id=private_job then expected.invitation_id end)
    on conflict do nothing;
    if not exists (
      select from lamthem.review_recipe_jobs r where r.job_id=expected.job_id
        and r.private_invitation_id is not distinct from
          (case when expected.job_id=private_job then expected.invitation_id end)
    ) then
      raise exception 'LAMTHEM_REVIEW_RECIPE_CONFIGURATION_CHANGED';
    end if;
  end loop;
end;
$register$;

commit;