import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { contact, rpc } from './verify-lamthem-phase14.mjs';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const requester = { id: id(900001) };
const outsider = { id: id(900002) };
const [worker, newcomer, excluded] = [1,2,5].map(n => ({ id: id(n) }));
const job = id(910002);

export async function seedMatchingWorkerProfile(db) {
  const fixture = await readFile(new URL('./fixtures/lamthem_phase6_matching.sql',import.meta.url),'utf8');
  await db.query(fixture);
  await db.query("begin; set local lamthem.match_fixture='enabled'; select pg_temp.match_seed(30,clock_timestamp()); commit;");
}

export async function verifyMatchingWorkerProfile(db) {
  const key = async (person, request = job) => (await db.query(
    'select lamthem.match_candidate_key($1,$2) as key',[request,person.id],
  )).rows[0].key;
  const token = await key(worker);
  const signature = 'lamthem_match_worker_profile';
  const params = [requester.id,job,token,'5000','manual',false];
  const profile = (patch = {}) => rpc(db,requester,signature,[
    requester.id, patch.job ?? job, patch.token ?? token, patch.radius ?? '5000', patch.mode ?? 'manual', patch.expand ?? false,
  ]);
  const deny = (result, code = '42501') => assert.rejects(result,{ code });
  const passed = [];
  function pass(label) { passed.push(label); console.log('OK ' + label); }

  await db.query("update lamthem.worker_activities set experience='2 năm' where worker_id=$1",[worker.id]);
  await db.query("update lamthem.profiles set avatar_url='https://lh3.googleusercontent.com/test-avatar' where user_id=$1",[worker.id]);
  await db.query(`insert into lamthem.worker_activities(worker_id,activity_id,active,experience)
    select $1,id,code<>'home_cleaning','Tél. 0900000012, adresse privée' from lamthem.activities
    where code in ('home_cleaning','barista')`,[worker.id]);

  const fresh = (await profile()).profile;
  assert.deepEqual(Object.keys(fresh).sort(),[
    'activities','avatar','completed_count','distance_m','favorite','id','name','rating','review_count','selectable',
  ]);
  assert.equal(fresh.id,token);
  assert.equal(fresh.name,'Trần Văn Nam');
  assert.equal(fresh.avatar,'https://lh3.googleusercontent.com/test-avatar');
  assert.deepEqual(fresh.activities,[
    { category:'food', label:'Phục vụ nhà hàng', experience:'2 năm' },
    { category:'food', label:'Pha chế' },
  ]);
  assert.equal(fresh.distance_m % 500,0);
  assert.equal(fresh.selectable,true);
  assert.doesNotMatch(JSON.stringify(fresh),/0900000012|adresse privée|longitude|latitude|user_id|bank|schedule|Địa chỉ/);
  const newcomerProfile = (await profile({ token:await key(newcomer) })).profile;
  assert.equal(newcomerProfile.rating,null);
  assert.equal(newcomerProfile.review_count,0);
  assert.equal(newcomerProfile.completed_count,0);
  assert.ok(newcomerProfile.activities.every(item=>!Object.hasOwn(item,'experience')));
  pass('Projection minimale, activités actives, expérience structurée, distance arrondie et nouveau profil');

  await deny(rpc(db,null,signature,params));
  await deny(rpc(db,outsider,signature,params));
  await deny(rpc(db,outsider,signature,[outsider.id,...params.slice(1)]));
  await deny(rpc(db,{ ...requester, anonymous:true },signature,params));
  await deny(contact(db,requester,'select longitude from lamthem.match_reference_locations where worker_id=$1',[worker.id]));
  await deny(contact(db,requester,'select * from lamthem.payment_qr_shares'));
  await deny(contact(db,requester,'select * from lamthem.reviews'));
  await deny(profile({ token:'malformed' }),'22023');
  assert.equal((await profile({ job:id(910010) })).status,'unavailable');
  assert.equal((await profile({ token:await key(excluded) })).status,'unavailable');
  pass('Accès anonyme, comptes tiers, accès aux données privées et identifiant hors contexte refusés');

  const real = await paymentMission(db,{ requester:requester.id,workers:[worker.id],daysAgo:3,description:'Phục vụ ca tối' });
  const recipe = await paymentMission(db,{ requester:requester.id,workers:[worker.id],daysAgo:5 });
  await db.query('insert into lamthem.review_recipe_jobs(job_id) values($1)',[recipe.job]);
  await db.query("update lamthem.recruitment_assignments set work_confirmed_at=statement_timestamp()-interval '1 hour' where invitation_id=$1",real.ids);
  await rpc(db,requester,'lamthem_submit_review',[requester.id,real.ids[0],5]);
  const hidden = (await profile()).profile;
  assert.deepEqual([hidden.rating,hidden.review_count,hidden.completed_count],[null,0,1]);
  await rpc(db,worker,'lamthem_submit_review',[worker.id,real.ids[0],4]);
  const rated = (await profile()).profile;
  assert.deepEqual([rated.rating,rated.review_count,rated.completed_count],[5,1,1]);
  pass('Seuls les avis publiés et les missions réalisées hors recette alimentent la fiche');

  assert.equal((await profile({ mode:'auto' })).profile.selectable,false);
  assert.equal((await profile({ mode:'favorites' })).status,'unavailable');
  await rpc(db,requester,'lamthem_set_match_favorite',[requester.id,job,token,true]);
  assert.equal((await profile({ mode:'favorites' })).profile.favorite,true);
  await rpc(db,requester,'lamthem_set_match_favorite',[requester.id,job,token,false]);
  assert.equal((await profile({ mode:'favorites',expand:true })).profile.favorite,false);
  assert.equal((await profile({ radius:'1000' })).status,'unavailable');
  pass('Mode automatique, rayon et favoris appliquent les filtres du matching existant');

  await db.query('insert into lamthem.match_bookings select $1,job_id,starts_at,ends_at from lamthem.job_slots where job_id=$2',[worker.id,job]);
  assert.deepEqual(await profile(),{ owner:requester.id,status:'unavailable' });
  const invites = (await db.query('select count(*)::integer as n from lamthem.invitations where job_id=$1',[job])).rows[0].n;
  assert.equal(invites,0);
  pass('Réservation concurrente détectée et aucune invitation créée par la lecture de la fiche');
  return passed;
}
