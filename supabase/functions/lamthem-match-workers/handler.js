import { decideWorkers, searchModes, searchRadii } from './matching.js';
import { readProfilePhotos, validParticipantPhotoBatch, validPhotoBatch } from './photos.js';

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

function validInput(input) {
  if (!input || !uuid.test(input.owner ?? '')) return false;
  if (input.participants !== undefined) {
    return input.photo_ids === undefined && validParticipantPhotoBatch(input.participants);
  }
  if (!uuid.test(input.job ?? '') || !searchRadii.includes(input.radius) || !searchModes.includes(input.mode)
    || typeof input.expand !== 'boolean' || (input.expand && input.mode !== 'favorites')) return false;
  return input.photo_ids === undefined ? Number.isSafeInteger(input.page) && input.page >= 1 : validPhotoBatch(input.photo_ids);
}

function lookup(input, actor) {
  if (input.participants) {
    return { rpc: 'lamthem_participant_photo_sources', args: { p_actor: actor, p_refs: input.participants } };
  }
  const args = { p_actor: actor, p_job_id: input.job, p_radius: input.radius, p_mode: input.mode,
    p_expand_favorites: input.expand };
  return input.photo_ids ? { rpc: 'lamthem_match_photo_sources', args: { ...args, p_candidates: input.photo_ids } }
    : { rpc: 'lamthem_match_snapshot', args };
}

export function createMatchingHandler({ env, fetcher = fetch, log = (_metrics) => {} }) {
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
    if (!validInput(input)) return json(400, { error: 'INVALID_INPUT' });
    const photoIds = input.participants ?? input.photo_ids;

    const base = env('SUPABASE_URL')?.replace(/\/$/, '');
    const anon = env('SUPABASE_ANON_KEY');
    const server = env('SUPABASE_SERVICE_ROLE_KEY');
    if (!base || !anon || !server) return json(503, { error: 'MATCH_UNAVAILABLE' });
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(photoIds ? 8000 : 18000)]);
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
      const { rpc, args } = lookup(input, actor.id);
      const serverHeaders = { apikey: server, Authorization: 'Bearer ' + server };
      const reply = await fetcher(base + '/rest/v1/rpc/' + rpc, {
        method: 'POST', signal, headers: { ...serverHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      const payload = await reply.json();
      if (!reply.ok) return payload?.code === '42501'
        ? json(404, { error: 'MATCH_NOT_FOUND' })
        : json(503, { error: 'MATCH_UNAVAILABLE' });
      if (photoIds) {
        const form = await readProfilePhotos({ base, fetcher, serverHeaders, signal, owner: actor.id, ids: photoIds, paths: payload });
        const mediaHeaders = new Headers(headers);
        mediaHeaders.delete('Content-Type');
        mediaHeaders.set('X-Content-Type-Options', 'nosniff');
        return new Response(form, { headers: mediaHeaders });
      }
      const rpcMs = performance.now() - sqlStarted;
      const status = payload?.status;
      if (['unconfirmed', 'incomplete', 'activity_unavailable', 'instant_day_required', 'started',
        'job_location_required', 'zone_unavailable'].includes(status)) {
        return json(200, { owner: actor.id, result: { status } });
      }
      if (status !== 'ok' || !Array.isArray(payload.candidates)) return json(503, { error: 'MATCH_UNAVAILABLE' });

      const { result, metrics } = decideWorkers(payload, { page: input.page, expanded: input.expand });
      log({ component: 'lamthem-match-workers', ...metrics, sql_queries: 1, rpc_ms: Math.round(rpcMs * 100) / 100,
        total_ms: Math.round((performance.now() - started) * 100) / 100 });
      return json(200, { owner: actor.id, result });
    } catch {
      return json(503, { error: 'MATCH_UNAVAILABLE' });
    }
  };
}
