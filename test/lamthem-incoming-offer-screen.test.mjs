import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { createIncomingOffers } from '../lamthem/src/screens/incoming-offer.js';

const now = () => new Date().toISOString();
const settled = () => new Promise(resolve => setImmediate(resolve));

function fixture(t, { ready = true, claimed = new Set() } = {}) {
  const { window } = new JSDOM('', { url: 'https://example.invalid/lamthem/', pretendToBeVisual: true });
  const globals = ['window', 'document', 'localStorage'].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  for (const [key] of globals) {
    Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
  }
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const owner = randomUUID();
  const notes = [];
  const selections = [];
  const attempts = [];
  window.localStorage.setItem('lamthem-offer-sound:' + owner, 'on');
  const detail = id => ({
    server_now: now(),
    invitation: {
      id, state: 'open', expires_at: new Date(Date.now() + 30_000).toISOString(),
      activity: 'Phục vụ nhà hàng', slots: [], individual_vnd: 175000, area: 'Lộc Thọ',
      address: 'Adresse à garder privée',
    },
  });
  const controller = createIncomingOffers({
    repository: () => ({ async detail(account, id) { assert.equal(account, owner); return detail(id); },
      subscribe() { return () => {}; } }),
    openDetail: (id, options) => selections.push([id, options]),
    detailIsOpen: () => false,
    announce() {},
    async claimPresentation() { return true; },
    sound: { supported: true, ready: () => ready, play(repeat) { notes.push(repeat); return true; }, stop() {} },
    async claim(account, id) {
      assert.equal(account, owner);
      attempts.push(id);
      if (claimed.has(id)) return false;
      claimed.add(id);
      return true;
    },
  });
  controller.account(owner);
  t.after(() => {
    controller.account(null);
    window.close();
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return {
    controller, owner, detail, notes, selections, attempts,
    dialog: window.document.querySelector('.incoming-offer'),
    receive: id => controller.receivePush({ id, at: now() }, owner),
  };
}

test('a visible offer appears when the audio context is suspended and leaves sound to the system', async t => {
  const ui = fixture(t, { ready: false });
  assert.equal(await ui.receive(randomUUID()), false);
  await settled();
  assert.equal(ui.dialog.open, true);
  assert.match(ui.dialog.textContent, /Bạn có lời mời làm việc mới/);
  assert.doesNotMatch(ui.dialog.textContent, /Adresse à garder privée/);
  assert.deepEqual(ui.notes, []);
  assert.deepEqual(ui.attempts, []);
});

test('Realtime and push share one sounded alert and an already claimed sound never hides a visible offer', async t => {
  const alreadyAlerted = randomUUID();
  const ui = fixture(t, { claimed: new Set([alreadyAlerted]) });
  const id = randomUUID();
  ui.controller.receive('offer', { id, at: now() }, ui.owner);
  assert.equal(await ui.receive(id), true);
  assert.ok(ui.dialog.open);
  assert.deepEqual(ui.notes, [true]);
  assert.equal(await ui.receive(id), false);
  ui.dialog.querySelector('[data-offer-action="dismiss"]').click();
  assert.equal(await ui.receive(alreadyAlerted), false);
  assert.ok(ui.dialog.open);
  assert.deepEqual(ui.attempts, [id, alreadyAlerted]);
  assert.deepEqual(ui.notes, [true]);
});

test('tapping an open invitation notification shows its actions without repeating its sound', t => {
  const ui = fixture(t);
  const id = randomUUID();
  const result = ui.detail(id);
  assert.equal(ui.controller.openFromNotification(randomUUID(), result), false);
  assert.equal(ui.controller.openFromNotification(ui.owner, {
    ...result, invitation: { ...result.invitation, expires_at: '2000-01-01T00:00:00Z' },
  }), false);
  assert.equal(ui.controller.openFromNotification(ui.owner, {
    ...result, invitation: { ...result.invitation, state: 'closed' },
  }), false);
  assert.equal(ui.controller.openFromNotification(ui.owner, result), true);
  assert.equal(ui.controller.openFromNotification(ui.owner, result), true);
  assert.deepEqual(ui.notes, []);
  ui.dialog.querySelector('[data-offer-action="details"]').click();
  assert.deepEqual(ui.selections, [[id, { result, accept: undefined }]]);
  assert.equal(ui.dialog.open, false);
});
