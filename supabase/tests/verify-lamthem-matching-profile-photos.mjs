import assert from 'node:assert/strict';
import { rpc } from './verify-lamthem-phase14.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const job = id(910002);
const requester = id(900001);
const worker = id(1);
const otherJob = id(910010);
const outsider = id(900002);
const name = worker + '/photo.jpg';

export async function verifyMatchingProfilePhotos(db) {
  const candidateKey = async (person, recruitment = job) => (await db.query(
    'select lamthem.match_candidate_key($1,$2) as key', [recruitment, person],
  )).rows[0].key;
  const candidate = await candidateKey(worker);
  const noPhoto = await candidateKey(id(2));
  const excluded = await candidateKey(id(5));
  const otherContext = await candidateKey(worker, otherJob);
  const candidates = [candidate, noPhoto, excluded, otherContext];
  const fn = 'lamthem_match_photo_sources';
  const sources = ({ actor = requester, radius = '5000', ids = candidates } = {}) =>
    rpc(db, null, fn, [actor, job, radius, 'manual', false, ids], { role: 'service_role' });

  for (const user of [null, { id: requester }, { id: outsider }]) {
    await assert.rejects(rpc(db, user, fn, [requester, job, '5000', 'manual', false, candidates]), { code: '42501' });
  }
  await assert.rejects(sources({ actor: outsider }), { code: '42501' });
  await assert.rejects(sources({ ids: [worker] }), { code: '22023' });
  await assert.rejects(sources({ ids: Array(9).fill(candidate) }), { code: '22023' });
  console.log('OK fonction réservée au serveur, propriété du recrutement et taille de lot');

  await db.query('insert into storage.objects(bucket_id,name,owner_id) values ($1,$2,$3), ($1,$4,$5)',
    ['lamthem-profile-photos', name, worker, id(5) + '/photo.jpg', id(5)]);
  assert.deepEqual(await sources(), { [candidate]: name });
  assert.deepEqual(await sources({ radius: '1000' }), {});
  await db.query('update storage.objects set owner_id=$1 where bucket_id=$2 and name=$3', [outsider, 'lamthem-profile-photos', name]);
  assert.deepEqual(await sources(), {});
  await db.query('update storage.objects set owner_id=$1 where bucket_id=$2 and name=$3', [worker, 'lamthem-profile-photos', name]);
  console.log('OK sélection contextuelle des photos, identité du propriétaire et absence de photo');

  await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms,stopped_at) values($1,1,$2,clock_timestamp())', [job, {}]);
  assert.deepEqual(await sources(), {});
  console.log('OK recrutement arrêté sans accès aux photos');
}
