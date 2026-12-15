import { instructions, requestSchema, validatedSuggestion, vietnamContext } from './contract.js';

const publicOrigin = 'https://ngpcao-spec.github.io';
const audioTypes = new Map([
  ['audio/webm', 'webm'], ['video/webm', 'webm'], ['audio/mp4', 'mp4'],
  ['video/mp4', 'mp4'], ['audio/ogg', 'ogg'], ['audio/wav', 'wav'],
]);
const maxAudio = 2 * 1024 * 1024;
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

async function boundedBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit || !request.body) throw new Error('INVALID_BODY');
  const reader = request.body.getReader();
  const parts = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error('INVALID_BODY');
    }
    parts.push(value);
  }
  return new Response(new Blob(parts), { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } });
}

function upstreamText(payload) {
  if (payload?.status !== 'completed' || !Array.isArray(payload.output)) return '';
  return payload.output.flatMap(item => item.type === 'message' && Array.isArray(item.content) ? item.content : [])
    .filter(part => part.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text).join('');
}

export function createRequestAssistHandler({ env, fetcher = fetch, now = () => new Date(), log = (_metrics) => {} }) {
  const allowed = new Set([publicOrigin, ...(env('LAMTHEM_ASSIST_ORIGINS') ?? '').split(',').map(value => value.trim()).filter(Boolean)]);
  return async request => {
    const origin = request.headers.get('Origin');
    if (!allowed.has(origin)) return new Response(null, { status: 403 });
    const headers = {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    };
    const json = (status, data) => new Response(JSON.stringify(data), { status, headers });
    const fail = (status, error) => json(status, { error });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return fail(405, 'INVALID_METHOD');

    const bearer = request.headers.get('authorization');
    if (!/^Bearer [\w.-]+$/.test(bearer ?? '')) return fail(401, 'AUTH_REQUIRED');

    const contentType = request.headers.get('content-type') ?? '';
    const voice = /^multipart\/form-data(?:;|$)/i.test(contentType);
    if (!voice && !/^application\/json(?:;|$)/i.test(contentType)) return fail(415, 'INVALID_INPUT');
    const apiKey = env('LAMTHEM_OPENAI_API_KEY');
    const model = env(voice ? 'LAMTHEM_OPENAI_TRANSCRIPTION_MODEL' : 'LAMTHEM_OPENAI_MODEL');
    const limit = Number(env('LAMTHEM_AI_DAILY_LIMIT') ?? 10);
    const base = env('SUPABASE_URL');
    const publishableKey = env('SUPABASE_ANON_KEY');
    if (!base || !publishableKey || !apiKey || !model || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      return fail(503, 'ASSIST_UNAVAILABLE');
    }

    try {
      const authHeaders = { apikey: publishableKey, Authorization: bearer };
      const requestOptions = { headers: authHeaders, signal: AbortSignal.timeout(8000) };
      const authResponse = await fetcher(base + '/auth/v1/user', requestOptions);
      if (!authResponse.ok) return fail(401, 'AUTH_REQUIRED');
      const user = await authResponse.json();
      if (!uuid.test(user?.id) || user.is_anonymous === true || user.app_metadata?.provider === 'anonymous') return fail(401, 'AUTH_REQUIRED');

      let source;
      let audio;
      try {
        const body = await boundedBody(request, voice ? maxAudio + 16_384 : 4096);
        if (voice) {
          const form = await body.formData();
          audio = form.get('file');
          if (form.get('owner') !== user.id) return fail(403, 'AUTH_REQUIRED');
          if (!(audio instanceof Blob) || !audio.size || audio.size > maxAudio
            || !audioTypes.has(audio.type.split(';')[0])) return fail(400, 'INVALID_AUDIO');
        } else {
          const data = await body.json();
          if (data?.owner !== user.id) return fail(403, 'AUTH_REQUIRED');
          source = data?.text;
          if (typeof source !== 'string' || !source.trim() || source.length > 450) return fail(400, 'INVALID_INPUT');
        }
      } catch {
        return fail(400, 'INVALID_INPUT');
      }

      const rpc = (name, params) => fetcher(base + '/rest/v1/rpc/' + name, {
        method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(8000), body: JSON.stringify(params),
      });
      const catalogueResponse = !voice && await rpc('lamthem_recruitment_catalogue', { p_owner: user.id });
      const context = !voice && catalogueResponse.ok && await catalogueResponse.json();
      if (!voice && (context?.owner !== user.id || !Array.isArray(context.catalogue) || !Array.isArray(context.locations))) {
        return fail(503, 'ASSIST_UNAVAILABLE');
      }
      const quota = await rpc('lamthem_use_request_assist', { p_owner: user.id, p_daily_limit: limit });
      if (!quota.ok) return fail(503, 'ASSIST_UNAVAILABLE');
      if (await quota.json() !== true) return fail(429, 'ASSIST_LIMIT');

      const openAiHeaders = { Authorization: 'Bearer ' + apiKey };
      async function openAi(endpoint, init) {
        const started = performance.now();
        const event = { component: 'lamthem-parse-request', operation: voice ? 'transcribe' : 'parse' };
        try {
          const response = await fetcher('https://api.openai.com/v1/' + endpoint, init);
          event.status = response.status;
          if (!response.ok) return null;
          const payload = await response.json();
          for (const field of ['input_tokens', 'output_tokens', 'total_tokens', 'seconds']) {
            if (Number.isFinite(payload?.usage?.[field])) event[field] = payload.usage[field];
          }
          return payload;
        } finally {
          log({ ...event, duration_ms: Math.round(performance.now() - started) });
        }
      }

      if (voice) {
        const data = new FormData();
        data.set('file', audio, 'audio.' + audioTypes.get(audio.type.split(';')[0]));
        data.set('model', model);
        data.set('language', 'vi');
        const result = await openAi('audio/transcriptions', {
          method: 'POST', headers: openAiHeaders, body: data, signal: AbortSignal.timeout(20000),
        });
        if (!result) return fail(503, 'ASSIST_UNAVAILABLE');
        if (typeof result.text !== 'string' || !result.text.trim()) return fail(422, 'AUDIO_EMPTY');
        return json(200, { owner: user.id, text: result.text.trim() });
      }

      const local = vietnamContext(now());
      const result = await openAi('responses', {
        method: 'POST', headers: { ...openAiHeaders, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(18000),
        body: JSON.stringify({
          model, store: false, instructions, max_output_tokens: 1800,
          input: JSON.stringify({
            description: source, locale: 'vi-VN', local_time: local,
            catalogue: context.catalogue.map(({ code, label, category }) => ({ code, label, category })),
            allowed_aliases: context.locations.map(item => item.alias),
          }),
          text: { format: { type: 'json_schema', name: 'lamthem_recruitment', strict: true, schema: requestSchema } },
        }),
      });
      if (!result) return fail(503, 'ASSIST_UNAVAILABLE');
      const suggestion = validatedSuggestion(JSON.parse(upstreamText(result)), source, context.catalogue, context.locations, local.day);
      return json(200, { owner: user.id, suggestion });
    } catch {
      // Never log the free text, audio, addresses, credentials or upstream response.
      return fail(503, 'ASSIST_UNAVAILABLE');
    }
  };
}
