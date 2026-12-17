import { createECDH, timingSafeEqual } from 'node:crypto';
import webpush from 'npm:web-push@3.6.7';
import { createPushSender } from './sender.js';

const secret = Deno.env.get('LAMTHEM_PUSH_DISPATCH_KEY') ?? '';
const url = Deno.env.get('SUPABASE_URL');
const role = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const vapidDetails = {
  subject: Deno.env.get('LAMTHEM_PUSH_VAPID_SUBJECT') ?? '',
  publicKey: Deno.env.get('LAMTHEM_PUSH_VAPID_PUBLIC_KEY') ?? '',
  privateKey: Deno.env.get('LAMTHEM_PUSH_VAPID_PRIVATE_KEY') ?? '',
};
const encoder = new TextEncoder();
function authorized(request: Request) {
  const supplied = encoder.encode(request.headers.get('x-lamthem-push-key') ?? '');
  const expected = encoder.encode(secret);
  return expected.length >= 43 && supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function configured() {
  try {
    // http_ece has an opt-in crypto debug logger. Never send if it is enabled.
    if (Deno.env.get('ECE_KEYLOG') === '1') return false;
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(vapidDetails.privateKey, 'base64url');
    if (ecdh.getPublicKey('base64url') !== vapidDetails.publicKey) return false;
    webpush.setVapidDetails(vapidDetails.subject, vapidDetails.publicKey, vapidDetails.privateKey);
    return !!url && !!role;
  } catch {
    return false;
  }
}

async function rpc(name: string, body: unknown) {
  const response = await fetch(url + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: role!, Authorization: 'Bearer ' + role, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('PUSH_DB');
  }
  return response.json();
}

const ready = configured();
const sender = createPushSender({ webpush, vapidDetails });
Deno.serve(async request => {
  const respond = (status: number, body: object) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return respond(405, { error: 'METHOD_NOT_ALLOWED' });
  if (!authorized(request)) return respond(401, { error: 'UNAUTHORIZED' });
  if (!ready) return respond(503, { error: 'PUSH_CONFIGURATION' });
  try {
    const batch = await rpc('lamthem_push_claim', { p_public_key: vapidDetails.publicKey, p_limit: 50 });
    if (!Array.isArray(batch) || batch.length > 50) throw new Error('PUSH_BATCH');
    const results = await sender.run(batch);
    const finished = results.length ? await rpc('lamthem_push_finish', { p_results: results }) : 0;
    return respond(200, { processed: finished });
  } catch {
    return respond(503, { error: 'PUSH_TEMPORARY_FAILURE' });
  }
});
