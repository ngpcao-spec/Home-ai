import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { collectHomeMissions, needsMoreHomeRequests, renderHome, renderHomeRequests, renderUpcoming } from '../lamthem/src/screens/home.js';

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
    pay_type: 'hourly', pay_vnd: 35000, mission: { state: 'reconfirmed' } }], now);
  const [withoutTerms] = collectHomeMissions([booking('missing', '18:00', '22:00')], [], now);
  const document = new JSDOM(renderHome({ today: day, pendingInvitations: 3, homeMissions: [mission, withoutTerms] },
    { availabilityStatus: 'ready' })).window.document;

  assert.equal(document.querySelector('[data-home-invitation-count]').textContent, '3');
  assert.equal(document.querySelector('[data-home-mission-count]').textContent, '2');
  assert.equal(document.querySelector('textarea'), null);
  assert.equal(document.querySelector('a[href="#/calendar"]'), null);
  assert.doesNotMatch(document.body.textContent, /Lịch rảnh của bạn/);
  assert.equal(document.querySelector('.jade-home-actions [data-action=worker-registration] strong').textContent, 'Tìm việc');
  assert.equal(document.querySelector('.jade-home-statuses [data-action=home-invitations] small').textContent, 'Lời mời mới');
  assert.equal(document.querySelector('.jade-home-actions [data-action=focus-recruitment] strong').textContent, 'Tìm người');
  const [first, second] = document.querySelectorAll('[data-home-missions] button');
  assert.equal(first.querySelector('.jade-home-mission-state').textContent, 'Đã xác nhận có mặt');
  assert.equal(second.querySelector('.jade-home-mission-state').textContent, 'Đã xác nhận công việc');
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

test('L’accueil affiche les trois dernières demandes confirmées et permet de les ouvrir', () => {
  const updated = '2026-12-21T18:00:00Z';
  const items = [
    { id: 'draft', state: 'draft', activity: 'Bản nháp', updated_at: updated },
    { id: 'recent', state: 'confirmed', activity: 'Phục vụ <i>nhà hàng</i>', headcount: 2, updated_at: updated },
    { id: 'next', state: 'confirmed', activity: 'Hỗ trợ sự kiện', headcount: 1, updated_at: updated },
    { id: 'another', state: 'confirmed', activity: 'Dọn phòng', headcount: 4, updated_at: updated },
    { id: 'older', state: 'confirmed', activity: 'Bán hàng', headcount: 1, updated_at: updated },
  ];
  const html = renderHome({}, {}, { items, ready: true });
  const document = new JSDOM(html).window.document;
  const section = document.querySelector('[aria-labelledby=home-posted-title]');
  const rows = [...section.querySelectorAll('[data-action=recruitment-open]')];
  assert.deepEqual(rows.map(row => row.dataset.value), ['recent', 'next', 'another']);
  assert.equal(rows[0].querySelector('strong').textContent, 'Phục vụ <i>nhà hàng</i>');
  assert.equal(rows[0].querySelector('strong i'), null);
  assert.match(rows[0].querySelector('small').textContent, /2 người · Cập nhật 22\/12\/2026/);
  assert.equal(section.querySelector('[data-action=recruitment-posted]').textContent.trim(), 'Xem tất cả');
  assert.equal(document.querySelector('[data-action=needs-open]'), null);
});

test('L’accueil cherche les demandes confirmées au-delà d’une première page de brouillons', () => {
  const draft = { id: 'draft', state: 'draft' };
  const confirmed = { id: 'posted', state: 'confirmed' };
  assert.equal(needsMoreHomeRequests({ items: [draft], more: true }), true);
  assert.equal(needsMoreHomeRequests({ items: [draft], more: false }), false);
  assert.equal(needsMoreHomeRequests({ items: [draft, confirmed, confirmed, confirmed], more: true }), false);
  assert.match(renderHomeRequests({ items: [draft], ready: true, loading: true }), /Đang tải yêu cầu đã đăng/);
  assert.match(renderHomeRequests({ items: [draft], ready: true }), /Bạn chưa đăng yêu cầu/);
  assert.match(renderHomeRequests({ items: [], error: true }), /recruitment-retry/);
});
