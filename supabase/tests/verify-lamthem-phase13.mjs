import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';

const person = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const employer = person(900001);
const outsider = person(900002);
const [worker,other,third,fourth] = [1,2,3,4].map(person);
const matchJob = person(910002);

async function authQuery(client, actor, sql, args = [], samples, role = 'authenticated') {
  await client.query('begin');
  try {
    await client.query('set local role ' + role);
    await client.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [actor ?? '',JSON.stringify({sub:actor,is_anonymous:!actor})]);
    const start = performance.now();
    const result = await client.query(sql,args);
    samples?.push(performance.now()-start);
    await client.query('commit');
    return result.rows;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

export async function verifyReviews({ db, open }) {
  await db.query(await readFile(new URL('./fixtures/lamthem_phase6_matching.sql',import.meta.url),'utf8'));
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
  const c1 = await open();
  const c2 = await open();
  const c3 = await open();
  const metrics = { first:[], second:[], details:[], profile:[], aggregate:[], match:[] };
  const passed = [];
  const supplemental = [];
  function extra(numbers, message) {
    supplemental.push(...numbers);
    console.log(numbers.join(', ') + ' · ' + message);
  }
  function ok(letters, message) {
    for (const letter of letters) passed.push(letter);
    console.log(letters + ' · ' + message);
  }

  async function rpc(actor,name,args = [], connection = c1, timing) {
    const fields = [actor,...args], binds = fields.map((_,i)=>'$'+(i+1)).join(',');
    return (await authQuery(connection,actor,'select public.lamthem_' + name + '(' + binds + ') as value',fields,metrics[timing]))[0].value;
  }

  const review = (actor, offer, client = c1) => rpc(actor,'review',[offer],client,'details');
  const submit = (actor, offer, stars, client = c1, timing) => rpc(actor,'submit_review',[offer,stars],client,timing);
  const close = (actor, offer, action, method = null) => rpc(actor,'payment_write',[offer,action,method]);
  const feed = actor => rpc(actor,'notification_center');
  const ratings = async actor => (await authQuery(c1,actor,'select public.lamthem_get_profile() as value',[],metrics.profile))[0].value.ratings;
  const check = (promise, code = '42501') => assert.rejects(promise,{code});
  let daysAgo = 12;
  const mission = options => paymentMission(db,{ requester:employer,daysAgo:daysAgo+=4,...options });

  async function setCompletion(offer, age = '1 hour') {
    await db.query('update lamthem.recruitment_assignments set work_confirmed_at=clock_timestamp()-$2::interval where invitation_id=$1',
      [offer,age]);
  }
  const resolveMission = (actor, offer, action, reason = null) => rpc(actor,'mission_resolution',[offer,action,reason]);
  function snapshot() {
    return authQuery(c3,null,'select public.lamthem_match_snapshot($1,$2,$3,$4,$5) as value',
      [employer,matchJob,'5000','auto',false],metrics.match,'service_role').then(rows=>rows[0].value);
  }
  const candidateKey = async actor => (await db.query('select lamthem.match_candidate_key($1,$2) as key',[matchJob,actor])).rows[0].key;
  const key = await candidateKey(worker);
  assert.deepEqual(await ratings(worker),{ worker:{ average:null,count:0 },requester:{ average:null,count:0 } });
  const initialMatch = await snapshot();
  assert.ok(initialMatch.candidates.some(x=>x.id===key && x.rating===null && x.review_count===0));
  ok('GS','Absence de note artificielle dans le profil et le matching, même avec les anciens champs de projection remplis.');

  const unfinished = await mission({ workers:[third],days:3,daysAgo:-1,lifecycle:'active' });
  const unfinishedId = unfinished.ids[0];
  assert.equal((await rpc(third,'mission_action',[unfinishedId,'report'])).status,'not_available');
  await db.query('update lamthem.recruitment_assignments set work_reported_at=clock_timestamp(),work_confirmed_at=clock_timestamp() '
    + 'where invitation_id=$1',[unfinishedId]);
  await check(review(third,unfinishedId));

  const team = await mission({ workers:[worker,other,third],days:3,lifecycle:'reported' });
  const [a,b,c] = team.ids;
  await check(review(worker,a));
  const confirmation = await resolveMission(employer,a,'confirm_work');
  const reviewWindow = await review(employer,a);
  assert.equal(reviewWindow.state,'open');
  assert.equal(reviewWindow.target_role,'worker');
  assert.equal(Date.parse(reviewWindow.deadline)-Date.parse(confirmation.at),48*60*60*1000);
  assert.equal((await db.query('select count(*)::int as n from lamthem.payments where invitation_id=$1',[a])).rows[0].n,0);
  const progress = await rpc(employer,'mission_recruitment_progress',[team.job]);
  assert.equal(progress.invitations.find(i=>i.id===a).mission.review_state,'available');
  assert.equal(progress.invitations.find(i=>i.id===b).mission.review_state,null);
  const detail = await rpc(worker,'mission_invitation_detail',[a]);
  assert.equal(detail.invitation.mission.review_state,'available');
  extra([1,10,11],'Affectation réalisée et non réglée, accès des deux côtés, délais individuels et mission de trois jours.');
  const openWorker = await review(worker,a);
  assert.equal(openWorker.target_role,'requester');
  assert.ok((await feed(worker)).notifications.some(x=>x.kind==='review_open'&&x.review===a));
  assert.ok(!(await feed(third)).notifications.some(x=>x.review===a));

  const first = await submit(employer,a,5,c1,'first');
  assert.equal(first.state,'submitted');
  assert.equal(first.own_stars,5);
  assert.ok(!(await feed(employer)).notifications.some(x=>x.kind==='review_open'&&x.review===a));
  assert.ok((await feed(worker)).notifications.some(x=>x.kind==='review_open'&&x.review===a));
  const hidden = await review(worker,a);
  assert.equal(hidden.state,'open');
  assert.equal(hidden.received_stars,null);
  assert.equal(hidden.published_at,null);
  assert.deepEqual(await ratings(worker),{ worker:{ average:null,count:0 },requester:{ average:null,count:0 } });
  assert.ok((await snapshot()).candidates.some(x=>x.id===key && x.rating===null && x.review_count===0));
  assert.ok(!(await feed(worker)).notifications.some(x=>x.kind==='review_published'&&x.review===a));
  await check(authQuery(c1,worker,'select stars from lamthem.reviews where invitation_id=$1',[a]));
  await check(rpc(outsider,'review',[a]));
  ok('AEP','Première note confidentielle, valeur, compteur, moyenne et classement tous masqués à la contrepartie.');
  extra([13],'Lecture SQL brute, usurpation et fuite indirecte par profil, notification ou matching refusées.');
  await close(employer,a,'declare','cash');
  assert.equal((await review(worker,a)).deadline,reviewWindow.deadline);
  await close(worker,a,'receive');
  assert.equal((await review(employer,a)).deadline,reviewWindow.deadline);
  extra([3],'Déclaration puis réception confirmée, date limite intacte à chaque état de règlement.');

  const second = await submit(worker,a,4,c1,'second');
  assert.equal(second.state,'published');
  assert.equal(second.received_stars,5);
  const res = await review(employer,a);
  assert.equal(res.received_stars,4);
  assert.equal(res.published_at,second.published_at);
  assert.equal((await db.query('select count(distinct publish_at)::int as n from lamthem.reviews where invitation_id=$1',[a])).rows[0].n,1);
  assert.equal((await ratings(worker)).worker.average,5);
  assert.equal((await ratings(employer)).requester.average,4);
  for (const id of [b,c]) await check(review(employer,id));
  assert.equal((await db.query('select count(*)::int as n from lamthem.job_slots where job_id=$1',[team.job])).rows[0].n,3);
  await check(submit(employer,a,1),'55000');
  assert.equal((await submit(employer,a,5)).published_at,second.published_at);
  ok('BCJK','Deux publications au même instant, une seule note par sens pour trois jours, indépendante des autres affectations.');

  for (const actor of [worker,employer]) {
    const selection = (await feed(actor)).notifications.filter(x=>x.kind==='review_published' && x.review===a);
    assert.equal(selection.length,1);
    assert.equal(selection[0].stars,undefined);
    assert.equal((await feed(actor)).notifications.filter(x=>x.kind==='review_published' && x.review===a).length,1);
  }
  ok('U','Ouverture et publication sur le centre interne, un avis de publication par participant et sans valeur divulguée.');

  await setCompletion(b);
  await submit(employer,b,3,c1,'first');
  const boundary = (await db.query('select deadline from lamthem.review_assignments where invitation_id=$1',[b])).rows[0].deadline;
  const around = (await db.query("select lamthem.review_detail(a,$2,a.deadline-interval '1 microsecond') as before, "
    + 'lamthem.review_detail(a,$2,a.deadline) as at from lamthem.review_assignments a where invitation_id=$1',[b,other])).rows[0];
  assert.equal(around.before.received_stars,null);
  assert.equal(around.at.received_stars,3);
  assert.equal(Date.parse(around.at.published_at),boundary.getTime());
  // Shift the fixture timeline without exposing a client-side clock or waiting 48 hours.
  await db.query("update lamthem.recruitment_assignments set work_confirmed_at=work_confirmed_at-interval '48 hours' where invitation_id=$1",[b]);
  await db.query("update lamthem.reviews set submitted_at=submitted_at-interval '48 hours',publish_at=publish_at-interval '48 hours' where invitation_id=$1",[b]);
  const otherKey = await candidateKey(other);
  assert.equal((await snapshot()).candidates.find(item=>item.id===otherKey).rating,3);
  assert.equal((await review(other,b)).received_stars,3);
  assert.equal((await ratings(other)).worker.average,3);
  await check(submit(other,b,5),'55000');
  assert.equal((await submit(employer,b,3)).state,'published');
  await setCompletion(c,'49 hours');
  await close(employer,c,'declare','cash');
  await close(third,c,'receive');
  assert.equal((await review(third,c)).state,'closed');
  assert.equal((await ratings(third)).worker.count,0);
  await check(submit(third,c,4),'55000');
  ok('DF','Publication unique à l’échéance à la microseconde près, refus d’une note tardive, fermeture vide sans moyenne.');
  extra([7,12],'Note seule publiée à la borne. Un paiement ultérieur ne rouvre pas un délai expiré.');

  const race = await mission({ workers:[fourth] });
  await setCompletion(race.ids[0]);
  const calls = await Promise.all([
    submit(employer,race.ids[0],5,c1,'first'),
    submit(fourth,race.ids[0],2,c2,'second'),
    submit(employer,race.ids[0],5,c3),
  ]);
  assert.ok(calls.every(x=>x.own_stars!==null));
  const stored = (await db.query('select count(*)::int as n,count(distinct publish_at)::int as published '
    + 'from lamthem.reviews where invitation_id=$1',[race.ids[0]])).rows[0];
  assert.deepEqual(stored,{n:2,published:1});
  const reconnect = await open();
  assert.equal((await review(fourth,race.ids[0],reconnect)).received_stars,5);
  assert.equal((await submit(fourth,race.ids[0],2,reconnect)).state,'published');
  await check(submit(fourth,race.ids[0],3,reconnect),'55000');
  ok('LMT','Trois connexions simultanées, deux écritures uniques, état conservé après nouvelle connexion.');
  extra([8],'Deux envois simultanés et une relance, deux lignes et un seul horodatage de publication.');

  const crossing = await mission({ workers:[fourth] });
  await setCompletion(crossing.ids[0],'47 hours 59 minutes 58 seconds');
  await c1.query('begin');
  await c1.query('select 1 from lamthem.recruitment_assignments where invitation_id=$1 for no key update',[crossing.ids[0]]);
  const beforeLockRelease = submit(employer,crossing.ids[0],4,c2).then(result=>({result}),error=>({error}));
  try {
    const wait = (await c1.query("select pg_sleep(greatest(0,extract(epoch from deadline-clock_timestamp()))+.03) from lamthem.review_assignments where invitation_id=$1",
      [crossing.ids[0]])).rows.length;
    assert.equal(wait,1);
  } finally {
    await c1.query('commit');
  }
  assert.equal((await beforeLockRelease).error?.code,'55000');
  console.log('Échéance franchie sous verrou · la vérification est exécutée après son obtention.');

  for (const invalid of [null,0,6,2.5,'NaN']) await check(submit(employer,crossing.ids[0],invalid),'22023');
  await check(submit(outsider,a,5));
  await check(authQuery(c1,outsider,'select public.lamthem_submit_review($1,$2,$3)',[employer,a,5]));
  await check(authQuery(c1,null,'select public.lamthem_review($1,$2)',[worker,a],undefined,'anon'));
  await check(authQuery(c1,worker,'update lamthem.reviews set stars=1 where invitation_id=$1',[a]));
  await check(authQuery(c1,worker,'update lamthem.match_worker_status set worker_average=5 where worker_id=$1',[worker]));
  await assert.rejects(mission({ workers:[employer] }),{code:'23514',constraint:'chat_threads_check'});
  const self = (await db.query('select id from lamthem.invitations where worker_id=$1 and job_id in '
    + '(select id from lamthem.jobs where requester_id=$1) limit 1',[employer])).rows[0].id;
  await check(submit(employer,self,4));
  ok('NOQ','Auto-évaluation, tiers, faux déclarant, lecture anonyme, notes invalides et écritures directes refusés.');

  const refused = await mission({ workers:[other] });
  await setCompletion(refused.ids[0]);
  await db.query("update lamthem.invitations set state='refused' where id=$1",[refused.ids[0]]);
  await check(submit(employer,refused.ids[0],5));
  const cancelled = await mission({ workers:[fourth],daysAgo:-5,lifecycle:'active' });
  await db.query('update lamthem.recruitment_assignments set confirmed_at=clock_timestamp(),arrived_at=null,work_started_at=null '
    + 'where invitation_id=$1',[cancelled.ids[0]]);
  assert.equal((await rpc(fourth,'mission_action',[cancelled.ids[0],'cancel'])).status,'recorded');
  await check(review(fourth,cancelled.ids[0]));
  await check(submit(fourth,cancelled.ids[0],5));
  extra([4],'Annulation avant commencement par la RPC de mission, aucun avis accessible.');

  const interrupted = await mission({ workers:[fourth],lifecycle:'active' });
  const interruptId = interrupted.ids[0];
  await resolveMission(fourth,interruptId,'interrupt','Gián đoạn thử nghiệm');
  assert.equal((await review(employer,interruptId)).state,'pending_resolution');
  await check(submit(fourth,interruptId,5),'55000');
  await check(resolveMission(fourth,interruptId,'agree_interruption'));
  const agreement = await resolveMission(employer,interruptId,'agree_interruption');
  assert.equal((await review(fourth,interruptId)).state,'open');
  assert.equal(Date.parse((await review(fourth,interruptId)).deadline)-Date.parse(agreement.at),48*60*60*1000);
  assert.equal((await submit(fourth,interruptId,5)).state,'submitted');
  extra([5],'Interruption confirmée par la contrepartie, délai ouvert à la réponse enregistrée.');
  const disputedInterruption = await mission({ workers:[fourth],lifecycle:'active' });
  await resolveMission(fourth,disputedInterruption.ids[0],'interrupt','Gián đoạn thử nghiệm');
  await resolveMission(employer,disputedInterruption.ids[0],'dispute_interruption','Thông tin cần kiểm tra');
  assert.equal((await review(fourth,disputedInterruption.ids[0])).state,'pending_resolution');
  await check(submit(fourth,disputedInterruption.ids[0],5),'55000');

  const contested = await mission({ workers:[fourth],lifecycle:'reported' });
  const contestedId = contested.ids[0];
  await resolveMission(employer,contestedId,'dispute_work','Chưa xác nhận kết quả');
  const pending = await review(fourth,contestedId);
  assert.equal(pending.state,'pending_resolution');
  assert.equal(pending.deadline,null);
  await check(submit(fourth,contestedId,5),'55000');
  await check(review(outsider,contestedId));
  extra([6],'Réalisation contestée et interruption non résolue en attente. Accès à l’attente réservé aux parties.');

  const disputed = await mission({ workers:[fourth] });
  const disputedId = disputed.ids[0];
  await setCompletion(disputedId);
  const previousDeadline = (await review(fourth,disputedId)).deadline;
  await close(employer,disputedId,'declare','cash');
  await rpc(fourth,'payment_write',[disputedId,'issue',null,'not_received','Recette',null]);
  assert.equal((await review(fourth,disputedId)).deadline,previousDeadline);
  assert.equal((await submit(fourth,disputedId,5)).state,'submitted');
  ok('VW','Invitation refusée, annulation et litige sur la réalisation bloquent. Le litige financier laisse l’avis ouvert.');
  extra([2],'Paiement contesté, note possible et échéance intacte.');

  const newcomer = person(15);
  const recipe = await mission({ workers:[newcomer,other] });
  const [privateOffer,excludedOffer] = recipe.ids;
  await setCompletion(privateOffer);
  await setCompletion(excludedOffer);
  await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)',[recipe.job]);
  await check(submit(newcomer,privateOffer,1));
  await db.query('insert into lamthem.review_recipe_jobs(job_id,private_invitation_id) values($1,$2)',[recipe.job,privateOffer]);
  const workerRatings = await ratings(newcomer);
  assert.deepEqual(workerRatings.worker,{average:null,count:0});
  const employerRatings = await ratings(employer);
  const beforeRecipe = (await snapshot()).candidates;
  assert.equal((await submit(newcomer,privateOffer,1)).is_recipe,true);
  assert.equal((await review(employer,privateOffer)).received_stars,null);
  assert.equal((await submit(employer,privateOffer,1)).state,'published');
  assert.equal((await review(newcomer,privateOffer)).received_stars,1);
  await check(review(outsider,privateOffer));
  await check(submit(other,excludedOffer,1));
  await check(authQuery(c1,newcomer,'delete from lamthem.review_recipe_jobs where job_id=$1',[recipe.job]));
  assert.ok(!(await feed(newcomer)).notifications.some(item=>item.review===privateOffer));
  assert.deepEqual(await ratings(newcomer),workerRatings);
  assert.deepEqual(await ratings(employer),employerRatings);
  assert.deepEqual((await snapshot()).candidates,beforeRecipe);
  assert.equal((await db.query('select count(*)::int as n from lamthem.reviews where invitation_id=$1 and is_recipe',[privateOffer])).rows[0].n,2);
  extra([9],'Deux avis privés de recette restent exclus des moyennes, compteurs, Mới, notifications et matching.');

  async function pair(owner, offer, target, toWorker, toRequester) {
    await setCompletion(offer);
    await submit(owner,offer,toWorker,c1,'first');
    await submit(target,offer,toRequester,c1,'second');
  }
  for (const score of [5,4,5,4]) {
    const next = await mission({ workers:[worker] });
    await pair(employer,next.ids[0],worker,score,4);
  }
  assert.deepEqual(await ratings(worker),{ worker:{ average:4.6,count:5 },requester:{ average:null,count:0 } });
  const recruited = await mission({ requester:worker,workers:[other,third,fourth] });
  for (const [index,participant] of [other,third,fourth].entries()) {
    await pair(worker,recruited.ids[index],participant,4,[4,5,3][index]);
  }
  assert.deepEqual(await ratings(worker),{ worker:{ average:4.6,count:5 },requester:{ average:4,count:3 } });
  const newHire = await mission({ workers:[worker] });
  await pair(employer,newHire.ids[0],worker,5,3);
  const independent = await ratings(worker);
  assert.equal(independent.worker.count,6);
  assert.deepEqual(independent.requester,{average:4,count:3});
  ok('HIX','Moyenne arithmétique 4,6 et moyenne demandeur 4,0 pour le même compte. Une nouvelle note ne change que son rôle.');

  // Make two averages display as 4,7 while retaining their distinct ordering.
  for (const score of [5,5,5,5,5,5]) {
    const next = await mission({ workers:[third] });
    await pair(employer,next.ids[0],third,score,3);
  }
  for (const score of [4,4]) {
    const next = await mission({ workers:[third] });
    await pair(employer,next.ids[0],third,score,3);
  }
  const ordered = await snapshot();
  const thirdKey = await candidateKey(third);
  const rows = ordered.candidates;
  const actual = rows.find(x=>x.id===key);
  const distinct = rows.find(x=>x.id===thirdKey);
  assert.ok(actual && distinct, 'Both rated workers must match the unmodified scheduling filters');
  assert.equal(actual.rating,28/6);
  assert.equal(distinct.rating,42/9);
  assert.ok(rows.findIndex(x=>x.id===key)<rows.findIndex(x=>x.id===thirdKey),
    'Equal exact averages use the existing stable worker identifier order');
  const fine = await mission({ workers:[third] });
  await pair(employer,fine.ids[0],third,5,3);
  const preciseMatch = (await snapshot()).candidates;
  const precise = preciseMatch.find(x=>x.id===thirdKey);
  assert.equal(precise.rating.toFixed(1),actual.rating.toFixed(1));
  assert.ok(precise.rating>actual.rating);
  assert.ok(preciseMatch.findIndex(x=>x.id===thirdKey)<preciseMatch.findIndex(x=>x.id===key));
  const wave = await rpc(employer,'invitation_wave',[matchJob,'auto','5000',false,[]]);
  const newcomerIds = new Set(preciseMatch.filter(item=>item.rating===null).map(item=>item.id));
  assert.equal(wave.status,'ready');
  assert.equal(wave.candidates.length,4);
  assert.equal(wave.candidates[0],thirdKey);
  assert.ok(wave.candidates.some(id=>newcomerIds.has(id)), 'Automatic recruitment reserves one invitation for an eligible newcomer');
  ok('R','Matching actualisé, égalité neutre, ordre exact malgré l’arrondi et une place automatique pour un nouveau.');

  // A later certified recipe registration hides even previously visible ratings.
  await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)',[fine.job]);
  assert.equal((await ratings(third)).worker.count,9);
  assert.equal((await snapshot()).candidates.find(x=>x.id===thirdKey).rating,42/9);
  for (let i=0;i<8;i++) {
    const start=performance.now();
    await db.query("select * from lamthem.published_review_ratings(array[$1::uuid,$2::uuid,$3::uuid],null,statement_timestamp())",
      [worker,other,third]);
    metrics.aggregate.push(performance.now()-start);
  }

  const rollbacks = new URL('../rollbacks/',import.meta.url);
  const rollback = (await readdir(rollbacks)).find(name=>name.endsWith('_lamthem_phase_13_reviews.down.sql'));
  await db.query(await readFile(new URL(rollback,rollbacks),'utf8'));
  await check(submit(worker,a,4));
  assert.equal((await ratings(worker)).worker.count,6);
  assert.equal((await review(worker,a)).received_stars,5);
  const stats = values => {
    const sorted=[...values].sort((a,b)=>a-b), n=sorted.length;
    return {n,medianMs:Number(((sorted[(n-1)>>1]+sorted[n>>1])/2).toFixed(2))};
  };
  assert.deepEqual([...new Set(passed)].sort(),'ABCDEFGHIJKLMNOPQRSTUVWX'.split(''));
  assert.deepEqual([...new Set(supplemental)].sort((a,b)=>a-b),Array.from({length:13},(_,i)=>i+1));
  return { passed:[...new Set(passed)].sort(),supplemental:supplemental.sort((a,b)=>a-b),timings:Object.fromEntries(Object.entries(metrics).map(([k,v])=>[k,stats(v)])),
    simultaneousConnections:3,rollbackPreserved:true };
}
