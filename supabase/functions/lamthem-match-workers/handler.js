import { decideWorkers, searchModes, searchRadii } from './matching.js';

const publicOrigin = 'https://ngpcao-spec.github.io';
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const contentLimit = 2048;

async function readInput(request) {
  if (!request.body || Number(request.headers.get('content-length')) > contentLimit) throw new Error('INVALID_BODY');
  const reader = request.body.getReader();
  const buffer = new Uint8Array(contentLimit);
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (bytes + value.byteLength > contentLimit) {
      await reader.cancel();
      throw new Error('INVALID_BODY');
    }
    buffer.set(value, bytes);
    bytes += value.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(buffer.subarray(0, bytes)));
}

export function createMatchingHandler({ env, fetcher = fetch, routing, now = Date.now, log = (_metrics) => {} }) {
  const origins = new Set([publicOrigin, ...(env('LAMTHEM_MATCH_ORIGINS') ?? '').split(',').map(item => item.trim()).filter(Boolean)]);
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
    if (!input || !uuid.test(input.owner ?? '') || !uuid.test(input.job ?? '') || !searchRadii.includes(input.radius)
      || !searchModes.includes(input.mode) || typeof input.expand !== 'boolean' || (input.expand && input.mode !== 'favorites')
      || !Number.isSafeInteger(input.page) || input.page < 1) return json(400, { error: 'INVALID_INPUT' });

    const base = env('SUPABASE_URL')?.replace(/\/$/, '');
    const anon = env('SUPABASE_ANON_KEY');
    const server = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !anon || !server) return json(503, { error: 'MATCH_UNAVAILABLE' });
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(18000)]);
    const started = performance.now();
    try {
      const auth = await fetcher(base + '/auth/v1/user', { headers: { apikey: anon, Authorization: authorization }, signal });
      if ([401, 403].includes(auth.status)) return json(401, { error: 'AUTH_REQUIRED' });
      if (!auth.ok) return json(503, { error: 'MATCH_UNAVAILABLE' });
      const actor = await auth.json();
      if (!uuid.test(actor?.id ?? '') || actor.is_anonymous || actor.app_metadata?.provider === 'anonymous') {
        return json(401, { error: 'AUTH_REQUIRED' });
      }
      if (actor.id !== input.owner) return json(403, { error: 'AUTH_REQUIRED' });

      const sqlStarted = performance.now();
      const reply = await fetcher(base + '/rest/v1/rpc/lamthem_match_snapshot', {
        method: 'POST', signal,
        headers: { apikey: server, Authorization: 'Bearer ' + server, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_actor: actor.id, p_job_id: input.job, p_radius: input.radius, p_mode: input.mode,
          p_expand_favorites: input.expand, p_favorites_ready: env('LAMTHEM_MATCH_FAVORITES_READY') === 'true' }),
      });
      const payload = await reply.json();
      if (!reply.ok) return payload?.code === '42501'
        ? json(404, { error: 'MATCH_NOT_FOUND' })
        : json(503, { error: 'MATCH_UNAVAILABLE' });
      const rpcMs = performance.now() - sqlStarted;
      const status = payload?.status;
      if (['unconfirmed', 'incomplete', 'activity_unavailable', 'mixed_timing', 'started',
        'favorites_unavailable', 'job_location_required', 'zone_unavailable'].includes(status)) {
        return json(200, { owner: actor.id, result: { status } });
      }
      if (status !== 'ok' || !Array.isArray(payload.candidates)) return json(503, { error: 'MATCH_UNAVAILABLE' });

      const { result, metrics } = await decideWorkers(payload, routing, { page: input.page, expanded: input.expand, now, signal });
      log({ component: 'lamthem-match-workers', ...metrics, sql_queries: 1, rpc_ms: Math.round(rpcMs * 100) / 100,
        total_ms: Math.round((performance.now() - started) * 100) / 100 });
      return json(200, { owner: actor.id, result });
    } catch {
      return json(503, { error: 'MATCH_UNAVAILABLE' });
    }
  };
}
