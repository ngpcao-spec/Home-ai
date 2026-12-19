import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { changeRegistrationSlot, registrationChanges, registrationPreferences, restoreRegistration } from '../lamthem/src/domain/worker-registration.js';
import { renderWorkerRegistration } from '../lamthem/src/screens/worker-registration-view.js';

const catalogue = [
  { id: 'restaurant', code: 'restaurant_service', label: 'Phục vụ nhà hàng', category: 'Nhà hàng', category_code: 'food', available: true },
  { id: 'barista', code: 'barista', label: 'Pha chế', category: 'Nhà hàng', category_code: 'food', available: true },
  { id: 'cleaning', code: 'home_cleaning', label: 'Dọn dẹp nhà cửa', category: 'Gia đình', category_code: 'home', available: true },
];
const morning = { start: '07:00', end: '12:00' };
const afternoon = { start: '12:00', end: '17:00' };
const custom = { start: '18:10', end: '22:35' };
const snapshot = () => ({
  catalogue, suggestions: { popular: ['barista'] },
  revision: 'a'.repeat(64),
  activities: [{ activity_id: 'cleaning', active: false, min_hourly_vnd: '25000' }],
  radius: 5000, address: 'Địa chỉ đã lưu', weekly: [[], [], [], [], [], [], [custom]],
});

test('registration writes only changes to existing preferences and keeps optional minimum wages distinct', () => {
  const before = snapshot();
  const draft = registrationPreferences(before);
  draft.activities.push({ id: 'restaurant', active: true, rate: '35.000' }, { id: 'barista', active: true, rate: '' });
  draft.radius = 10000;
  draft.weekly = changeRegistrationSlot(draft.weekly, [0, 2], morning);
  draft.weekly = changeRegistrationSlot(draft.weekly, [2], afternoon);
  const result = registrationChanges(before, draft, null);
  assert.deepEqual(result.activities.values, [
    { activity_id: 'cleaning', active: false, min_hourly_vnd: '25000' },
    { activity_id: 'restaurant', active: true, min_hourly_vnd: '35000' },
    { activity_id: 'barista', active: true, min_hourly_vnd: null },
  ]);
  assert.deepEqual(result.radius, { before: 5000, value: 10000 });
  assert.deepEqual(result.week, { 1: { before: [], slots: [morning] }, 3: { before: [], slots: [morning, afternoon] } });
  assert.equal(result.reference, undefined);
  assert.deepEqual(draft.weekly[6], [custom]);
  assert.deepEqual(registrationChanges(before, registrationPreferences(before), null), {});
});

test('groups of days retain distinct hours and reject overlapping replacements as a unit', () => {
  const weekly = [[], [], [custom], [], [], [morning], []];
  const applied = changeRegistrationSlot(weekly, [0, 5], morning);
  assert.deepEqual(applied[0], [morning]);
  assert.deepEqual(applied[5], [morning]);
  assert.deepEqual(changeRegistrationSlot(applied, [0, 5], morning)[0], []);
  assert.deepEqual(changeRegistrationSlot(applied, [0, 5], morning, false), applied);
  assert.throws(() => changeRegistrationSlot(applied, [2, 6], { start: '20:00', end: '22:00' }), /trùng/);
  assert.deepEqual(applied[6], []);
  assert.deepEqual(applied[2], [custom]);
});

test('drafts resume under their own account and merge with unrelated changes from account settings', () => {
  const prior = snapshot();
  const before = registrationPreferences(prior);
  const draft = registrationPreferences(prior);
  draft.activities.push({ id: 'barista', active: true, rate: '' });
  draft.weekly[2] = [afternoon];
  draft.address = 'Địa chỉ mới chưa xác nhận';
  const stored = { owner: 'worker', before, draft, step: 'availability' };
  const latest = { ...snapshot(), radius: 3000, weekly: [[morning], [], [], [], [], [], [custom]],
    activities: [...prior.activities, { activity_id: 'restaurant', active: true, min_hourly_vnd: '42000' }] };
  assert.equal(restoreRegistration(latest, stored, 'someone-else'), null);
  const resumed = restoreRegistration(latest, stored, 'worker');
  assert.equal(resumed.step, 'availability');
  assert.equal(resumed.draft.radius, 3000);
  assert.equal(resumed.draft.activities.find(row => row.id === 'restaurant').rate, '42000');
  assert.equal(resumed.draft.activities.find(row => row.id === 'barista').active, true);
  assert.deepEqual(resumed.draft.weekly, [[morning], [], [afternoon], [], [], [], [custom]]);
  assert.equal(resumed.draft.address, draft.address);
  assert.equal(resumed.position, undefined);
  assert.throws(() => registrationChanges(latest, resumed.draft, null), /xác nhận vị trí/);
  assert.deepEqual(registrationChanges(latest, resumed.draft, { latitude: 12.24, longitude: 109.19 }).reference,
    { before: prior.address, label: draft.address, latitude: 12.24, longitude: 109.19 });
});

test('the guided view shows real catalogue choices, optional address confirmation and no automatic GPS action', () => {
  const before = snapshot();
  const state = {
    step: 'activities', snapshot: before, draft: registrationPreferences(before), days: [],
    custom: {}, isFirstRegistration: true, bulkRate: '',
  };
  const document = new JSDOM(renderWorkerRegistration(state)).window.document;
  assert.equal(document.querySelector('progress').value, 1);
  assert.equal(document.querySelector('[data-worker-action=activity]').dataset.workerValue, 'barista');
  assert.ok(document.querySelector('[data-worker-action=toggle-search]'));
  assert.equal(document.querySelector('[data-worker-action=locate]'), null);
  const missing = new JSDOM(renderWorkerRegistration({ ...state, step: 'travel', addressOpen: true,
    snapshot: { ...before, address: '' }, draft: { ...state.draft, address: '' } })).window.document;
  assert.ok(missing.querySelector('[data-worker-action=locate]'));
  assert.match(missing.querySelector('[data-worker-action=skip-address]').textContent, /Bổ sung/);
});
