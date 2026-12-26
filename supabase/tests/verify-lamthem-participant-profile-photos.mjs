import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';
import { rpc } from './verify-lamthem-phase14.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const path = person => person + '/photo.jpg';
const role = { role: 'service_role' };

export async function verifyParticipantProfilePhotos(db) {
  const [requester, outsider, worker, newWorker, pendingWorker] = [900001, 900002, 1, 2, 5].map(id);
  const { ids: [accepted, noPhoto] } = await paymentMission(db, { requester, workers: [worker, newWorker] });
  const pending = randomUUID();
  await db.query("insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at) "
    + "select $1,job_id,wave_key,$2,radius,distance_m,'open',sent_at,expires_at from lamthem.invitations where id=$3",
    [pending, pendingWorker, accepted]);
  const favorite = 'favorite:' + (await db.query('select lamthem.match_candidate_key($1,$2) as ref', [requester, worker])).rows[0].ref;
  const acceptedRef = 'invitation:' + accepted;
  const missingRef = 'invitation:' + noPhoto;
  const pendingRef = 'invitation:' + pending;
  const fn = 'lamthem_participant_photo_sources';
  const get = (actor, refs) => rpc(db, null, fn, [actor, refs], role);
  for (const user of [null, { id: requester }, { id: worker }]) {
    await assert.rejects(rpc(db, user, fn, [requester, [acceptedRef]]), { code: '42501' });
  }
  await assert.rejects(get(requester, [worker]), { code: '22023' });
  await assert.rejects(get(requester, Array(9).fill(acceptedRef)), { code: '22023' });
  await assert.rejects(get(null, [acceptedRef]), { code: '22023' });
  console.log('OK privilège réservé au serveur et références strictement bornées');

  await db.query("insert into storage.objects(bucket_id,name,owner_id) select 'lamthem-profile-photos',person || '/photo.jpg',person from unnest($1::text[]) person",
    [[requester, worker, pendingWorker, outsider]]);
  await db.query('insert into lamthem.match_favorites(requester_id,worker_id) values($1,$2)', [requester, worker]);
  assert.deepEqual(await get(requester, [acceptedRef, acceptedRef, pendingRef, missingRef, favorite]), {
    [acceptedRef]: path(worker), [pendingRef]: path(pendingWorker), [favorite]: path(worker),
  });
  assert.deepEqual(await get(worker, [acceptedRef, pendingRef, favorite]), { [acceptedRef]: path(requester) });
  assert.deepEqual(await get(pendingWorker, [pendingRef, acceptedRef]), { [pendingRef]: path(requester) });
  assert.deepEqual(await get(outsider, [acceptedRef, pendingRef, favorite]), {});
  console.log('OK les deux sens de la relation, invitation en attente, autre membre de l’équipe et compte tiers');

  await db.query('delete from lamthem.match_favorites where requester_id=$1 and worker_id=$2', [requester, worker]);
  assert.deepEqual(await get(requester, [favorite]), {});
  await db.query("update storage.objects set owner_id=$1 where bucket_id='lamthem-profile-photos' and name=$2", [outsider, path(worker)]);
  assert.deepEqual(await get(requester, [acceptedRef, missingRef]), {});
  console.log('OK portrait absent, favori retiré et propriétaire Storage différent');
}
