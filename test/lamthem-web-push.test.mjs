import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import { allowedPushEndpoint, createPushSender } from '../supabase/functions/lamthem-web-push/sender.js';
import { createLamThemPush } from '../lamthem/src/services/web-push.js';
import { notificationRoute } from '../lamthem/src/domain/notification-links.js';

const sampleKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
const sampleAuth = Buffer.alloc(16, 2).toString('base64url');
const endpoint = 'https://fcm.googleapis.com/fcm/send/isolated-fixture';
const now = 1_800_000_000_000;

test('only known public push destinations are accepted', () => {
  assert.equal(allowedPushEndpoint(endpoint), true);
  assert.equal(allowedPushEndpoint('https://web.push.apple.com/isolated-fixture'), true);
  assert.equal(allowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/isolated-fixture'), true);
  for (const invalid of ['http://localhost/fixture','https://127.0.0.1/fixture','https://[::1]/fixture',
    'https://other.example/fixture','https://fcm.googleapis.com:444/fcm/send/fixture-token',
    'https://fcm.googleapis.com/fcm/send/fixture-token?mode=test', endpoint+'\n']) {
    assert.equal(allowedPushEndpoint(invalid), false);
  }
});

test('sender uses one bounded batch, opaque context and retries only while useful', async () => {
  const attempted = [];
  let latest;
  const webpush = { generateRequestDetails(subscription, payload, options) {
    attempted.push({ subscription, payload: JSON.parse(payload), options });
    return { body: 'encrypted-fixture', headers: {} };
  } };
  const statuses = [201, 410, 429, 503, 400, null, 429];
  const fetchImpl = async (url, options) => {
    assert.equal(url, endpoint);
    assert.equal(options.redirect, 'error');
    assert.equal(options.method, 'POST');
    assert.ok(options.signal);
    const status = statuses.shift();
    if (status === null) throw new Error('transient simulated transport error');
    return new Response(null, { status, headers: status === 429 ? {'Retry-After':latest ?? '45'} : {} });
  };
  const sender = createPushSender({ webpush, vapidDetails: {}, fetchImpl, clock: () => now });
  const item = { id:randomUUID(), lease:randomUUID(), binding:randomUUID(), valid_until:new Date(now+60_000).toISOString(),
    kind:'payment_declared', endpoint, p256dh:sampleKey, auth:sampleAuth, attempt:1, privateText:'TEST_SECRET' };
  const result = await sender.run(Array.from({length:6}, () => item));
  assert.deepEqual(result.map(r => r.outcome), ['accepted','invalid','retry','retry','failed','retry']);
  assert.equal(result[2].delay,45);
  assert.deepEqual(Object.keys(attempted[0].payload),['v','ref','binding','kind','expires']);
  assert.equal(attempted[0].options.TTL,60);
  assert.equal(attempted[0].options.topic,item.id.replaceAll('-',''));
  latest = '1200';
  assert.equal((await sender.run([item]))[0].outcome,'failed');
  assert.equal((await sender.run([{ ...item, valid_until:new Date(now-1).toISOString() }]))[0].outcome,'stale');
  assert.equal((await sender.run([{ ...item, endpoint:'https://private.example/fixture' }]))[0].outcome,'invalid');
});

function frontend({ permission = 'granted', response = 'granted', apple = false, installed = true, compatible = true } = {}) {
  const state = { installation:null,active:null,pending:null,retired:[],seen:{} };
  const remote = new Map();
  const calls = [];
  const pilot = { enabled:true };
  let permissions = 0;
  let currentSubscription = null;
  const manager = {
    getSubscription:async()=>currentSubscription,
    async subscribe({applicationServerKey,userVisibleOnly}) {
      assert.equal(userVisibleOnly,true);
      if (apple) env.Notification.permission = 'granted';
      currentSubscription = { endpoint, options:{applicationServerKey:applicationServerKey.buffer},
        toJSON:()=>({endpoint,keys:{p256dh:sampleKey,auth:sampleAuth}}),
        async unsubscribe() { currentSubscription=null; return true; } };
      return currentSubscription;
    },
  };
  const env = {
    location: {href:'http://localhost/Home-ai/lamthem/'}, navigator: {
      onLine:true, userAgent:apple?'iPhone':'Chrome Android',
      serviceWorker:{ register:async (src, options) => {
        assert.equal(src.pathname,'/Home-ai/lamthem/push-sw.js');
        assert.equal(options.scope,'/Home-ai/lamthem/');
        return {scope:'http://localhost/Home-ai/lamthem/', active:{}, pushManager:manager, getNotifications:async()=>[]};
      }},
    },
    matchMedia:()=>({matches:installed}), isSecureContext:true, indexedDB:{}, crypto:{ randomUUID },
    Notification: compatible ? {
      permission, async requestPermission() { ++permissions; this.permission=response; return response; },
    } : undefined,
    PushManager: compatible ? class {} : undefined,
  };
  const client = { async rpc(name,args) {
    calls.push([name,args]);
    if (name === 'lamthem_push_devices') return {data:{key:pilot.enabled ? sampleKey : null,devices:[...remote.values()]}};
    if (name === 'lamthem_push_enroll') {
      remote.set(args.p_binding,{binding:args.p_binding,label:args.p_label,enrolled_at:new Date().toISOString()});
      return {data:args.p_binding};
    }
    if (name === 'lamthem_push_revoke') { remote.delete(args.p_binding); return {data:null}; }
    throw new Error(name);
  } };
  return { state, env, remote, calls, pilot, permissionCalls:()=>permissions, app:createLamThemPush({client,env,changed:()=>{},
    stateStore:async change=>{change?.(state);return structuredClone(state);}}) };
}

test('a pilot pause preserves the local subscription and resumes it with the same binding', async () => {
  const fixture = frontend();
  await fixture.app.account('worker');
  await fixture.app.inspect();
  await fixture.app.enable();
  const binding = fixture.state.active.binding;
  fixture.pilot.enabled = false;
  await fixture.app.inspect();
  assert.equal(fixture.app.state().status, 'paused');
  assert.equal(fixture.state.active.binding, binding);
  assert.ok(fixture.remote.has(binding));
  assert.equal(fixture.calls.filter(([name]) => name === 'lamthem_push_revoke').length, 0);
  fixture.pilot.enabled = true;
  await fixture.app.inspect();
  assert.equal(fixture.app.state().status, 'on');
  assert.equal(fixture.state.active.binding, binding);
});

test('opt-in, refusal, iOS installation and unsupported systems preserve the internal experience', async () => {
  for (const [options, expected] of [[{apple:true,installed:false,compatible:false},'install'],[{compatible:false},'unsupported']]) {
    const fixture = frontend(options);
    await fixture.app.account('worker');
    await fixture.app.inspect();
    assert.equal(fixture.app.state().status,expected);
    assert.equal(fixture.permissionCalls(),0);
  }
  const fixture = frontend({permission:'default',response:'denied'});
  await fixture.app.account('worker');
  await fixture.app.inspect();
  assert.equal(fixture.permissionCalls(),0);
  await fixture.app.enable();
  assert.equal(fixture.permissionCalls(),1);
  assert.equal(fixture.app.state().status,'denied');
  assert.equal(fixture.remote.size,0);
  await fixture.app.account('worker');
  await fixture.app.inspect();
  assert.equal(fixture.permissionCalls(),1);
});

test('iPhone rechecks the context and requires a usable Push API before opt-in', async () => {
  const f = frontend({ apple:true, installed:false, permission:'default' });
  const notification = f.env.Notification;
  f.env.Notification = undefined;
  await f.app.account('worker');
  await f.app.inspect();
  assert.equal(f.app.state().status, 'install');
  f.env.navigator.standalone = true;
  await f.app.inspect();
  assert.equal(f.app.state().status, 'unsupported');
  f.env.Notification = notification;
  await f.app.inspect();
  assert.equal(f.app.state().status, 'off');
  assert.equal(f.app.state().diagnostics.navigatorStandalone, true);
  assert.equal(f.app.state().diagnostics.mediaStandalone, false);
  assert.equal(f.app.state().diagnostics.permission, 'default');
  assert.equal(f.permissionCalls(), 0);
  await f.app.enable();
  assert.equal(f.app.state().status, 'on');
  assert.equal(f.permissionCalls(), 0);
  await f.app.remove(f.app.state().binding);
  assert.equal(f.app.state().status, 'off');
  f.pilot.enabled = false;
  await f.app.inspect();
  assert.equal(f.app.state().diagnostics, null);
});

test('double activation, offline logout and account switching do not share a binding', async () => {
  const f = frontend({permission:'default'});
  await f.app.account('worker');
  await f.app.inspect();
  await Promise.all([f.app.enable(),f.app.enable()]);
  assert.equal(f.app.state().status,'on');
  const old = f.state.active.binding;
  assert.equal(f.calls.filter(([route])=>route==='lamthem_push_enroll').length,1);
  f.env.navigator.onLine=false;
  await f.app.disable('worker');
  assert.equal(f.state.active,null);
  assert.equal(f.state.retired[0].binding,old);
  assert.equal(f.remote.has(old),true);
  f.env.navigator.onLine=true;
  await f.app.revokeRetired();
  assert.equal(f.state.retired.length,0);
  assert.equal(f.remote.has(old),false);
  await f.app.account('requester');
  await f.app.inspect();
  assert.equal(f.app.state().status,'off');
  await f.app.enable();
  assert.notEqual(f.state.active.binding,old);
  assert.equal(f.state.active.owner,'requester');
});

test('worker deduplicates, discards expired or old-account pushes and opens a scoped reference', async () => {
  const script = await readFile(new URL('../lamthem/push-sw.js',import.meta.url), 'utf8');
  const handlers = {};
  const notifications = [];
  const navigation = [];
  const binding = randomUUID();
  const ref = randomUUID();
  const state = { active:{binding}, seen:{}, retired:[] };
  const self = {
    addEventListener: (name,fn) => { handlers[name]=fn; },
    registration: {
      scope:'https://example.invalid/Home-ai/lamthem/',
      async showNotification(title,options) { notifications.push({title,...options,close(){this.closed=true;}}); },
      async getNotifications(){return notifications;},
    },
    clients:{
      async matchAll() {return [{url:'https://example.invalid/Home-ai/provider/'}];},
      async openWindow(value){navigation.push(value);},
    },
  };
  vm.runInNewContext(script.replace(/^import [^\n]+\n/,''),{self,URL,Date,
    pushState:async change=>{change?.(state);return state;}});
  const invoke = async (name,event) => {
    let task;
    handlers[name]({...event,waitUntil:p=>{task=p;}});
    return task;
  };
  const payload = {v:1,ref,binding,kind:'message',expires:Date.now()+30_000,body:'secret message',address:'private',phone:'private'};
  await invoke('push',{data:{json:()=>payload}});
  await invoke('push',{data:{json:()=>payload}});
  await invoke('push',{data:{json:()=>({...payload,ref:randomUUID(),expires:1})}});
  await invoke('push',{data:{json:()=>({...payload,ref:randomUUID(),binding:randomUUID()})}});
  assert.equal(notifications.length,1);
  assert.equal(notifications[0].body,'Bạn có tin nhắn mới');
  assert.deepEqual(Object.keys(notifications[0].data),['ref','binding']);
  await invoke('notificationclick',{notification:notifications[0]});
  assert.equal(navigation[0],'https://example.invalid/Home-ai/lamthem/#/jobs/push/'+ref);
  assert.equal(notificationRoute(new URL(navigation[0]).hash).id,ref);
  state.active=null;
  await invoke('notificationclick',{notification:notifications[0]});
  assert.equal(navigation.length,1);
});

test('a background invitation uses system vibration once and honours the local mute', async () => {
  const script = await readFile(new URL('../lamthem/push-sw.js',import.meta.url),'utf8');
  const handlers = {};
  const notifications = [];
  const owner = randomUUID();
  const binding = randomUUID();
  const invitation = randomUUID();
  const state = { active:{ binding,owner },seen:{},offerSound:{} };
  const claims = new Set();
  const self = {
    addEventListener: (name,fn) => { handlers[name]=fn; },
    registration: {
      scope:'https://example.invalid/Home-ai/lamthem/',
      async showNotification(_title,options) { notifications.push(options); },
    },
    clients: { async matchAll() { return []; } },
  };
  vm.runInNewContext(script.replace(/^import [^\n]+\n/,''),{self,URL,Date,
    pushState:async change=>{change?.(state);return state;},
    async claimOfferAlert(_owner,id) {
      if (claims.has(id)) return false;
      claims.add(id);
      return true;
    },
  });
  const emit = (id, kind = 'received') => new Promise((resolve,reject) => {
    handlers.push({
      data:{json:()=>({v:1,ref:randomUUID(),binding,kind,invitation:id,
        at:new Date().toISOString(),expires:Date.now()+30_000})},
      waitUntil:task=>task.then(resolve,reject),
    });
  });
  await emit(invitation);
  assert.equal(notifications[0].vibrate.length,3);
  assert.equal(notifications[0].silent,undefined);
  await emit(invitation);
  assert.equal(notifications[1].silent,true);
  assert.equal(notifications[1].vibrate,undefined);
  state.offerSound[owner] = false;
  await emit(randomUUID());
  assert.equal(notifications[2].silent,true);
  await emit(randomUUID(),'message');
  assert.equal(notifications[3].silent,undefined);
  await emit(randomUUID(),'worker_refused');
  assert.equal(notifications[4].body,'Có người từ chối lời mời');
  assert.equal(notifications[4].silent,undefined);
  assert.equal(notifications[4].vibrate,undefined);
  assert.deepEqual(Object.keys(notifications[4].data),['ref','binding']);
});

test('a foreground window can silence the push only by confirming its own sound', async () => {
  const script = await readFile(new URL('../lamthem/push-sw.js',import.meta.url),'utf8');
  const owner = randomUUID();
  const binding = randomUUID();
  const state = { active: { owner,binding },seen:{} };
  const played = new Set();
  const offered = [];
  const shown = [];
  let acknowledge = false;
  let handlePush;
  const self = {
    addEventListener(type,handler) { if (type==='push') handlePush = handler; },
    registration: {
      scope:'https://example.invalid/Home-ai/lamthem/',
      async showNotification(_title, options) { shown.push(options); },
    },
    clients: { async matchAll() {
      return [{
        url:'https://example.invalid/Home-ai/lamthem/', focused:true, visibilityState:'visible',
        postMessage(message,[port]) {
          offered.push(message);
          if (acknowledge) played.add(message.id);
          port.postMessage(acknowledge);
          port.close();
        },
      }];
    } },
  };
  vm.runInNewContext(script.replace(/^import [^\n]+\n/,''),{
    self,URL,Date,MessageChannel,setTimeout,clearTimeout,
    pushState: async change => { change?.(state); return state; },
    async claimOfferAlert(_owner,id) {
      if (played.has(id)) return false;
      played.add(id);
      return true;
    },
  });
  const fire = id => new Promise((resolve,reject) => handlePush({
    data:{json:()=>({ v:1,ref:randomUUID(),binding,kind:'received',invitation:id,
      at:new Date().toISOString(),expires:Date.now()+60_000 })},
    waitUntil:task=>task.then(resolve,reject),
  }));

  const system = randomUUID();
  await fire(system);
  assert.equal(shown[0].silent,undefined);
  assert.equal(shown[0].vibrate.length,3);
  assert.equal(offered[0].id,system);

  acknowledge = true;
  await fire(randomUUID());
  assert.equal(shown[1].silent,true);
  assert.equal(shown[1].vibrate,undefined);

  acknowledge = false;
  await fire(system);
  assert.equal(shown[2].silent,true);
  assert.equal(offered[2].id,system);
});
