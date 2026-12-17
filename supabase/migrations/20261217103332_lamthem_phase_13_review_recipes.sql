begin;

-- Keep review-only exclusions independent of the settlement ledger. Only an
-- explicitly authorized invitation can exercise private reviews on a recipe.
create table lamthem.review_recipe_jobs (
  job_id uuid primary key references lamthem.jobs(id),
  private_invitation_id uuid unique references lamthem.invitations(id)
);
alter table lamthem.review_recipe_jobs enable row level security;
alter table lamthem.review_recipe_jobs force row level security;
revoke all on lamthem.review_recipe_jobs from public,anon,authenticated,service_role;

commit;
