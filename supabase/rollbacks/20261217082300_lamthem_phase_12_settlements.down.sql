begin;
-- Freeze declarative writes without changing payment evidence, income, private QR images or event history.
revoke execute on function public.lamthem_payment_write(uuid,uuid,text,text,text,text,bigint),
  lamthem.payment_write(uuid,uuid,text,text,text,text,bigint) from authenticated;
commit;
