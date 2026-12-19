import { claimOfferAlert, pushState, retireBindings } from './push-state.js';

const prefix = 'lamthem-push-';
const scope = new URL(self.registration.scope);
const identifier = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const bodies = new Map(Object.entries({
  received: 'Bạn có lời mời làm việc mới',
  accepted: 'Công việc của bạn đã được xác nhận',
  worker_accepted: 'Người làm đã nhận công việc',
  worker_refused: 'Có người từ chối lời mời',
  unavailable: 'Lời mời làm việc đã đóng',
  filled: 'Đã tuyển đủ người',
  mission_24h: 'Bạn có công việc sắp tới',
  presence_2h: 'Vui lòng xác nhận có mặt',
  presence_1h: 'Vui lòng xác nhận có mặt trước giờ làm',
  presence_30m: 'Người làm chưa xác nhận sẽ có mặt',
  worker_cancelled: 'Người làm đã hủy công việc',
  worker_departed: 'Người làm đã bắt đầu đi',
  worker_arrived: 'Người làm đã đến nơi',
  worker_reported: 'Người làm đã báo hoàn thành công việc',
  message: 'Bạn có tin nhắn mới',
  payment_declared: 'Người thuê đã xác nhận thanh toán',
  payment_received: 'Người làm đã xác nhận nhận tiền',
  payment_reported: 'Có cập nhật về thanh toán',
  payment_reported_by_requester: 'Có cập nhật về thanh toán',
  work_disputed: 'Có cập nhật về công việc cần xem',
  interruption_reported: 'Có cập nhật về công việc cần xem',
  interruption_disputed: 'Có cập nhật về công việc cần xem',
  review_open: 'Bạn có thể đánh giá công việc',
  review_published: 'Bạn có đánh giá mới',
}));

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function closeNotifications(binding) {
  for (const notification of await self.registration.getNotifications()) {
    if (notification.tag.startsWith(prefix) && (!binding || notification.data?.binding === binding)) notification.close();
  }
}

function appWindow(address) {
  const url = new URL(address);
  return url.origin === scope.origin && (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html');
}

self.addEventListener('message', event => {
  if (event.source?.url && appWindow(event.source.url) && event.data?.type === 'lamthem-close-notifications'
    && identifier.test(event.data.binding)) event.waitUntil(closeNotifications(event.data.binding));
});

self.addEventListener('pushsubscriptionchange', event => {
  // The foreground can safely create a new binding under the current account.
  event.waitUntil(pushState(state => retireBindings(state)).then(() => closeNotifications()));
});

async function notifyForeground(owner, id, at) {
  const windows = await self.clients.matchAll({ type: 'window' });
  const client = windows.find(window => window.focused && window.visibilityState === 'visible' && appWindow(window.url))
    ?? windows.find(window => window.visibilityState === 'visible' && appWindow(window.url));
  if (!client) return false;

  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    const finish = accepted => {
      clearTimeout(timer);
      port1.close();
      resolve(accepted);
    };
    const timer = setTimeout(() => finish(false), 150);
    port1.onmessage = event => finish(event.data === true);
    client.postMessage({ type: 'lamthem-push-offer', owner, id, at }, [port2]);
  });
}

async function display(payload) {
  if (payload?.v !== 1 || !identifier.test(payload.ref) || !identifier.test(payload.binding)
    || !bodies.has(payload.kind) || !Number.isFinite(payload.expires) || payload.expires <= Date.now()) return;
  let permitted = false;
  let owner;
  let foregroundAlert = false;
  let muted = false;
  await pushState(state => {
    if (state.active?.binding !== payload.binding || state.seen[payload.ref]) return;
    const now = Date.now();
    state.seen = Object.fromEntries(Object.entries(state.seen).filter(([, expires]) => expires > now).slice(-199));
    state.seen[payload.ref] = payload.expires;
    owner = state.active.owner;
    foregroundAlert = (state.offerAlerts?.[owner + ':' + payload.invitation] ?? 0) > now;
    muted = payload.kind === 'received' && state.offerSound?.[owner] === false;
    permitted = true;
  });
  if (!permitted) return;
  const freshOffer = payload.kind === 'received' && identifier.test(payload.invitation) &&
    Number.isFinite(Date.parse(payload.at));
  const foreground = freshOffer && (foregroundAlert ||
    await notifyForeground(owner, payload.invitation, payload.at).catch(() => false));
  const silent = muted || foreground ||
    (freshOffer && !await claimOfferAlert(owner, payload.invitation).catch(() => false));
  if (freshOffer && (await pushState()).active?.binding !== payload.binding) return;
  await self.registration.showNotification('Làm Thêm', {
    body: bodies.get(payload.kind), icon: new URL('icons/jade-192.png', scope).href,
    tag: prefix + payload.ref, data: { ref: payload.ref, binding: payload.binding },
    ...(silent ? { silent: true } : freshOffer ? { vibrate: [180, 100, 180] } : {}),
  });
  if ((await pushState()).active?.binding !== payload.binding) await closeNotifications(payload.binding);
}

self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  event.waitUntil(display(payload));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const { ref, binding } = event.notification.data ?? {};
  if (!identifier.test(ref) || !identifier.test(binding)) return;
  event.waitUntil((async () => {
    if ((await pushState()).active?.binding !== binding) return;
    const hash = '#/jobs/push/' + ref;
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = clients.find(client => appWindow(client.url));
    if (existing) {
      await existing.focus();
      existing.postMessage({ type: 'lamthem-push-open', hash });
    } else await self.clients.openWindow(new URL(hash, scope).href);
  })());
});
