import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { collectHomeMissions, renderHome, renderUpcoming } from '../lamthem/src/screens/home.js';

const day = '2026-12-19';
const now = Date.parse(day + 'T12:00:00+07:00');
const booking = (id, start, end, title = 'Phục vụ quán cà phê') => ({ id, title, day, start, end });

test('L’accueil groupe les prochains créneaux par réservation et conserve le plus proche en heure du Vietnam', () => {
  const bookings = [
    booking('multi', '19:00', '24:00'),
    booking('past', '08:00', '12:00'),
    booking('cancelled', '14:00', '17:00'),
    booking('missing', '98:00', '99:00'),
    booking('next', '12:00', '16:00'),
    booking('multi', '17:00', '19:00'),
    booking('midnight', '21:00', '24:00'),
  ];
  const missions = collectHomeMissions(bookings, [{ id: 'cancelled', state: 'cancelled' }], now);
  assert.deepEqual(missions.map(({ id, start }) => [id, start]), [
    ['next', '12:00'], ['multi', '17:00'], ['midnight', '21:00'],
  ]);
});

test('Les compteurs et les cartes de l’accueil utilisent les données fournies et ouvrent les parcours existants', () => {
  const item = booking('real', '14:00', '19:00', '<strong>Một công việc</strong>');
  const [mission] = collectHomeMissions([item], [{ id: item.id, area: 'Lộc Thọ', address: 'Địa chỉ riêng',
    pay_type: 'hourly', pay_vnd: 35000 }], now);
  const [withoutTerms] = collectHomeMissions([booking('missing', '18:00', '22:00')], [], now);
  const document = new JSDOM(renderHome({ today: day, pendingInvitations: 3, homeMissions: [mission, withoutTerms] },
    { availabilityStatus: 'ready' })).window.document;

  assert.equal(document.querySelector('[data-home-invitation-count]').textContent, '3');
  assert.equal(document.querySelector('[data-home-mission-count]').textContent, '2');
  assert.equal(document.querySelector('textarea'), null);
  assert.equal(document.querySelector('.jade-home-actions [data-action=worker-registration] strong').textContent, 'Đăng ký việc làm');
  assert.equal(document.querySelector('.jade-home-statuses [data-action=home-invitations] small').textContent, 'Lời mời mới');
  assert.equal(document.querySelector('.jade-home-actions [data-action=focus-recruitment] strong').textContent, 'Tìm người');
  const [first, second] = document.querySelectorAll('[data-home-carousel] button');
  assert.equal(first.dataset.value, 'real');
  assert.equal(first.querySelector('strong').textContent, item.title);
  assert.equal(first.querySelector('strong strong'), null);
  assert.match(first.textContent, /Lộc Thọ/);
  assert.match(first.textContent, /35.000 ₫\/giờ/u);
  assert.doesNotMatch(first.textContent, /Địa chỉ riêng/);
  assert.equal(second.querySelector('.jade-home-mission-pay'), null);
});

test('Les compteurs de l’accueil distinguent un téléchargement, une erreur et un résultat vide', () => {
  const document = new JSDOM(renderHome({ homeMissions: null }, {})).window.document;
  assert.equal(document.querySelector('[data-home-invitation-count]').textContent, '—');
  assert.equal(document.querySelector('[data-home-mission-count]').textContent, '—');
  assert.match(document.querySelector('[data-home-upcoming]').textContent, /Đang tải/);
  assert.match(renderUpcoming({ upcoming: { error: true } }), /Thử lại/);
  assert.match(renderUpcoming({ homeMissions: [] }), /Chưa có công việc trong 30 ngày tới/);
});
