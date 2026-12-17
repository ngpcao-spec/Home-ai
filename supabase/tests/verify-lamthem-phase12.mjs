import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const owner = id(900001);
const [one,two,three,four,five] = [1,2,3,4,5].map(id);
const outsider = id(900002);

async function scoped(conn, actor, query, args = [], times, role = 'authenticated') {
  await conn.query('begin');
  try {
    await conn.query('set local role ' + role);
    await conn.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [actor ?? '',JSON.stringify({ sub: actor, is_anonymous: !actor })]);
    const start = performance.now();
    const result = await conn.query(query,args);
    times?.push(performance.now()-start);
    await conn.query('commit');
    return result.rows;
  } catch (error) {
    await conn.query('rollback');
    throw error;
  }
}

export async function verifySettlements({ db, open }) {
  const setup = await readFile(new URL('./fixtures/lamthem_phase6_matching.sql',import.meta.url),'utf8');
  await db.query(setup);
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  const c1 = await open();
  const c2 = await open();
  const c3 = await open();
  const metrics = { declare: [], receive: [], detail: [], income: [], team: [] };
  const passed = [];
  const ok = (letters, message) => { for (const letter of letters) passed.push(letter); console.log(letters + ' · ' + message); };
  async function rpc(connection, actor, name, args, measure) {
    const fields = [actor,...args];
    const slots = fields.map((_,i) => '$' + (i+1)).join(',');
    const query = 'select public.lamthem_' + name + '(' + slots + ') as value';
    return (await scoped(connection,actor,query,fields,metrics[measure]))[0].value;
  }
  const read = (actor, offer, client = c1) => rpc(client,actor,'payment_read',[offer],'detail').then(v => v.payment);
  const team = id => rpc(c1,owner,'payment_read',[null,id],'team').then(v => v.summary);
  const income = (actor, before = null, conn = c1) =>
    rpc(conn,actor,'payment_read',[null,null,before],'income').then(v => v.income);
  const write = (actor, offer, action, options = {}, conn = c1) =>
    rpc(conn,actor,'payment_write',[offer,action,options.method,options.reason,options.note,options.amount],action).then(v => v.payment);
  const declare = (invitation, method = 'cash', conn = c1) => write(owner,invitation,'declare',{ method },conn);
  const receive = (worker, invitation, conn = c1) => write(worker,invitation,'receive',{},conn);
  const issue = (worker, invitation, reason, amount, conn = c1) =>
    write(worker,invitation,'issue',{ reason,amount,note:'Thông tin thanh toán thử nghiệm' },conn);
  const qr = (actor, offer, conn = c1) => rpc(conn,actor,'payment_qr_access',[offer]);
  const no = (query, code = '42501') => assert.rejects(query,{ code });
  const mission = options => paymentMission(db,{ requester:owner,...options });

  const hourly = await mission({ workers:[one,two], daysAgo:2 });
  const [a,b] = hourly.ids;
  const before = await team(hourly.job);
  assert.equal(before.planned_vnd,'280000');
  assert.equal(before.remaining_vnd,'280000');
  assert.equal((await read(one,a)).planned_vnd,'140000');
  await no(receive(one,a),'55000');
  await no(write(owner,a,'declare',{method:'cash',amount:1}),'22023');
  const first = await declare(a);
  assert.equal(first.method,'cash');
  assert.equal(first.declared_vnd,'140000');
  assert.equal(first.state,'declared');
  assert.equal(first.closed_at,null);
  const settled = await receive(one,a);
  assert.equal(settled.closed_at,settled.received_at);
  assert.equal(settled.received_vnd,'140000');
  assert.equal(settled.state,'confirmed');
  ok('ADE','Espèces, montant individuel, silence sans clôture, puis reçu et clôture horodatée.');
  assert.equal((await read(two,b)).state,'unpaid');
  assert.equal((await team(hourly.job)).closed,false);
  const view = await income(two);
  assert.equal(view.unpaid_vnd,'140000');
  assert.equal(view.total_vnd,'0');
  ok('F','Chaque affectation conserve son propre règlement.');

  const path = two + '/qr.png';
  await db.query("insert into storage.objects(bucket_id,name,metadata) values('lamthem-bank-qr',$1,'{}')",[path]);
  await no(qr(owner,b));
  assert.equal((await qr(two,null)).path,path);
  await write(two,b,'share_qr');
  assert.equal((await qr(owner,b)).path,path);
  assert.equal((await read(owner,b)).qr_shared,true);
  await no(qr(outsider,b));
  await no(qr(owner,a));
  assert.equal((await scoped(c1,owner,"select name from storage.objects where bucket_id='lamthem-bank-qr'")).length,0);
  assert.equal((await scoped(c1,two,"select name from storage.objects where bucket_id='lamthem-bank-qr'")).length,0);
  await no(scoped(c1,two,"insert into storage.objects(bucket_id,name,metadata) values('lamthem-bank-qr','another.png','{}')"));
  await write(two,b,'unshare_qr');
  await no(qr(owner,b));
  await write(two,b,'share_qr');
  const bank = await declare(b,'bank_transfer');
  assert.equal(bank.method,'bank_transfer');
  assert.equal((await qr(owner,b)).path,path);
  await receive(two,b);
  await no(qr(owner,b));
  assert.equal((await team(hourly.job)).closed,true);
  ok('BP','Virement, QR sous consentement, retrait, révocation à la clôture et Storage direct interdit.');

  const flat = await mission({ workers:[three], mode:'fixed',pay:180000,daysAgo:3,hours:3 });
  const [c] = flat.ids;
  assert.equal((await read(three,c)).has_bank_qr,false);
  assert.equal((await declare(c,'bank_transfer')).declared_vnd,'180000');
  assert.equal((await income(three)).awaiting_vnd,'180000');
  assert.equal((await receive(three,c)).received_vnd,'180000');
  ok('CH','Virement possible sans QR et forfait intact.');

  const multi = await mission({ workers:[four], days:3, daysAgo:5,hours:2 });
  const [d] = multi.ids;
  assert.equal((await read(four,d)).slots.length,3);
  assert.equal((await declare(d)).planned_vnd,'210000');
  await issue(four,d,'amount_differs',200000);
  assert.equal((await read(four,d)).reports[0].received_vnd,'200000');
  assert.equal((await read(four,d)).declared_vnd,'210000');
  assert.equal((await read(four,d)).closed_at,null);
  await no(receive(four,d),'55000');
  ok('GJ','Trois jours et six heures comptées une fois. Montant différent documenté, tarif intact.');

  const interrupted = await mission({ workers:[four], daysAgo:10,lifecycle:'interrupted' });
  const [blocked] = interrupted.ids;
  assert.equal((await read(four,blocked)).state,'blocked');
  await no(declare(blocked),'55000');
  await no(receive(four,blocked),'55000');
  const awaiting = await mission({ workers:[five],daysAgo:9,lifecycle:'reported' });
  await no(declare(awaiting.ids[0]),'55000');
  await no(issue(five,awaiting.ids[0],'other'),'55000');
  assert.equal((await db.query('select count(*) from lamthem.payments where invitation_id=$1',[blocked])).rows[0].count,'0');
  await no(issue(outsider,blocked,'interrupted',80000));
  await Promise.all([issue(four,blocked,'interrupted',80000,c1),issue(owner,blocked,'disagreement',70000,c2)]);
  const interruptedReports = await read(four,blocked);
  assert.equal(interruptedReports.state,'issue');
  assert.equal(interruptedReports.closed_at,null);
  assert.equal(interruptedReports.planned_vnd,'140000');
  assert.equal(interruptedReports.declared_vnd,null);
  assert.equal(interruptedReports.received_vnd,null);
  assert.equal(interruptedReports.may_report,false);
  assert.deepEqual(interruptedReports.reports.map(report=>report.role+':'+report.received_vnd).sort(),
    ['requester:70000','worker:80000']);
  assert.deepEqual(await issue(owner,blocked,'disagreement',70000),await read(owner,blocked));
  await no(issue(owner,blocked,'disagreement',90000),'55000');
  await no(declare(blocked),'55000');
  await no(receive(four,blocked),'55000');
  assert.ok((await income(four)).items.some(item => item.invitation===blocked && item.state==='issue'));
  ok('K','Interruption, deux signalements distincts et montant d’origine préservé. Règlement standard refusé.');

  const dispute = await mission({ workers:[one,two],daysAgo:12 });
  const [e,f] = dispute.ids;
  await declare(e);
  await receive(one,e);
  await declare(f);
  await issue(two,f,'not_received');
  const mixed = await team(dispute.job);
  assert.equal(mixed.confirmed_count,1);
  assert.equal(mixed.issue_count,1);
  assert.equal(mixed.awaiting_count,0);
  assert.equal(mixed.declared_vnd,'280000');
  assert.equal(mixed.received_vnd,'140000');
  assert.equal(mixed.closed,false);
  assert.equal(mixed.assignments.find(item=>item.invitation===e).state,'confirmed');
  assert.equal((await read(two,f)).reports[0].kind,'not_received');
  await no(receive(two,f),'55000');
  ok('ISW','Signalement, suivi distinct des déclarations et historique du règlement voisin préservé.');

  const race = await mission({ workers:[five],daysAgo:20 });
  const [g] = race.ids;
  const declarations = await Promise.all([declare(g,'cash',c1),declare(g,'cash',c2),declare(g,'cash',c3)]);
  assert.equal(new Set(declarations.map(item=>item.declared_at)).size,1);
  await no(declare(g,'bank_transfer'),'55000');
  const receipts = await Promise.all([receive(five,g,c1),receive(five,g,c2),receive(five,g,c3)]);
  assert.equal(new Set(receipts.map(item=>item.received_at)).size,1);
  const allIncome = await income(five);
  assert.equal(allIncome.total_vnd,'140000');
  ok('LMN','Déclarations et confirmations concurrentes dans trois connexions PostgreSQL, une ligne et un revenu.');

  const finalRace = await mission({ workers:[five],daysAgo:23 });
  const [h] = finalRace.ids;
  await declare(h);
  const outcomes = await Promise.allSettled([receive(five,h,c2),issue(five,h,'not_received',null,c3)]);
  assert.equal(outcomes.filter(item=>item.status==='fulfilled').length,1);
  assert.equal(outcomes.find(item=>item.status==='rejected').reason.code,'55000');
  const authoritative = await read(five,h,await open());
  assert.ok(['confirmed','issue'].includes(authoritative.state));
  if (authoritative.state === 'confirmed') assert.equal((await receive(five,h)).received_at,authoritative.received_at);
  else assert.equal((await issue(five,h,'not_received')).reports[0].at,authoritative.reports[0].at);
  assert.deepEqual(await read(five,h,await open()),authoritative);
  ok('Q','Nouvelle connexion SQL, lecture autoritative après concurrence et répétition de la requête.');

  await no(read(outsider,a));
  await no(receive(two,a));
  await no(write(one,a,'declare',{method:'cash'}));
  await no(rpc(c1,outsider,'payment_read',[null,hourly.job]));
  await no(scoped(c1,outsider,'select public.lamthem_payment_read($1,$2)',[one,a]));
  await no(scoped(c1,null,'select public.lamthem_payment_read($1,$2)',[one,a],undefined,'anon'));
  await no(scoped(c1,one,'select * from lamthem.payments'));
  await no(scoped(c1,one,'update lamthem.payments set amount_vnd=1'));
  await no(scoped(c1,one,'select * from lamthem.payment_qr_shares'));
  await no(scoped(c1,one,'select * from lamthem.payment_reports'));
  await no(scoped(c1,owner,'insert into lamthem.payment_recipe_jobs(job_id) values($1)',[hourly.job]));
  await no(scoped(c1,owner,'update lamthem.jobs set pay_vnd=1 where id=$1',[hourly.job]));
  ok('O','Identité du payeur et du travailleur vérifiée par la base, habilitations et accès directs contrôlés.');

  const earlier = await mission({ workers:[one],mode:'fixed',pay:175000,daysAgo:50 });
  const [old] = earlier.ids;
  await declare(old);
  await receive(one,old);
  const currentMonth = await income(one);
  await db.query("update lamthem.payments set declared_at=(date_trunc('month',now() at time zone 'Asia/Ho_Chi_Minh')"
    + " at time zone 'Asia/Ho_Chi_Minh')-interval '1 day',received_at=(date_trunc('month',now() at time zone 'Asia/Ho_Chi_Minh')"
    + " at time zone 'Asia/Ho_Chi_Minh')-interval '1 second' where invitation_id=$1",[old]);
  const priorMonth = await income(one);
  assert.equal(BigInt(currentMonth.month_vnd)-BigInt(priorMonth.month_vnd),175000n);
  assert.equal(currentMonth.total_vnd,priorMonth.total_vnd);
  await db.query("update lamthem.payments set received_at=(date_trunc('month',now() at time zone 'Asia/Ho_Chi_Minh')"
    + " at time zone 'Asia/Ho_Chi_Minh') where invitation_id=$1",[old]);
  assert.equal((await income(one)).month_vnd,currentMonth.month_vnd);
  ok('R','Inclus exactement à minuit du 1er du mois au Vietnam, exclu une seconde avant. Cumul stable.');
  const recipe = await mission({ workers:[one],mode:'fixed',pay:26000,daysAgo:55 });
  const [recipeOffer] = recipe.ids;
  await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)',[recipe.job]);
  assert.equal((await team(recipe.job)).recipe,true);
  await declare(recipeOffer);
  await receive(one,recipeOffer);
  const isolatedRevenue = await income(one);
  assert.equal(isolatedRevenue.month_vnd,currentMonth.month_vnd);
  assert.equal(isolatedRevenue.total_vnd,currentMonth.total_vnd);
  assert.equal(isolatedRevenue.recipe_vnd,'26000');
  assert.ok(isolatedRevenue.items.some(item => item.invitation===recipeOffer && item.recipe));
  console.log('Recette exclue des totaux métier et accessible distinctement dans l’historique.');

  const counts = (await db.query("select kind,count(*)::int as count from lamthem.invitation_events where invitation_id=$1 group by kind",[g])).rows;
  assert.deepEqual(Object.fromEntries(counts.map(row=>[row.kind,row.count])),{payment_declared:1,payment_received:1});
  const workerFeed = await rpc(c1,one,'notification_center',[]);
  const ownerFeed = await rpc(c1,owner,'notification_center',[]);
  assert.ok(workerFeed.notifications.some(item => item.invitation===a && item.kind==='payment_declared'));
  assert.ok(ownerFeed.notifications.some(item => item.job===hourly.job && item.kind==='payment_received'));
  assert.ok(ownerFeed.notifications.some(item => item.job===multi.job && item.kind==='payment_reported'));
  const interruptedWorkerFeed = await rpc(c1,four,'notification_center',[]);
  assert.equal(interruptedWorkerFeed.notifications.filter(item => item.invitation===blocked
    && item.kind==='payment_reported_by_requester').length,1);
  assert.equal(ownerFeed.notifications.filter(item => item.job===interrupted.job && item.kind==='payment_reported').length,1);
  assert.equal((await rpc(c1,outsider,'notification_center',[])).notifications.length,0);
  ok('T','Notifications privées à la contrepartie, dédoublonnées dans la transaction et liées à la mission.');

  const bookingCount = (await db.query('select count(*)::int as n from lamthem.match_bookings where job_id=$1',[multi.job])).rows[0].n;
  assert.equal(bookingCount,3);
  const chatAfter = await rpc(c1,owner,'chat_history',[old]);
  assert.equal(chatAfter.thread.reason,'expired');
  const settings = (await db.query('select coefficient,speed_kmh from lamthem.departure_eta_settings')).rows[0];
  assert.deepEqual([Number(settings.coefficient),Number(settings.speed_kmh)],[1.3,25]);
  assert.equal((await db.query('select enabled from lamthem.voice_settings')).rows[0].enabled,false);
  const requests = (await db.query('select count(*)::int as n from lamthem.payments where received_at is not null and declared_at is null')).rows[0].n;
  assert.equal(requests,0);
  ok('UV','Déclarations uniquement, réservations et chat inchangés. Les RPC SQL ne délèguent à aucun service externe.');

  const rollback = await readFile(new URL('../rollbacks/20261217082300_lamthem_phase_12_settlements.down.sql',import.meta.url),'utf8');
  await db.query(rollback);
  await no(declare(awaiting.ids[0]));
  assert.equal((await read(one,a)).closed_at,settled.closed_at);
  assert.equal((await income(five)).total_vnd, (await income(five, null, c2)).total_vnd);
  assert.equal((await db.query("select count(*)::int as n from storage.objects where bucket_id='lamthem-bank-qr'")).rows[0].n,1);

  const summarize = values => {
    const sorted = [...values].sort((a,b) => a-b);
    const middle = Math.floor(sorted.length/2);
    return { runs: sorted.length, medianMs: Number(((sorted[middle]+sorted[(sorted.length-1)>>1])/2).toFixed(2)) };
  };
  return { passed: [...new Set(passed)].sort(), timings: Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,summarize(v)])),
    notificationCount: counts.length, simultaneousSessions: 3, bookSlots: bookingCount, rollbackPreserved: true };
}
