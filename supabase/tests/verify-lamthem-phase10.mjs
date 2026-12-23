import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const owner = id(900001);
const other = id(900002);
const [one, two, three, four] = [1, 2, 3, 4].map(id);
const job = id(955001);
const digest = 'f'.repeat(64);

async function scoped(connection, role, actor, sql, parameters = [], resultTiming) {
  await connection.query('begin');
  try {
    await connection.query('set local role ' + role);
    if (actor) await connection.query("select set_config('request.jwt.claim.sub',$1,true)", [actor]);
    const start = performance.now();
    const result = await connection.query(sql, parameters);
    resultTiming?.push(performance.now() - start);
    await connection.query('commit');
    return result.rows[0]?.value;
  } catch (error) {
    await connection.query('rollback');
    throw error;
  }
}

export async function verifyPrivateChat({ db, open }) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql', import.meta.url), 'utf8'));
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  const past = (await db.query(`select ((current_date-4)::timestamp at time zone 'Asia/Ho_Chi_Minh')+interval '10 hours' as first_at`)).rows[0].first_at;
  const timings = { textMs: [], photoPrepareMs: [], photoPublishMs: [], broadcastMs: [], historyMs: [] };
  const passed = [];
  const report = label => { passed.push(label); console.log('OK ' + label); };
  const c1 = await open();
  const c2 = await open();
  const rpc = (actor, name, fields = [], client = c1, measure) => {
    const args = [actor,...fields];
    const query = 'select public.lamthem_' + name + '(' + args.map((_,i)=>'$'+(i+1)).join(',') + ') as value';
    return scoped(client,'authenticated',actor,query,args,timings[measure]);
  };
  const wave = (expected=null,key=null) => rpc(owner,'invitation_wave',
    [job,'manual','5000',false,[one,two,three,four].map(person=>createHash('sha256').update(job+':'+person).digest('hex')),expected,key]);
  const accept = (actor, invitation) => rpc(actor,'respond_invitation',[invitation,true]);
  const history = (actor, invitation, before=null, after=null) => rpc(actor,'chat_history',[invitation,before,after],c1,'historyMs');
  const post = (actor, invitation, key, body, client=c1) => rpc(actor,'chat_send_text',[invitation,key,body],client,'textMs');
  const broadcast = (key=null, body=null, hash=null, client=c1) => rpc(owner,'chat_broadcast',[job,key,body,hash],client,'broadcastMs');
  const unread = actor => rpc(actor,'chat_unread');
  const read = (actor, invitation, message) => rpc(actor,'chat_mark_read',[invitation,message]);
  const publish = (actor, invitation,key,hash=digest) => scoped(c2,'service_role',null,
    'select public.lamthem_chat_photo_publish($1,$2,$3,$4) as value',[actor,invitation,key,hash],timings.photoPublishMs);

  await db.query(`select pg_temp.match_job(955001,'planned',array(select tstzrange(s,s+interval '3 hours')
    from generate_series(8,9) n cross join lateral (select ((current_date+n)::timestamp at time zone 'Asia/Ho_Chi_Minh')+interval '8 hours' s) t),
    'hourly',35000,'',109.193,true,4)`);
  const preview = await wave();
  assert.equal(preview.status,'ready');
  assert.equal((await wave(preview.candidates,randomUUID())).status,'sent');
  const offers = new Map((await db.query('select worker_id,id from lamthem.invitations where job_id=$1',[job])).rows.map(x=>[x.worker_id,x.id]));
  assert.equal(offers.size,4);
  const [a,b,c,d] = [one,two,three,four].map(worker=>offers.get(worker));
  await assert.rejects(history(one,a),{code:'42501'});
  assert.equal((await db.query('select count(*)::int as n from lamthem.chat_threads')).rows[0].n,0);
  report('B — une invitation ouverte ne donne aucun accès');

  for (const [worker,offer] of [[one,a],[two,b],[three,c]]) assert.equal((await accept(worker,offer)).status,'accepted');
  const threads=(await db.query('select invitation_id from lamthem.chat_threads order by invitation_id')).rows.map(x=>x.invitation_id);
  assert.deepEqual(threads,[a,b,c].sort());
  assert.equal((await history(one,a)).thread.requester,false);
  assert.equal((await history(owner,a)).thread.requester,true);
  await accept(one,a);
  assert.equal((await db.query('select count(*)::int as n from lamthem.chat_threads')).rows[0].n,3);
  report('A / F — acceptation réelle et trois conversations indépendantes et idempotentes');

  const own = (await post(owner,a,randomUUID(),'Áo sơ mi trắng nhé.')).message;
  const reply = (await post(one,a,randomUUID(),'Dạ, em sẽ đến sớm.')).message;
  const both = (await history(owner,a)).messages;
  assert.deepEqual(both.map(x=>x.text),['Áo sơ mi trắng nhé.','Dạ, em sẽ đến sớm.']);
  assert.deepEqual(both.map(x=>x.mine),[true,false]);
  assert.equal((await history(two,b)).messages.length,0);
  assert.doesNotMatch(JSON.stringify(await history(owner,a)),/example\.invalid|latitude|longitude|Điện thoại/);
  await assert.rejects(post(owner,a,randomUUID(),' \t\n '),{code:'22023'});
  await assert.rejects(post(owner,a,randomUUID(),'á'.repeat(1001)),{code:'22023'});
  report('C — échange chronologique, accents, longueur, champs sensibles absents');

  const topic = (actor, target, anonymous = false) => scoped(c1,'authenticated',actor,`select coalesce(jsonb_agg(payload),'[]') as value
      from realtime.messages where topic=$1 and (select set_config('realtime.topic',$1,true))=$1
      and (select set_config('request.jwt.claims',$2,true))=$2`,
    ['lamthem-chat-user:'+target,JSON.stringify({is_anonymous:anonymous})]);
  assert.ok((await topic(one,one)).some(x=>x.id===own.id && x.incoming && x.invitation===a));
  assert.equal((await topic(two,one)).length,0);
  assert.equal((await topic(one,one,true)).length,0);
  assert.doesNotMatch(JSON.stringify(await topic(one,one)),/Dạ|Áo sơ mi|photo_path/);
  await assert.rejects(scoped(c1,'authenticated',one,`insert into realtime.messages(topic,extension,payload)
    values($1,'broadcast','{}')`,['lamthem-chat-user:'+one]),{code:'42501'});
  report('D — signaux privés contrôlés par RLS et absence de contenu dans Realtime');

  const nextReply = (await post(one,a,randomUUID(),'Em đã ghi lại giờ.')).message;
  const otherReply = (await post(two,b,randomUUID(),'Tôi đã xem thông tin.')).message;
  const initialUnread = await unread(owner);
  assert.equal(initialUnread.unread_count,3);
  assert.equal(initialUnread.threads.length,2);
  const notification = initialUnread.threads.find(item=>item.conversation===a);
  assert.equal(notification.kind,'chat_received');
  assert.equal(notification.text,undefined);
  assert.equal((await unread(one)).unread_count,1);
  assert.equal((await unread(two)).unread_count,0);
  assert.deepEqual(await unread(other),{owner:other,unread_count:0,threads:[]});
  await assert.rejects(scoped(c1,'authenticated',other,
    'select public.lamthem_chat_unread($1) as value',[owner]),{code:'42501'});
  await read(owner,a,reply.id);
  assert.equal((await unread(owner)).unread_count,2);
  await read(owner,a,nextReply.id);
  const remaining = await unread(owner);
  assert.equal(remaining.unread_count,1);
  assert.deepEqual(remaining.threads.map(item=>item.conversation),[b]);
  await read(owner,b,otherReply.id);
  assert.deepEqual(await unread(owner),{owner,unread_count:0,threads:[]});
  report('L — nombre exact de messages reçus, notification groupée et lecture partielle');

  for (const actor of [other,two,four]) {
    await assert.rejects(history(actor,a),{code:'42501'});
    await assert.rejects(post(actor,a,randomUUID(),'Không được gửi'),{code:'42501'});
  }
  await assert.rejects(scoped(c1,'authenticated',one,'select * from lamthem.chat_messages'),{code:'42501'});
  await assert.rejects(scoped(c1,'authenticated',one,'insert into lamthem.chat_messages(invitation_id,sender_id,client_key,body) values($1,$2,$3,$4)',
    [a,owner,randomUUID(),'Giả mạo']),{code:'42501'});
  await assert.rejects(read(two,b,own.id),{code:'22023'});
  report('H — refus de lecture, d’envoi, de modification d’expéditeur et de faux marqueur de lecture');

  const repeated = randomUUID();
  const twin = await Promise.all([post(owner,a,repeated,'Chỉ một lần',c1),post(owner,a,repeated,'Chỉ một lần',c2)]);
  assert.equal(twin[0].message.id,twin[1].message.id);
  await assert.rejects(post(owner,a,repeated,'Nội dung khác'),{code:'22023'});
  assert.equal((await history(owner,a)).messages.filter(m=>m.text==='Chỉ một lần').length,1);
  report('I — deux requêtes concurrentes, même message et conflit sur la même clé avec un autre contenu');

  const result = await broadcast();
  assert.equal(result.count,3);
  const key = randomUUID(), instruction = 'Mọi người vui lòng mặc áo sơ mi trắng.';
  const sent = await Promise.all([broadcast(key,instruction,result.audience,c1),broadcast(key,instruction,result.audience,c2)]);
  assert.deepEqual(sent.map(x=>[x.status,x.count]),[['sent',3],['sent',3]]);
  for (const [actor,inv] of [[one,a],[two,b],[three,c]]) {
    const copies=(await history(actor,inv)).messages.filter(x=>x.collective);
    assert.deepEqual(copies.map(x=>x.text),[instruction]);
  }
  await assert.rejects(history(four,d),{code:'42501'});
  assert.equal((await db.query('select count(*)::int n from lamthem.chat_broadcasts')).rows[0].n,1);
  await db.query(`create function pg_temp.fail_one_chat_copy() returns trigger language plpgsql as $fn$
    begin if new.broadcast_id is not null and new.invitation_id='${b}' then raise exception 'LOCAL_CHAT_COPY_FAILURE'; end if; return new; end $fn$;
    create trigger qa_fail_one_chat_copy before insert on lamthem.chat_messages
    for each row execute function pg_temp.fail_one_chat_copy();`);
  await assert.rejects(broadcast(randomUUID(),'Không giao một phần',result.audience),/LOCAL_CHAT_COPY_FAILURE/);
  await db.query('drop trigger qa_fail_one_chat_copy on lamthem.chat_messages');
  assert.equal((await db.query("select count(*)::int n from lamthem.chat_messages where body='Không giao một phần'")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int n from lamthem.chat_broadcasts where body='Không giao một phần'")).rows[0].n,0);
  report('G — diffusion transactionnelle aux trois fils avec double envoi simultané');

  const photoKey = randomUUID();
  const ticket = await rpc(one,'chat_photo_prepare',[a,photoKey,digest],c1,'photoPrepareMs');
  assert.equal(ticket.owner,one);
  await assert.rejects(rpc(one,'chat_photo_prepare',[a,photoKey,'a'.repeat(64)]),{code:'22023'});
  await assert.rejects(publish(one,a,photoKey),{code:'22023'});
  await db.query("insert into storage.objects values('lamthem-chat-photos',$1,jsonb_build_object('mimetype','image/jpeg'))",[ticket.path]);
  const img = (await publish(one,a,photoKey)).message;
  assert.equal(img.photo,true);
  assert.equal((await publish(one,a,photoKey)).message.id,img.id);
  assert.equal((await unread(owner)).unread_count,1);
  assert.equal((await rpc(owner,'chat_photo_location',[a,img.id])).path,ticket.path);
  assert.doesNotMatch(JSON.stringify(await history(owner,a)),/\.jpg|photo_path|photo_digest/);
  report('E — réservation, publication du stockage privé et répétition de l’envoi');

  await assert.rejects(rpc(two,'chat_photo_location',[a,img.id]),{code:'42501'});
  for (const actor of [one,owner,other]) {
    assert.equal(await scoped(c1,'authenticated',actor,'select count(*)::int as value from storage.objects where bucket_id=$1',['lamthem-chat-photos']),0);
    await assert.rejects(scoped(c1,'authenticated',actor,`insert into storage.objects(bucket_id,name) values('lamthem-chat-photos','fake.jpg')`),{code:'42501'});
  }
  await assert.rejects(rpc(one,'chat_photo_publish',[a,photoKey,digest]),{code:'42501'});
  report('O — refus de la photo tierce, de l’API de publication et de tout accès direct au bucket');

  const before = await broadcast();
  const stagedKey = randomUUID();
  const staged = await rpc(two,'chat_photo_prepare',[b,stagedKey,digest],c1,'photoPrepareMs');
  await db.query("insert into storage.objects values('lamthem-chat-photos',$1,jsonb_build_object('mimetype','image/jpeg'))",[staged.path]);
  const cancelled = await rpc(two,'mission_action',[b,'cancel']);
  assert.equal(cancelled.status,'recorded');
  assert.equal((await history(two,b)).thread.reason,'cancelled');
  assert.equal((await history(two,b)).messages.filter(x=>x.collective).length,1);
  await assert.rejects(post(two,b,randomUUID(),'Non autorisé'),/LAMTHEM_CHAT_CLOSED/);
  await assert.rejects(rpc(two,'chat_photo_prepare',[b,randomUUID(),digest]),/LAMTHEM_CHAT_CLOSED/);
  assert.deepEqual(await publish(two,b,stagedKey),{owner:two,discarded:true});
  assert.deepEqual(await publish(two,b,stagedKey),{owner:two,discarded:true});
  assert.equal((await db.query('select discarded from lamthem.chat_photo_uploads where invitation_id=$1 and client_key=$2',
    [b,stagedKey])).rows[0].discarded,true);
  assert.equal((await db.query('select count(*)::int n from lamthem.chat_messages where photo_path=$1',[staged.path])).rows[0].n,0);
  report('Q — annulation réelle, historique conservé, transfert anticipé abandonné de manière idempotente');

  assert.equal((await broadcast(randomUUID(),'Lời dặn mới',before.audience)).status,'changed');
  const next = await broadcast();
  assert.equal(next.count,2);
  assert.equal((await broadcast(randomUUID(),'Lời dặn mới',next.audience)).count,2);
  assert.equal((await history(two,b)).messages.filter(x=>x.collective).length,1);
  assert.equal((await history(owner,c)).messages.filter(x=>x.collective).length,2);
  report('R — audience devenue obsolète refusée, aucun annulé ni non confirmé destinataire');

  const latestEnd = (await db.query('select max(ends_at) as ends from lamthem.job_slots where job_id=$1',[job])).rows[0].ends;
  const comparison = await db.query(`select (select reason from lamthem.chat_status($1,$2::timestamptz+interval '48 hours'-interval '1 millisecond')) before,
    (select reason from lamthem.chat_status($1,$2::timestamptz+interval '48 hours')) after`,[a,latestEnd]);
  assert.deepEqual(comparison.rows[0],{before:'open',after:'expired'});
  const closedJob=id(955002), closedInvite=randomUUID(), closedWave=randomUUID();
  await db.query(`select pg_temp.match_job(955002,'planned',array[tstzrange($1::timestamptz,$1::timestamptz+interval '1 hour')])`,[past]);
  await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))',[closedJob]);
  await db.query("insert into lamthem.invitation_waves values($1,$2,'\\x01','{}')",[closedJob,closedWave]);
  await db.query(`insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at)
    values($1,$2,$3,$4,'5000',1200,'accepted',$5::timestamptz-interval '2 hours',$5::timestamptz-interval '5 minutes',$5::timestamptz-interval '10 minutes')`,
  [closedInvite,closedJob,closedWave,one,past]);
  await db.query("insert into lamthem.recruitment_assignments(invitation_id,confirmed_at) values($1,$2::timestamptz-interval '10 minutes')",
    [closedInvite,past]);
  assert.equal((await history(owner,closedInvite)).thread.reason,'expired');
  await assert.rejects(post(owner,closedInvite,randomUUID(),'Hết hạn'),/LAMTHEM_CHAT_CLOSED/);
  await assert.rejects(rpc(owner,'chat_photo_prepare',[closedInvite,randomUUID(),digest]),/LAMTHEM_CHAT_CLOSED/);
  report('M / N — frontière exacte du dernier créneau +48 h et refus des RPC après fermeture');

  for (let i=0;i<35;i++) await post(owner,c,randomUUID(),'Tin thứ '+i);
  const last = await history(three,c);
  const old = await history(three,c,last.messages[0].id);
  assert.equal(last.more,true);
  assert.equal(last.messages.length,30);
  assert.equal(last.messages.length+old.messages.length,37);
  const after = await history(three,c,null,old.messages.at(-1).id);
  assert.deepEqual(after.messages.map(x=>x.id),last.messages.map(x=>x.id));
  assert.deepEqual((await history(three,c)).messages,last.messages);
  report('J / K — pagination en deux sens, rattrapage et relecture de la même réponse');

  await db.query('update lamthem.chat_settings set writes_enabled=false');
  await assert.rejects(post(one,a,randomUUID(),'Tạm dừng'),/LAMTHEM_CHAT_CLOSED/);
  assert.equal((await rpc(owner,'chat_photo_location',[a,img.id])).path,ticket.path);
  await db.query('update lamthem.chat_settings set writes_enabled=true');
  const eta=(await db.query('select coefficient,speed_kmh from lamthem.departure_eta_settings')).rows[0];
  assert.deepEqual([Number(eta.coefficient),Number(eta.speed_kmh)],[1.3,25]);
  assert.equal((await db.query('select count(*)::int n from lamthem.match_bookings where job_id=$1',[job])).rows[0].n,4);
  report('T — planning et réglages phase 9 conservés, arrêt ciblé sans supprimer historique ou photo');

  return { passed, timings };
}
