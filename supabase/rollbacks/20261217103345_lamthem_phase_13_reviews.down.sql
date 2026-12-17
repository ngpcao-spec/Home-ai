begin;
-- Preserve stored and published ratings. Block new submissions through the app.
revoke execute on function public.lamthem_submit_review(uuid,uuid,numeric),
  lamthem.submit_review(uuid,uuid,numeric) from authenticated;
commit;
