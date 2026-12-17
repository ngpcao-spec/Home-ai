import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { renderHeaderLocation } from '../lamthem/src/components/shell.js';
import { liveAvailabilityEnd, liveAvailabilityForm } from '../lamthem/src/screens/live-availability.js';
import { renderHome } from '../lamthem/src/screens/home.js';
import { createLiveAvailabilityRepository, currentPosition } from '../lamthem/src/services/live-availability.js';

test('L’heure de fin suit la date vietnamienne et atteint minuit sans dépasser le jour courant', () => {
  const now = new Date('2026-12-15T12:30:10Z');
  assert.equal(liveAvailabilityEnd('2026-12-15', '22:00', now), Date.parse('2026-12-15T15:00Z'));
  assert.equal(liveAvailabilityEnd('2026-12-15', '00:00', now), Date.parse('2026-12-15T17:00Z'));
  assert.equal(liveAvailabilityEnd('2026-12-15', '19:30', now), null);
  assert.equal(liveAvailabilityEnd('2026-12-14', '22:00', now), null);
  const view = new JSDOM(liveAvailabilityForm(now)).window.document;
  assert.equal(view.querySelector('form').dataset.day, '2026-12-15');
  assert.equal(view.querySelector('input').value, '22:00');
});

test('L’accueil indique l’état confirmé, le chargement, l’expiration et le réessai', () => {
  const data = { accepted: [], profile: { city: 'Nha Trang' }, mode: 'account' };
  const view = state => new JSDOM(renderHome(data, state, '')).window.document;
  const switchAt = state => view(state).querySelector('[role=switch]');
  assert.equal(switchAt({ availabilityStatus: 'loading' }).disabled, true);
  assert.equal(switchAt({ availabilityStatus: 'ready', availabilityUntil: Date.now() + 10_000 }).getAttribute('aria-checked'), 'true');
  assert.equal(switchAt({ availabilityStatus: 'ready', availabilityUntil: Date.now() - 1 }).getAttribute('aria-checked'), 'false');
  assert.match(view({ availabilityStatus: 'error' }).querySelector('[data-action=availability]').textContent, /Thử lại/);
});

test('L’accueil affiche la ville du profil comme texte', () => {
  const city = 'Nha Trang <Vĩnh Hải> & Vĩnh Phước';
  const document = new JSDOM(renderHeaderLocation(city)).window.document;
  assert.equal(document.querySelector('[data-action=location] span').textContent, city);
  assert.equal(document.querySelector('vĩnh'), null);
});

test('La position est demandée une fois et un refus est transmis sans valeur de secours', async () => {
  let calls = 0;
  const point = await currentPosition({ getCurrentPosition(success, _error, options) {
    calls++;
    assert.equal(options.maximumAge, 0);
    success({ coords: { latitude: 12.2, longitude: 109.2 }, timestamp: 1234567890 });
  } });
  assert.equal(calls, 1);
  assert.equal(point.latitude, 12.2);
  await assert.rejects(currentPosition({ getCurrentPosition(_success, failure) { failure({ code: 1 }); } }), { code: 1 });
  await assert.rejects(currentPosition(undefined), /NO_GEOLOCATION/);
});

test('Les RPC confirment le propriétaire et l’arrêt n’envoie aucune coordonnée', async () => {
  const calls = [];
  const client = { async rpc(name, params) {
    calls.push({ name, params });
    return { data: { owner: params.p_owner, until: params.p_until ?? null } };
  } };
  const service = createLiveAvailabilityRepository(client);
  const until = Date.parse('2026-12-15T15:00Z');
  assert.equal(await service.load('worker'), null);
  assert.equal(await service.save('worker', until, { latitude: 12.2, longitude: 109.2, locatedAt: '2026-12-15T12:00:00Z' }), until);
  assert.equal(await service.save('worker', null), null);
  assert.equal(calls[0].name, 'lamthem_get_live_availability');
  assert.equal(calls[1].params.p_latitude, 12.2);
  assert.deepEqual(calls[2].params, { p_owner: 'worker', p_until: null, p_latitude: null, p_longitude: null, p_located_at: null });
  await assert.rejects(createLiveAvailabilityRepository({
    rpc: async () => ({ data: { owner: 'another-worker', until: null } }),
  }).load('worker'), /INVALID_AVAILABILITY/);
});
