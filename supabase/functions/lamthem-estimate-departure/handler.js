import { computeGoogleRoute } from './google-routes.js';

const originUrl = 'https://ngpcao-spec.github.io';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const limit = 1024;

function monthlyCap(value) {
  if (value === undefined || value === null) return 1000;
  const cap = Number(value);
  return /^\d+$/.test(value) && cap <= 2147483647 ? cap : 0;
}

function point(value) {
  return Number.isFinite(value?.longitude) && Math.abs(value.longitude) <= 180
    && Number.isFinite(value?.latitude) && Math.abs(value.latitude) <= 90;
}

async function readInput(request) {
  if (!request.body || Number(request.headers.get('content-length')) > limit) throw new Error('INVALID_BODY');
  const reader = request.body.getReader();
  const bytes = new Uint8Array(limit);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (length + value.byteLength > limit) {
      await reader.cancel();
      throw new Error('INVALID_BODY');
    }
    bytes.set(value, length);
    length += value.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
}

export function createDepartureHandler({ env, fetcher = fetch, log = () => {} }) {
  const origins = new Set([originUrl, ...(env('LAMTHEM_DEPARTURE_ORIGINS') ?? '').split(',').map(item => item.trim()).filter(Boolean)]);
  const key = env('LAMTHEM_GOOGLE_MAPS_API_KEY')?.trim();
  const cap = monthlyCap(env('LAMTHEM_GOOGLE_MAPS_MONTHLY_CAP'));
  const enabled = env('LAMTHEM_GOOGLE_MAPS_ENABLED') === 'true' && Boolean(key) && cap > 0;

  return async request => {
    const origin = request.headers.get('Origin');
    if (!origins.has(origin)) return new Response(null, { status: 403 });
    const headers = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin',
      'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    };
    const json = (status, value) => new Response(JSON.stringify(value), { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return json(405, { error: 'INVALID_METHOD' });
    const authorization = request.headers.get('Authorization') ?? '';
    if (!/^Bearer [\w.-]+$/.test(authorization)) return json(401, { error: 'AUTH_REQUIRED' });
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) return json(415, { error: 'INVALID_INPUT' });

    let input;
    try { input = await readInput(request); } catch { return json(400, { error: 'INVALID_INPUT' }); }
    if (!uuid.test(input?.owner ?? '') || !['availability', 'estimate'].includes(input?.action)
      || (input.action === 'estimate' && (!uuid.test(input.invitation ?? '') || !point(input.position) || input.consent !== true))) {
      return json(400, { error: 'INVALID_INPUT' });
    }
    const base = env('SUPABASE_URL')?.replace(/\/$/, '');
    const anon = env('SUPABASE_ANON_KEY');
    const server = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !anon || !server) return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
    const signal = AbortSignal.timeout(12000);
    const started = performance.now();
    let sqlCalls = 0;
    let routeCalls = 0;
    let routeMs = 0;
    const rpc = async (name, params) => {
      sqlCalls++;
      const response = await fetcher(base + '/rest/v1/rpc/' + name, {
        method: 'POST', signal,
        headers: { apikey: server, Authorization: 'Bearer ' + server, 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      if (!response.ok) throw new Error('RPC_ERROR');
      return response.json();
    };
    const broadcast = async (target, estimate) => {
      // The batch endpoint only delivers to current subscribers. There is no persistence or replay.
      const response = await fetcher(base + '/realtime/v1/api/broadcast', {
        method: 'POST', signal,
        headers: { apikey: server, Authorization: 'Bearer ' + server, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: [{
          topic: 'lamthem-departure:' + target.job,
          event: 'estimate',
          private: true,
          payload: { invitation: input.invitation, departed_at: target.departed_at, ...estimate },
        }] }),
      });
      return response.ok;
    };
    const unavailable = () => json(200, { owner: input.owner, available: enabled, status: 'unavailable' });
    try {
      const auth = await fetcher(base + '/auth/v1/user', { headers: { apikey: anon, Authorization: authorization }, signal });
      if ([401, 403].includes(auth.status)) return json(401, { error: 'AUTH_REQUIRED' });
      if (!auth.ok) return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
      const actor = await auth.json();
      if (!uuid.test(actor?.id ?? '') || actor.is_anonymous || actor.app_metadata?.provider === 'anonymous') return json(401, { error: 'AUTH_REQUIRED' });
      if (actor.id !== input.owner) return json(403, { error: 'AUTH_REQUIRED' });
      if (input.action === 'availability') {
        const available = enabled && await rpc('lamthem_google_departure_available', { p_monthly_cap: cap }) === true;
        return json(200, { owner: actor.id, available });
      }
      if (!enabled) return unavailable();

      const params = { p_worker: actor.id, p_invitation: input.invitation };
      const destination = await rpc('lamthem_claim_google_departure_estimate', { ...params, p_monthly_cap: cap });
      if (!point(destination)) return unavailable();
      const routeStarted = performance.now();
      routeCalls++;
      let estimate = null;
      try {
        estimate = await computeGoogleRoute({
          fetcher, key, origin: input.position, destination,
          signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        });
      } catch {
        // The reserved attempt is never retried, even if delivery of the response is uncertain.
      } finally {
        routeMs = performance.now() - routeStarted;
      }
      const target = await rpc('lamthem_finish_google_departure_estimate', { ...params, p_computed: Boolean(estimate) });
      if (!estimate || !uuid.test(target?.job ?? '') || !Number.isFinite(Date.parse(target.departed_at))) return unavailable();
      return json(200, { owner: actor.id, available: true, status: await broadcast(target, estimate) ? 'estimated' : 'unavailable' });
    } catch {
      return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
    } finally {
      if (sqlCalls) log({ component: 'lamthem-estimate-departure', sql_calls: sqlCalls, route_calls: routeCalls,
        route_ms: Math.round(routeMs * 100) / 100, total_ms: Math.round((performance.now() - started) * 100) / 100 });
    }
  };
}
