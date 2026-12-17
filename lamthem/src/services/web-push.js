import { pushState, retireBindings } from '../../push-state.js';
import { oauthReturnUrl } from './account-auth.js';
import { appleMobileDevice, standaloneContext } from './pwa-context.js';

function deviceLabel(env) {
  return appleMobileDevice(env.navigator) ?? (/Android/.test(env.navigator.userAgent ?? '') ? 'Android' : 'Trình duyệt');
}

function bytes(key) {
  return Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), character => character.charCodeAt(0));
}

function sameKey(subscription, key) {
  const current = subscription?.options?.applicationServerKey;
  return current && new Uint8Array(current).join(',') === bytes(key).join(',');
}

export function createLamThemPush({ client, changed, env = globalThis, stateStore = pushState }) {
  const worker = env.navigator.serviceWorker;
  const label = deviceLabel(env);
  const ios = label === 'iPhone' || label === 'iPad';
  const scope = new URL(oauthReturnUrl(env.location.href));
  const canRegister = !!(scope.pathname.endsWith('/lamthem/') && worker &&
    env.isSecureContext && env.indexedDB && env.crypto?.randomUUID);
  let owner;
  let key;
  let registration;
  let subscription;
  let diagnostics = null;
  let generation = 0;
  let current = { status: 'loading', devices: [] };
  const set = (status, devices = current.devices, binding = current.binding) => {
    current = { status, devices, binding, diagnostics };
    changed(current);
  };

  async function rpc(name, data) {
    const { data: value, error } = await client.rpc('lamthem_push_' + name, data);
    if (error) throw error;
    return value;
  }

  const registrationPromise = canRegister ? worker.register(new URL('push-sw.js', scope), {
    type: 'module', scope: scope.pathname, updateViaCache: 'none',
  }).catch(() => null) : Promise.resolve(null);

  async function revokeRetired() {
    if (!canRegister || env.navigator.onLine === false) return;
    const state = await stateStore();
    for (const entry of state.retired) {
      try {
        await rpc('revoke', { p_binding: entry.binding, p_revoker: entry.revoker });
        await stateStore(value => {
          value.retired = value.retired.filter(item => item.binding !== entry.binding);
        });
      } catch {
        break;
      }
    }
  }

  async function clearDevice(entries) {
    if (!entries.length) return;
    const target = await registrationPromise;
    if (!target?.pushManager) return;
    for (const entry of entries) target.active?.postMessage({ type: 'lamthem-close-notifications', binding: entry.binding });
    for (const notification of await target.getNotifications?.() ?? []) {
      if (entries.some(e => notification.data?.binding === e.binding)) notification.close();
    }
    const state = await stateStore();
    // A newer activation from another tab has priority over the older cleanup.
    if (!state.active && !state.pending) {
      const old = await target.pushManager.getSubscription();
      if (old && !(await stateStore()).pending && !(await stateStore()).active) await old.unsubscribe();
    }
  }

  async function disable(account, match = entry => entry.owner === account) {
    if (!canRegister) return;
    generation++;
    let retired;
    await stateStore(state => {
      retireBindings(state, match);
      retired = [...state.retired];
    });
    subscription = null;
    set('off', current.devices.filter(device => !retired.some(item => item.binding === device.binding)), null);
    void clearDevice(retired).catch(() => {});
    void revokeRetired().catch(() => {});
  }

  async function inspect() {
    if (!owner) return;
    const marker = ++generation;
    set('loading', [], null);
    const target = await registrationPromise;
    if (marker !== generation) return;
    const context = standaloneContext(env);
    const permission = env.Notification?.permission;
    const notification = typeof env.Notification?.requestPermission === 'function'
      && ['default', 'denied', 'granted'].includes(permission);
    const pushManager = typeof env.PushManager === 'function';
    const scoped = target?.scope === scope.href;
    const manager = scoped ? target.pushManager : null;
    const capable = canRegister && notification && pushManager && typeof manager?.getSubscription === 'function'
      && typeof manager?.subscribe === 'function';
    const unavailable = !capable ? (ios && !context.standalone ? 'install' : 'unsupported')
      : !target.active ? 'starting' : null;
    try {
      const remote = await rpc('devices', {});
      if (marker !== generation) return;
      key = remote?.key;
      // The server discloses a pilot key only to eligible accounts.
      diagnostics = key ? { ...context, notification, pushManager, permission: notification ? permission : null,
        serviceWorker: Boolean(worker), workerActive: Boolean(scoped && target.active), secure: env.isSecureContext === true,
        release: new URL(import.meta.url).searchParams.get('v') } : null;
      if (unavailable) { registration = null; set(unavailable); return; }
      registration = target;
      const local = await stateStore();
      if (marker !== generation) return;
      const active = local.active?.owner === owner ? local.active : null;
      subscription = await registration.pushManager.getSubscription();
      if (marker !== generation) return;
      if (key && subscription && !sameKey(subscription, key)) {
        await subscription.unsubscribe();
        subscription = null;
        if (marker !== generation) return;
      }
      const devices = remote?.devices ?? [];
      const bound = active && subscription?.endpoint === active.endpoint
        && devices.some(d => d.binding === active.binding) && env.Notification.permission === 'granted';
      // An operator pause hides the key. Keep a known subscription for resumption.
      if (bound && !key) { set('paused', devices, active.binding); return; }
      const currentOn = bound && key && sameKey(subscription, key);
      if (active && !currentOn) await disable(owner);
      set(!key ? 'unavailable' : env.Notification.permission === 'denied' ? 'denied'
        : currentOn ? 'on' : 'off', devices.filter(d => !active || currentOn || d.binding !== active.binding),
        currentOn ? active.binding : null);
    } catch {
      if (marker === generation) set(unavailable ?? 'error');
    }
  }

  async function account(next) {
    owner = next;
    generation++;
    diagnostics = null;
    if (canRegister) {
      const local = await stateStore();
      if ((local.active && local.active.owner !== next) || (local.pending && local.pending.owner !== next)) {
        await disable(null, entry => entry.owner !== next);
      }
      void revokeRetired().catch(() => {});
    }
    if (next && owner === next) void inspect();
  }

  async function enable() {
    if (!owner || !key || !registration || !['off','error'].includes(current.status)) return;
    if (env.Notification.permission === 'denied') { set('denied'); return; }
    const accountOwner = owner;
    const publicKey = key;
    const marker = ++generation;
    const pending = { owner: accountOwner, binding: env.crypto.randomUUID(), revoker: env.crypto.randomUUID() };
    set('working');
    try {
      // Safari expects PushManager.subscribe in the original click handler.
      const options = { userVisibleOnly: true, applicationServerKey: bytes(publicKey) };
      let direct = null;
      if (ios) direct = subscription ?? await registration.pushManager.subscribe(options);
      const permission = ios || env.Notification.permission === 'granted' ? 'granted' : await env.Notification.requestPermission();
      if (marker !== generation) return;
      if (permission !== 'granted') { set(permission === 'denied' ? 'denied' : 'off'); return; }
      const data = await stateStore(state => {
        // Other tabs share one physical subscription and enrollment.
        if (state.active || state.pending) return;
        state.installation ??= env.crypto.randomUUID();
        state.pending = pending;
      });
      if (data.pending?.binding !== pending.binding || marker !== generation) {
        if (data.pending?.binding === pending.binding) await disable(accountOwner, entry => entry.binding === pending.binding);
        return;
      }
      await revokeRetired();
      let next = direct ?? await registration.pushManager.getSubscription();
      if (next && !sameKey(next, publicKey)) {
        await next.unsubscribe();
        next = null;
      }
      next ??= await registration.pushManager.subscribe(options);
      if (marker !== generation) throw new Error('PUSH_ACCOUNT_CHANGED');
      const serialized = next.toJSON();
      if (!serialized.keys) throw new Error('PUSH_KEYS');
      await rpc('enroll', {
        p_binding: pending.binding, p_installation: data.installation, p_revoker: pending.revoker, p_public_key: publicKey,
        p_endpoint: serialized.endpoint, p_p256dh: serialized.keys.p256dh, p_auth: serialized.keys.auth,
        p_expires: serialized.expirationTime ? new Date(serialized.expirationTime).toISOString() : null, p_label: label,
      });
      const final = await stateStore(state => {
        if (state.pending?.binding !== pending.binding || marker !== generation) return;
        state.active = { ...pending, endpoint: serialized.endpoint };
        state.pending = null;
      });
      if (final.active?.binding !== pending.binding) throw new Error('PUSH_ACCOUNT_CHANGED');
      await inspect();
    } catch (error) {
      await disable(accountOwner, entry => entry.binding === pending.binding).catch(() => {});
      if (owner === accountOwner) set(env.Notification.permission === 'denied' || error?.name === 'NotAllowedError' ? 'denied' : 'error');
    } finally {
      if (marker === generation && current.status === 'working') void inspect();
    }
  }

  async function remove(binding) {
    if (current.binding === binding) await disable(owner);
    else await rpc('devices', { p_remove: binding });
    await inspect();
  }

  return { account, enable, disable, remove, inspect, revokeRetired, state: () => current,
    resolve(ref) { return rpc('open', { p_ref: ref }); } };
}
