const originUrl = 'https://ngpcao-spec.github.io';
const regions = ['ap-southeast-1', 'ap-southeast-5'];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const limit = 1024;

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
  const region = env('LAMTHEM_DEPARTURE_AWS_REGION') || 'ap-southeast-1';
  const key = env('LAMTHEM_DEPARTURE_AWS_API_KEY')?.trim();
  const enabled = Boolean(key) && regions.includes(region);
  const endpoint = enabled ? new URL('https://routes.geo.' + region + '.amazonaws.com/v2/routes') : null;
  if (endpoint) endpoint.searchParams.set('key', key);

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
      || (input.action === 'estimate' && (!uuid.test(input.invitation ?? '') || !point(input.position)))) {
      return json(400, { error: 'INVALID_INPUT' });
    }
    const base = env('SUPABASE_URL')?.replace(/\/$/, '');
    const anon = env('SUPABASE_ANON_KEY');
    const server = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !anon || !server) return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12000)]);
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
    const unavailable = () => json(200, { owner: input.owner, available: enabled, status: 'unavailable' });
    try {
      const auth = await fetcher(base + '/auth/v1/user', { headers: { apikey: anon, Authorization: authorization }, signal });
      if ([401, 403].includes(auth.status)) return json(401, { error: 'AUTH_REQUIRED' });
      if (!auth.ok) return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
      const actor = await auth.json();
      if (!uuid.test(actor?.id ?? '') || actor.is_anonymous || actor.app_metadata?.provider === 'anonymous') return json(401, { error: 'AUTH_REQUIRED' });
      if (actor.id !== input.owner) return json(403, { error: 'AUTH_REQUIRED' });
      if (input.action === 'availability') return json(200, { owner: actor.id, available: enabled });
      if (!enabled) return unavailable();

      const params = { p_worker: actor.id, p_invitation: input.invitation };
      const destination = await rpc('lamthem_claim_departure_estimate', params);
      if (!point(destination)) return unavailable();
      const routeStarted = performance.now();
      routeCalls++;
      let seconds;
      try {
        const route = await fetcher(endpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ Origin: [input.position.longitude, input.position.latitude],
            Destination: [destination.longitude, destination.latitude], TravelMode: 'Scooter', DepartNow: true }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        });
        if (!route.ok) return unavailable();
        seconds = (await route.json())?.Routes?.[0]?.Summary?.Duration;
      } finally {
        routeMs = performance.now() - routeStarted;
      }
      if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds > 86400) return unavailable();
      const saved = await rpc('lamthem_record_departure_estimate', { ...params, p_seconds: seconds });
      return json(200, { owner: actor.id, available: true, status: saved === true ? 'estimated' : 'unavailable' });
    } catch {
      return json(503, { error: 'ESTIMATE_UNAVAILABLE' });
    } finally {
      if (sqlCalls) log({ component: 'lamthem-estimate-departure', sql_calls: sqlCalls, route_calls: routeCalls,
        route_ms: Math.round(routeMs * 100) / 100, total_ms: Math.round((performance.now() - started) * 100) / 100 });
    }
  };
}
