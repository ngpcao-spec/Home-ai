import assert from 'node:assert/strict';
import test from 'node:test';
import {
  availabilityEnd, daySchedule, monthDays, shiftMonths, todayInVietnam, weekDays,
} from '../lamthem/src/domain/calendar.js';
import { getDemoData } from '../lamthem/src/mock/demo-data.js';
import { createDemoStore, STORAGE_KEY } from '../lamthem/src/services/demo-store.js';
import { previewSearch } from '../lamthem/src/services/search-preview.js';

test('Làm Thêm utilise la date et l’échéance du Vietnam quel que soit le fuseau de l’appareil', () => {
  const before = new Date('2026-12-14T16:59:00Z');
  const after = new Date('2026-12-14T17:00:00Z');
  assert.equal(todayInVietnam(before), '2026-12-14');
  assert.equal(todayInVietnam(after), '2026-12-15');
  assert.equal(availabilityEnd('2026-12-15', '22:00', after.getTime()), Date.parse('2026-12-15T15:00:00Z'));
  assert.equal(availabilityEnd('2026-12-14', '22:00', before.getTime()), null);
  assert.equal(availabilityEnd('2026-12-15', '25:00', after.getTime()), null);
});

test('le calendrier traverse les semaines, la fin du mois et le changement d’année', () => {
  assert.deepEqual(weekDays('2027-01-01'), [
    '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
  ]);
  assert.equal(shiftMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(shiftMonths('2026-12-31', 1), '2027-01-31');
  assert.equal(monthDays('2026-12-14').at(0), '2026-11-30');
  assert.equal(monthDays('2026-12-14').at(-1), '2027-01-03');
});

test('une mission réservée masque sa partie d’une plage libre et laisse les deux portions ouvertes', () => {
  const day = '2026-12-15';
  const data = {
    accepted: [{ day, start: '08:00', end: '12:00', title: 'Phục vụ quán cà phê' }],
    weekly: [[], [], [], [], [], [], []],
    available: [{ day, start: '07:00', end: '14:00' }],
  };
  const slots = daySchedule(day, data, [{ day, start: '13:00', end: '15:00' }]);
  assert.deepEqual(slots.map(({ start, end, type }) => [start, end, type]), [
    ['07:00', '08:00', 'available'],
    ['08:00', '12:00', 'booked'],
    ['12:00', '15:00', 'available'],
  ]);
});

test('le stockage persiste uniquement sous la clé locale de Làm Thêm', () => {
  const keys = [];
  const values = new Map([['home-ai', '{"sentinel":true}']]);
  const storage = {
    getItem(key) { keys.push(key); return values.get(key) ?? null; },
    setItem(key, value) { keys.push(key); values.set(key, value); },
  };
  const store = createDemoStore(() => storage);
  store.update({ screen: 'profile' });
  store.update({ slots: [{ day: '2026-12-15', start: '14:00', end: '16:00' }] });
  const restored = createDemoStore(() => storage).read();
  assert.equal(restored.screen, 'profile');
  assert.equal(restored.slots.length, 1);
  assert.deepEqual(new Set(keys), new Set([STORAGE_KEY]));
  assert.equal(values.get('home-ai'), '{"sentinel":true}');
});

test('la démo fonctionne en mémoire quand le navigateur refuse le stockage', () => {
  const store = createDemoStore(() => { throw new Error('Indisponible'); });
  store.update({ screen: 'jobs' });
  store.update({ availabilityUntil: 1000 });
  assert.equal(store.read().screen, 'jobs');
  assert.equal(store.read().availabilityUntil, 1000);
});

test('la simulation comprend le scénario du restaurant et signale une activité hors exemple', () => {
  const { profile, workers } = getDemoData(new Date('2026-12-14T03:00:00Z'));
  const full = previewSearch('Tối nay cần 2 bạn phục vụ từ 18h đến 22h, 35.000 đ/giờ.', workers);
  assert.equal(full.activity, 'Phục vụ nhà hàng');
  assert.equal(full.headcount, 2);
  assert.equal(full.period, 'Tối nay');
  assert.deepEqual(full.hours, { start: '18:00', end: '22:00' });
  assert.equal(full.budget, 280000);
  assert.ok(full.workers.length > 1);
  assert.ok(full.workers.every(worker => worker.name !== profile.name));
  assert.equal(previewSearch('Tối nay cần 2 bạn phục vụ', workers).hours, null);
  assert.deepEqual(previewSearch('Tôi cần sửa xe', workers).workers, []);
});
