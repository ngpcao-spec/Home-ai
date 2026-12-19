import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createOfferSound } from '../lamthem/src/services/offer-sound.js';
import { createPushSender } from '../supabase/functions/lamthem-web-push/sender.js';
import { createInvitationRepository } from '../lamthem/src/services/invitation-repository.js';

test('the invitation tone requires audio activation and stops by 20 seconds', async () => {
  let clock = 0;
  let played = 0;
  let disconnected = 0;
  let latestEnd = 0;
  let id = 0;
  const timers = new Map();
  function advance(to) {
    while (timers.size) {
      const [key, item] = [...timers].sort((a,b)=>a[1].when-b[1].when)[0];
      if (item.when > to) break;
      timers.delete(key);
      clock = item.when;
      item.run();
    }
    clock = to;
  }
  class AudioFixture {
    state = 'suspended';
    destination = {};
    resume() { this.state = 'running'; }
    get currentTime() { return clock / 1000; }
    createGain() {
      return { connect() {}, disconnect() { disconnected++; },
        gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} } };
    }
    createOscillator() {
      return { frequency: {}, connect() {}, start() { played++; }, stop(at) { latestEnd = at; } };
    }
  }
  const audio = createOfferSound({ contextType: AudioFixture, now: () => clock,
    schedule: (run, delay) => { timers.set(++id,{ run, when: clock+delay }); return id; },
    cancel: handle => timers.delete(handle) });
  assert.equal(audio.play(true),false);
  assert.equal(played,0);
  assert.equal(await audio.unlock(),true);
  assert.equal(audio.play(true),true);
  advance(20_000);
  assert.equal(played,40);
  assert.ok(latestEnd <= 20);
  assert.equal(timers.size,0);
  assert.equal(disconnected,1);
  audio.play(true);
  audio.stop();
  advance(24_000);
  assert.equal(played,44);
  assert.equal(disconnected,2);
  audio.play();
  advance(26_000);
  assert.equal(played,48);
  assert.equal(timers.size,0);
});

test('only the incoming invitation includes the opaque Realtime bridge and records HTTP timing', async () => {
  const now = Date.parse('2026-01-01T10:00:00Z');
  let simulated = now;
  let payload;
  const sender = createPushSender({ webpush: {
    generateRequestDetails(_binding, message, options) {
      payload = JSON.parse(message);
      assert.equal(options.urgency,'high');
      simulated += 7;
      return {body:'ciphertext',headers:{}};
    },
  }, vapidDetails: {}, clock: () => simulated, fetchImpl: async () => {
    simulated += 60;
    return new Response(null,{status:201});
  } });
  const invitation = randomUUID();
  const ref = randomUUID();
  const binding = randomUUID();
  const [reply] = await sender.run([{id:ref,lease:randomUUID(),binding,kind:'received',
    invitation,occurred_at:new Date(now).toISOString(),valid_until:new Date(now+60_000).toISOString(),
    endpoint:'https://web.push.apple.com/test-push-fixture',attempt:1,address:'Private fixture'}]);
  assert.deepEqual(payload,{v:1,ref,binding,kind:'received',expires:now+60_000,invitation,at:new Date(now).toISOString()});
  assert.equal(reply.code,'http_201');
  assert.equal(Date.parse(reply.sent_at)-now,7);
  assert.equal(Date.parse(reply.replied_at)-Date.parse(reply.sent_at),60);
});

test('one private invitation channel is used and late events are dropped after logout', async () => {
  const worker = randomUUID();
  const listeners = new Map();
  let connections = 0;
  let removed = 0;
  let subscriptionStatus;
  const channel = {
    on(type, {event}, callback) { assert.equal(type,'broadcast'); listeners.set(event,callback); return this; },
    subscribe(callback) { connections++; subscriptionStatus = callback; },
  };
  const repository = createInvitationRepository({realtime:{ async setAuth() {} },
    channel(topic, options) { assert.equal(topic,'lamthem-offer-user:'+worker); assert.ok(options.config.private); return channel; },
    async removeChannel(value) { assert.equal(value,channel); removed++; },
  });
  const seen = [];
  const stop = repository.subscribe(worker, (...event) => seen.push(event), () => seen.push(['connected']));
  await Promise.resolve();
  assert.equal(connections,1);
  subscriptionStatus('TIMED_OUT');
  subscriptionStatus('SUBSCRIBED');
  listeners.get('offer')({payload:{id:'fixture'}});
  listeners.get('closed')({payload:{id:'fixture'}});
  listeners.get('worker_refused')({payload:{id:'fixture',job:'fixture-job'}});
  listeners.get('worker_accepted')({payload:{id:'accepted',job:'fixture-job'}});
  subscriptionStatus('SUBSCRIBED');
  stop();
  subscriptionStatus('SUBSCRIBED');
  listeners.get('offer')({payload:{id:'late fixture'}});
  const stopBeforeConnect = repository.subscribe(worker, () => assert.fail('Dispatched after stop'));
  stopBeforeConnect();
  await Promise.resolve();
  assert.equal(connections,1);
  assert.equal(removed,1);
  assert.deepEqual(seen,[['connected'],['offer',{id:'fixture'}],['closed',{id:'fixture'}],
    ['worker_refused',{id:'fixture',job:'fixture-job'}],['worker_accepted',{id:'accepted',job:'fixture-job'}],['connected']]);
});
