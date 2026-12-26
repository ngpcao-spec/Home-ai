import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { participantAvatar } from '../lamthem/src/components/participant-avatar.js';
import { accountFavorites } from '../lamthem/src/screens/account.js';
import { chatThread } from '../lamthem/src/screens/chat-view.js';
import { invitationDetail, invitationList, invitationProgress } from '../lamthem/src/screens/invitations.js';
import { renderMessageCenter } from '../lamthem/src/screens/messages.js';
import { createParticipantPhotos } from '../lamthem/src/screens/participant-photos.js';
import { renderReview } from '../lamthem/src/screens/reviews.js';
import { settlementView } from '../lamthem/src/screens/settlement-view.js';
import { createMatchingRepository } from '../lamthem/src/services/matching-repository.js';
import { createMatchingHandler } from '../supabase/functions/lamthem-match-workers/handler.js';

const owner = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const invitation = '00000000-0000-4000-8000-000000000101';
const reference = 'invitation:' + invitation;
const favorite = 'a'.repeat(64);
const favoriteReference = 'favorite:' + favorite;
const imageBytes = new Uint8Array([255, 216, 255, 224, 25, 255, 217]);
const jpeg = new Blob([imageBytes], { type: 'image/jpeg' });
const slot = { start: '2030-01-08T11:00:00Z', end: '2030-01-08T15:00:00Z' };

test('the same invitation reference identifies the portrait in all participant views', () => {
  const offer = { id: invitation, activity: 'Phục vụ', requester: 'Nguyễn An', state: 'accepted', pay_type: 'hourly',
    pay_vnd: 35000, individual_vnd: 140000, slots: [slot], days: 1, mission: null };
  const payment = { invitation, counterparty: 'Nguyễn An', state: 'unpaid', activity: offer.activity,
    planned_vnd: '140000', slots: [slot] };
  const views = [
    chatThread({ name: offer.requester }, invitation),
    renderMessageCenter([{ conversation: invitation, activity: offer.activity }]),
    renderMessageCenter([], { items: [offer], ready: true }),
    invitationList({ items: [offer], ready: true }, true),
    invitationDetail(offer),
    invitationProgress({ state: 'filled', headcount: 1, confirmed: 1, remaining: 0, pending: 0, refused: 0,
      invitations: [{ id: invitation, name: 'Nguyễn An', state: 'accepted' }],
    }),
    renderReview({ data: { invitation, counterparty: offer.requester, activity: offer.activity, state: 'pending_resolution' } }),
    settlementView({ kind: 'detail', data: payment }),
    settlementView({ kind: 'team', data: { assignments: [payment] } }),
  ];
  for (const markup of views) assert.ok(markup.includes('data-participant-photo="' + reference + '"'), markup.slice(0,100));
  assert.ok(accountFavorites([{ id: favorite, name: 'Nguyễn An' }]).includes(favoriteReference));
  assert.match(chatThread({ name: offer.requester, avatar: 'https://lh3.googleusercontent.com/portrait' }, invitation), /referrerpolicy="no-referrer"/);
  assert.doesNotMatch(participantAvatar('wrong" data-leak="1', { avatar: 'https://other.invalid/photo' }), /data-participant-photo|other.invalid|data-leak/);
});

test('the existing Edge authenticates participant photos, limits references and returns only permitted JPEGs', async () => {
  const calls = [];
  const publicOrigin = 'https://ngpcao-spec.github.io';
  const path = other + '/photo.jpg';
  const thirdRef = 'invitation:00000000-0000-4000-8000-000000000102';
  const refs = [reference, favoriteReference, thirdRef];
  const handler = createMatchingHandler({ env: key => ({
    SUPABASE_URL: 'https://local.invalid', SUPABASE_ANON_KEY: 'fixture-anon', SUPABASE_SERVICE_ROLE_KEY: 'fixture-server',
  })[key], fetcher: async (url, init) => {
    calls.push(url);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
    assert.equal(init.headers.Authorization, 'Bearer fixture-server');
    if (url.endsWith('/lamthem_participant_photo_sources')) {
      assert.deepEqual(JSON.parse(init.body), { p_actor: owner, p_refs: refs });
      return Response.json({ [reference]: path, [favoriteReference]: path, [thirdRef]: 'https://storage-elsewhere.invalid/photo.jpg' });
    }
    assert.equal(url, 'https://local.invalid/storage/v1/object/authenticated/lamthem-profile-photos/' + path);
    assert.equal(init.redirect, 'error');
    return new Response(jpeg);
  } });
  const call = (body, authorization = 'Bearer fixture.jwt') => handler(new Request('https://local.invalid', {
    method: 'POST', headers: { Origin: publicOrigin, Authorization: authorization, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  assert.equal((await call({ owner, participants: refs }, '')).status, 401);
  assert.equal((await call({ owner, participants: [other] })).status, 400);
  assert.equal((await call({ owner, participants: [null] })).status, 400);
  assert.equal((await call({ owner, participants: Array(9).fill(reference) })).status, 400);
  assert.equal((await call({ owner, participants: refs, photo_ids: [favorite] })).status, 400);
  assert.equal((await call({ owner: other, participants: refs })).status, 403);
  assert.equal(calls.length, 1);
  const reply = await call({ owner, participants: refs });
  assert.equal(reply.status, 200);
  assert.equal(reply.headers.get('cache-control'), 'no-store');
  const form = await reply.formData();
  assert.deepEqual([...form.keys()], ['owner', reference, favoriteReference]);
  assert.equal(calls.filter(url => url.includes('/storage/')).length, 1);
  assert.equal(form.get('owner'), owner);
  assert.equal(form.get(reference).name, 'photo.jpg');
  assert.deepEqual(new Uint8Array(await form.get(reference).arrayBuffer()), imageBytes);
  assert.ok([...form.values()].every(value => typeof value !== 'string' || !value.includes(path)));

});

test('the participant photo repository rejects another account and consumes only requested JPEG parts', async () => {
  const form = new FormData();
  form.set('owner', owner);
  form.set(reference, jpeg, 'photo.jpg');
  form.set(favoriteReference, jpeg, 'photo.jpg');
  const repo = createMatchingRepository({ functions: { async invoke(name, options) {
    assert.equal(name, 'lamthem-match-workers');
    assert.deepEqual(options.body.participants, [reference]);
    return { data: form };
  } } });
  assert.deepEqual([...await repo.participantPhotos(owner, [reference])], [[reference, form.get(reference)]]);
  await assert.rejects(repo.participantPhotos(other, [reference]), /INVALID_MATCH_PHOTOS/);
});

async function until(read) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const result = read();
    if (result) return result;
    await delay(5);
  }
  assert.fail('L’avatar attendu n’est pas apparu');
}

test('the portrait loader reuses a batch across screens and removes old-account images and pending work', async () => {
  const browser = new JSDOM('<main></main>');
  const main = browser.window.document.querySelector('main');
  const original = globalThis.MutationObserver;
  globalThis.MutationObserver = browser.window.MutationObserver;
  const calls = [];
  let pending;
  const photos = createParticipantPhotos(main, (actor, ids, signal) => {
    calls.push({ actor, ids, signal });
    if (ids.includes(favoriteReference)) return new Promise(resolve => { pending = resolve; });
    return Promise.resolve(actor === owner ? new Map([[reference, jpeg]]) : new Map());
  });
  try {
    main.innerHTML = participantAvatar(invitation) + participantAvatar(invitation);
    photos.setAccount(owner);
    const firstImage = await until(() => main.querySelector('[data-participant-upload]'));
    assert.equal(main.querySelectorAll('[data-participant-upload]').length, 2);
    assert.deepEqual(calls.map(call => call.ids), [[reference]]);
    const source = firstImage.src;
    assert.equal(await (await fetch(source)).blob().then(file => file.size), jpeg.size);

    main.innerHTML = participantAvatar(invitation) + participantAvatar(favorite, { kind: 'favorite' });
    await until(() => pending && main.querySelector('[data-participant-upload]'));
    const secondSource = main.querySelector('[data-participant-upload]').src;
    assert.equal(calls.filter(call => call.ids.includes(reference)).length, 1);
    await assert.rejects(fetch(source), /fetch failed/);
    photos.setAccount(null);
    assert.equal(main.querySelectorAll('[data-participant-upload]').length, 0);
    await assert.rejects(fetch(secondSource), /fetch failed/);
    assert.ok(calls.at(-1).signal.aborted);
    main.innerHTML = participantAvatar(invitation);
    photos.setAccount(other);
    pending(new Map([[favoriteReference, jpeg]]));
    await until(() => calls.some(call => call.actor === other));
    assert.equal(main.querySelectorAll('[data-participant-upload]').length, 0);
  } finally {
    photos.setAccount(null);
    globalThis.MutationObserver = original;
    browser.window.close();
  }
});
