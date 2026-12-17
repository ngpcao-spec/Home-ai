import webpush from 'npm:web-push@3.6.7';
import { createPushSender } from './sender.js';
import { generateVapidPair, validateVapidPair } from './vapid.js';

const url = Deno.env.get('SUPABASE_URL');
const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const subject = 'https://ngpcao-spec.github.io/Home-ai/lamthem/';
type Vapid = { subject: string; publicKey: string; privateKey: string };
let cached: { key: string; sender: ReturnType<typeof createPushSender> } | undefined;

async function senderFor(publicKey: string, privateKey: string) {
  if (cached?.key === publicKey) return cached.sender;
  await validateVapidPair(publicKey, privateKey);
  const vapidDetails: Vapid = { subject, publicKey, privateKey };
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const sender = createPushSender({ webpush, vapidDetails });
  cached = { key: publicKey, sender };
  return sender;
}

async function probeTransport(vapidDetails: Vapid) {
  const browser = await generateVapidPair();
  const endpoint = 'https://web.push.apple.com/lamthem-isolated-probe';
  const probe = createPushSender({ webpush, vapidDetails,
    // This probe checks the deployed runtime's crypto without contacting a push service.
    fetchImpl: async (target, options) => {
      const headers = new Headers(options?.headers);
      if (target !== endpoint || headers.get('content-encoding') !== 'aes128gcm'
        || !headers.get('authorization')?.startsWith('vapid t=') || !options?.body) {
        throw new Error('PUSH_PROBE_REQUEST');
      }
      return new Response(null, { status: 204 });
    },
  });
  const [result] = await probe.run([{
    id: crypto.randomUUID(), lease: crypto.randomUUID(), binding: crypto.randomUUID(), kind: 'message', attempt: 1,
    endpoint, p256dh: browser.publicKey, auth: 'AQIDBAUGBwgJCgsMDQ4PEA',
    valid_until: new Date(Date.now() + 60_000).toISOString(),
  }]);
  if (result?.code !== 'http_204') throw new Error('PUSH_PROBE_CRYPTO');
}

async function rpc(name: string, body: unknown) {
  const response = await fetch(url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: role!, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    const code = typeof failure?.code === 'string' && /^[A-Z0-9]{5,8}$/.test(failure.code) ? failure.code : 'UNKNOWN';
    throw new Error('PUSH_DB_' + response.status + '_' + code);
  }
  return response.json();
}

Deno.serve(async request => {
  const respond = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return respond(405, { error: 'METHOD_NOT_ALLOWED' });
  const ticket = request.headers.get('x-lamthem-push-ticket') ?? '';
  const signature = request.headers.get('x-lamthem-push-signature') ?? '';
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(ticket) || !/^[a-f0-9]{64}$/.test(signature)) {
    return respond(401, { error: 'UNAUTHORIZED' });
  }
  if (!url || !role || Deno.env.get('ECE_KEYLOG') === '1') return respond(503, { error: 'PUSH_CONFIGURATION' });
  let stage = 'ticket';
  try {
    const runtime = await rpc('lamthem_push_runtime', { p_ticket: ticket, p_signature: signature });
    if (!runtime) return respond(401, { error: 'UNAUTHORIZED' });
    if (runtime.purpose === 'bootstrap') {
      if (runtime.privateKey || runtime.publicKey) {
        stage = 'verify';
        await senderFor(runtime.publicKey, runtime.privateKey);
        return respond(200, { configured: true, reused: true });
      }
      stage = 'generate';
      const pair = await generateVapidPair();
      stage = 'verify';
      await senderFor(pair.publicKey, pair.privateKey);
      stage = 'store';
      const stored = await rpc('lamthem_push_store_vapid', { p_public: pair.publicKey, p_private: pair.privateKey });
      return respond(stored ? 200 : 409, { configured: stored });
    }
    if (!runtime.publicKey || !runtime.privateKey) return respond(503, { error: 'PUSH_CONFIGURATION' });
    stage = 'verify';
    const sender = await senderFor(runtime.publicKey, runtime.privateKey);
    if (runtime.purpose === 'probe') {
      stage = 'transport_probe';
      await probeTransport({ subject, publicKey: runtime.publicKey, privateKey: runtime.privateKey });
      return respond(200, { configured: true, transportVerified: true, processed: 0 });
    }
    if (runtime.purpose !== 'dispatch') return respond(401, { error: 'UNAUTHORIZED' });
    stage = 'claim';
    const batch = await rpc('lamthem_push_claim', { p_public_key: runtime.publicKey, p_limit: 50 });
    if (!Array.isArray(batch) || batch.length > 50) throw new Error('PUSH_BATCH');
    stage = 'send';
    const results = await sender.run(batch);
    stage = 'finish';
    const finished = results.length ? await rpc('lamthem_push_finish', { p_results: results }) : 0;
    return respond(200, { processed: finished });
  } catch (error) {
    // Never include exception contents or request data in gateway logs.
    const code = error instanceof Error && /^PUSH_DB_[0-9]{3}_[A-Z0-9]{5,8}$/.test(error.message)
      ? error.message : 'PUSH_TEMPORARY_FAILURE';
    return respond(503, { error: code, stage });
  }
});
