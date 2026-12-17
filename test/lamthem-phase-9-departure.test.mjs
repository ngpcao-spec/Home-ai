import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDepartureHandler } from '../supabase/functions/lamthem-estimate-departure/handler.js';

const worker = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const invitation = '00000000-0000-4000-8000-000000000011';
const job = '00000000-0000-4000-8000-000000000021';
const departedAt = '2026-12-17T10:40:00Z';
const origin = { latitude: 12.244, longitude: 109.193 };
const destination = { latitude: 12.248, longitude: 109.197 };
const request = { owner: worker, invitation, action: 'estimate', position: origin, consent: true };
const goodRoute = { routes: [{ duration: '719.5s', distanceMeters: 3800 }] };
const googlePath = '/directions/v2:computeRoutes';
const rpcNames = {
  available: 'lamthem_google_departure_available',
  claim: 'lamthem_claim_google_departure_estimate',
  finish: 'lamthem_finish_google_departure_estimate',
};

function sandbox({ key = 'test-google-key', enabled = 'true', cap, exhausted = false, missing = false,
  routeStatus = 200, routeResponse = goodRoute, routeError = false, lateArrival = false, broadcastStatus = 202 } = {}) {
  const metrics = [];
  const writes = [];
  const broadcasts = [];
  let claimed = false;
  let googleCalls = 0;
  let authCalls = 0;
  const env = {
    SUPABASE_URL: 'https://project.example.invalid', SUPABASE_ANON_KEY: 'local-anon', SUPABASE_SERVICE_ROLE_KEY: 'local-service',
    LAMTHEM_GOOGLE_MAPS_API_KEY: key, LAMTHEM_GOOGLE_MAPS_ENABLED: enabled, LAMTHEM_GOOGLE_MAPS_MONTHLY_CAP: cap,
  };
  const handler = createDepartureHandler({ env: name => env[name], log: event => metrics.push(event),
    async fetcher(url, options) {
      const endpoint = new URL(url);
      const body = options.body ? JSON.parse(options.body) : null;
      if (endpoint.pathname === '/auth/v1/user') {
        authCalls++;
        assert.equal(options.headers.apikey, 'local-anon');
        return options.headers.Authorization === 'Bearer rejected'
          ? Response.json(null, { status: 401 }) : Response.json({ id: worker });
      }
      if (endpoint.pathname.startsWith('/rest/v1/rpc/')) {
        assert.equal(options.headers.Authorization, 'Bearer local-service');
        const name = endpoint.pathname.split('/').at(-1);
        writes.push({ name, body });
        if (name === rpcNames.available) return Response.json(!exhausted);
        if (name === rpcNames.claim) {
          if (claimed || missing || exhausted) return Response.json(null);
          claimed = true;
          return Response.json(destination);
        }
        assert.equal(name, rpcNames.finish);
        return Response.json(body.p_computed && !lateArrival ? { job, departed_at: departedAt } : null);
      }
      if (endpoint.pathname === '/realtime/v1/api/broadcast') {
        assert.equal(options.headers.Authorization, 'Bearer local-service');
        assert.equal(endpoint.search, '');
        broadcasts.push(body);
        return new Response(null, { status: broadcastStatus });
      }
      googleCalls++;
      assert.equal(endpoint.origin, 'https://routes.googleapis.com');
      assert.equal(endpoint.pathname, googlePath);
      assert.equal(endpoint.search, '');
      assert.equal(options.headers['X-Goog-Api-Key'], 'test-google-key');
      assert.equal(options.headers['X-Goog-FieldMask'], 'routes.duration,routes.distanceMeters');
      assert.equal(options.redirect, 'error');
      assert.deepEqual(body, {
        origin: { location: { latLng: origin } },
        destination: { location: { latLng: destination } },
        travelMode: 'TWO_WHEELER',
        computeAlternativeRoutes: false,
      });
      if (routeError) throw new TypeError('simulated network failure');
      return Response.json(routeResponse, { status: routeStatus });
    },
  });
  const send = async (body, authorization = 'Bearer a.b.c') => {
    const response = await handler(new Request('https://edge.example.invalid', {
      method: 'POST',
      headers: { Origin: 'https://ngpcao-spec.github.io', Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { code: response.status, data: await response.json() };
  };
  return { send, writes, broadcasts, metrics, googleCalls: () => googleCalls, authCalls: () => authCalls };
}

test('un départ concurrent ne produit qu’un appel Google et un seul envoi privé éphémère', async () => {
  const rig = sandbox();
  const results = await Promise.all([rig.send(request), rig.send(request)]);
  assert.deepEqual(results.map(x => x.data.status).sort(), ['estimated', 'unavailable']);
  assert.equal(rig.googleCalls(), 1);
  assert.deepEqual(rig.writes[0], { name: rpcNames.claim, body: {
    p_worker: worker, p_invitation: invitation, p_monthly_cap: 1000,
  } });
  assert.deepEqual(rig.writes.at(-1), { name: rpcNames.finish, body: {
    p_worker: worker, p_invitation: invitation, p_computed: true,
  } });
  assert.deepEqual(rig.broadcasts, [{ messages: [{
    topic: 'lamthem-departure:' + job, event: 'estimate', private: true,
    payload: { invitation, departed_at: departedAt, duration_seconds: 720, distance_meters: 3800 },
  }] }]);
  assert.doesNotMatch(JSON.stringify({ results, writes: rig.writes, metrics: rig.metrics }),
    /12\.24|109\.19|test-google-key|local-service|3800|duration_seconds/);
});

test('une erreur réseau, un quota Google ou une API inactive ne relancent jamais un départ', async () => {
  for (const config of [{ routeError: true }, { routeStatus: 403 }, { routeStatus: 429 }, { routeStatus: 503 }]) {
    const rig = sandbox(config);
    for (let tries = 0; tries < 2; tries++) assert.equal((await rig.send(request)).data.status, 'unavailable');
    assert.equal(rig.googleCalls(), 1);
    assert.deepEqual(rig.writes.filter(x => x.name === rpcNames.finish).map(x => x.body.p_computed), [false]);
    assert.equal(rig.broadcasts.length, 0);
  }
});

test('un itinéraire introuvable ou incohérent ne donne aucune estimation', async () => {
  for (const routeResponse of [{ routes: [] }, { routes: [{ duration: '-1s', distanceMeters: 100 }] },
    { routes: [{ duration: '720s', distanceMeters: -1 }] }, { routes: [{ duration: '720' }] }]) {
    const rig = sandbox({ routeResponse });
    assert.equal((await rig.send(request)).data.status, 'unavailable');
    assert.equal(rig.broadcasts.length, 0);
  }
});

test('la clé, l’activation et un plafond strictement positif sont nécessaires', async () => {
  for (const config of [{ key: '' }, { enabled: 'false' }, { cap: '0' }, { cap: '1e3' }]) {
    const rig = sandbox(config);
    assert.deepEqual((await rig.send({ owner: worker, action: 'availability' })).data, { owner: worker, available: false });
    assert.equal((await rig.send(request)).data.status, 'unavailable');
    assert.equal(rig.writes.length, 0);
    assert.equal(rig.googleCalls(), 0);
  }
});

test('le plafond épuisé et une destination absente empêchent l’appel Google', async () => {
  const exhausted = sandbox({ cap: '25', exhausted: true });
  assert.equal((await exhausted.send({ owner: worker, action: 'availability' })).data.available, false);
  assert.equal((await exhausted.send(request)).data.status, 'unavailable');
  assert.ok(exhausted.writes.every(x => x.body.p_monthly_cap === 25));
  const missing = sandbox({ missing: true });
  assert.equal((await missing.send(request)).data.status, 'unavailable');
  assert.equal(exhausted.googleCalls() + missing.googleCalls(), 0);
});

test('une arrivée antérieure à la fin du calcul ou un échec du canal bloque l’affichage', async () => {
  for (const config of [{ lateArrival: true }, { broadcastStatus: 503 }]) {
    const rig = sandbox(config);
    assert.equal((await rig.send(request)).data.status, 'unavailable');
    assert.equal((await rig.send(request)).data.status, 'unavailable');
    assert.equal(rig.googleCalls(), 1);
    assert.equal(rig.broadcasts.length, config.lateArrival ? 0 : 1);
  }
});

test('sans consentement, GPS valide ou identité autorisée, aucune estimation n’est consommée', async () => {
  const rig = sandbox();
  assert.equal((await rig.send({ ...request, position: null })).code, 400);
  assert.equal((await rig.send({ ...request, position: { latitude: 120, longitude: 5 } })).code, 400);
  assert.equal((await rig.send({ ...request, consent: false })).code, 400);
  assert.equal((await rig.send({ ...request, owner: other })).code, 403);
  assert.equal((await rig.send(request, 'Bearer rejected')).code, 401);
  assert.equal((await rig.send(request, '')).code, 401);
  assert.equal(rig.authCalls(), 2);
  assert.equal(rig.writes.length + rig.googleCalls(), 0);
});
