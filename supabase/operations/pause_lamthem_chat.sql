-- Operate as the database administrator. Existing conversations, objects and receipts are preserved.
begin;
set local lock_timeout='250ms';
update lamthem.chat_settings set writes_enabled=false where singleton;
commit;
