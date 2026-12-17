import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'npm:web-push@3.6.7';
import { createPushSender } from './sender.js';
import { generateVapidPair, validateVapidPair } from './vapid.js';

Deno.test('Deno encrypts and signs a real Web Push request while HTTP remains isolated', async () => {
  assert.notEqual(Deno.env.get('ECE_KEYLOG'), '1');
  const pair = await generateVapidPair();
  const alternate = await generateVapidPair();
  await validateVapidPair(pair.publicKey, pair.privateKey);
  await assert.rejects(() => validateVapidPair(pair.publicKey, alternate.privateKey));
  const vapidDetails = { ...pair, subject: 'https://ngpcao-spec.github.io/Home-ai/lamthem/' };
  const endpoint = 'https://web.push.apple.com/isolated-recipe';
  const browserKey = createECDH('prime256v1').generateKeys().toString('base64url');
  const auth = randomBytes(16).toString('base64url');
  const observed: Headers[] = [];
  const sender = createPushSender({ webpush, vapidDetails,
    fetchImpl: async (url, request) => {
      assert.equal(url, endpoint);
      assert.ok(request);
      assert.equal(request.redirect, 'error');
      const headers = new Headers(request.headers);
      assert.equal(headers.get('content-encoding'), 'aes128gcm');
      assert.match(headers.get('authorization') ?? '', /^vapid t=[^.]+\.[^.]+\.[^,]+, k=B/);
      assert.ok((request.body as Uint8Array).byteLength > 100);
      observed.push(headers);
      return new Response(null, { status: 201 });
    },
  });
  const fields = { binding: crypto.randomUUID(), lease: crypto.randomUUID(), valid_until: new Date(Date.now() + 60000).toISOString(),
    kind: 'message', endpoint, p256dh: browserKey, auth, attempt: 1 };
  const results = await sender.run([ { ...fields, id: crypto.randomUUID() }, { ...fields, id: crypto.randomUUID() } ]);
  assert.deepEqual(results.map(item => item.outcome), ['accepted','accepted']);
  assert.equal(observed[0].get('authorization'), observed[1].get('authorization'));
  assert.notEqual(observed[0].get('topic'), observed[1].get('topic'));
});
