import { invitationDetail, invitationList, invitationMessages, invitationNotifications } from './invitations.js';
import { currentPosition } from '../services/live-availability.js';
import { resolutionForm, resolutionReason } from './mission-resolution.js';

const empty = () => ({ items: [], next: null, ready: false, loading: false, error: false });
const detailTitle = 'Lời mời làm việc';
const unavailable = 'Không thể tải lời mời này. Hãy kiểm tra kết nối và thử lại.';
const missionFields = { depart: 'departed_at', arrive: 'arrived_at', start: 'started_at', report: 'reported_at', cancel: 'cancelled_at' };
const missionMessages = {
  depart: 'Đã báo đang trên đường.', arrive: 'Đã báo đến nơi.', start: 'Đã báo bắt đầu làm việc.',
  report: 'Đã báo hoàn thành công việc.', cancel: 'Đã báo không thể tham gia.',
};

export function createInvitationInbox({ sheet, body, showSheet, repository, owner, update, announce, accepted,
  reconfirmed, missionChanged, unreadChats, inspected, presentIncomingOffer }) {
  let lists;
  let pending;
  let detail;
  let expiry;
  let notifications;
  reset();

  function reset() {
    lists = { invitations: empty(), accepted: empty() };
    pending = null;
    detail = null;
    notifications = null;
    clearTimeout(expiry);
  }

  function close() {
    detail = null;
    notifications = null;
    clearTimeout(expiry);
  }

  async function load(tab, more = false) {
    if (!owner() || !Object.hasOwn(lists, tab)) return;
    const actor = owner();
    const state = lists[tab];
    if (state.loading) return;
    state.loading = true;
    state.error = false;
    update();
    try {
      const result = await repository().inbox(actor, tab === 'accepted', more ? state.next : null);
      if (lists[tab] !== state || owner() !== actor) return;
      state.items = more ? [...state.items, ...result.invitations] : result.invitations;
      state.next = result.next;
      state.ready = true;
      pending = result.pending;
    } catch {
      state.error = true;
    } finally {
      state.loading = false;
      if (lists[tab] === state && owner() === actor) update();
    }
  }

  const isCurrent = state => detail === state && owner() === state.owner && sheet.open;
  function paint(state, result, options = {}) {
    if (!isCurrent(state)) return;
    clearTimeout(expiry);
    state.value = result.invitation;
    state.uncertain = Boolean(options.uncertain);
    showSheet(state.value.activity || detailTitle,
      invitationDetail(state.value, { confirmCancel: state.confirmCancel, ...options,
        estimating: state.estimating, estimateConsent: state.estimateConsent }));
    if (state.value.state === 'open' && !state.uncertain && !state.busy) {
      const delay = Date.parse(state.value.expires_at) - Date.parse(result.server_now);
      const deadline = performance.now() + delay;
      const count = body.querySelector('[data-invitation-countdown]');
      const tick = () => {
        if (!isCurrent(state) || !body.contains(count)) return;
        const remaining = deadline - performance.now();
        if (remaining <= 0) {
          void open(state.id);
          return;
        }
        const seconds = Math.ceil(remaining / 1000);
        count.textContent = 'Còn ' + Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
        expiry = setTimeout(tick, Math.min(1000, remaining));
      };
      if (delay > 0) tick();
    }
  }

  async function open(id, { result, accept, fromPush = false } = {}) {
    if (!id || !owner()) return;
    if (!fromPush) inspected?.(id);
    notifications = null;
    clearTimeout(expiry);
    const state = { id, owner: owner(), busy: false, uncertain: false };
    detail = state;
    showSheet(detailTitle, '<p role="status">Đang tải lời mời…</p>');
    try {
      const loaded = result ?? await repository().detail(state.owner, id);
      if (!isCurrent(state)) return;
      if (fromPush && loaded.invitation?.id === id && presentIncomingOffer?.(state.owner, loaded)) {
        sheet.close();
        return;
      }
      if (fromPush) inspected?.(id);
      paint(state, loaded);
      if (typeof accept === 'boolean') await respond(id, accept);
    } catch {
      if (!isCurrent(state)) return;
      showSheet(detailTitle, '<p role="alert">' + unavailable + '</p>');
    }
  }

  async function respond(id, accept) {
    const state = detail;
    if (!state || !isCurrent(state) || state.id !== id || state.busy || state.uncertain || state.value?.state !== 'open') return;
    clearTimeout(expiry);
    state.busy = true;
    showSheet(detailTitle, invitationDetail(state.value, { busy: true }));
    let status;
    try {
      ({ status } = await repository().respond(state.owner, id, accept));
    } catch {
      // A lost HTTP response may come after commit. The next read is authoritative.
    }
    if (owner() !== state.owner) return;
    try {
      const result = await repository().detail(state.owner, id);
      const actual = result.invitation.state;
      const message = invitationMessages[status ?? actual]
        ?? 'Đã kiểm tra trạng thái. Bạn có thể thử lại nếu lời mời còn mở.';
      state.busy = false;
      if (actual === 'accepted') {
        accepted();
        if (isCurrent(state)) announce(invitationMessages.accepted);
      }
      paint(state, result, { message });
      if (isCurrent(state)) {
        void load('invitations');
        if (lists.accepted.ready) void load('accepted');
      }
    } catch {
      state.busy = false;
      if (isCurrent(state)) {
        state.uncertain = true;
        showSheet(detailTitle, invitationDetail(state.value, {
          message: 'Kết nối bị gián đoạn. Hãy kiểm tra trạng thái trước khi gửi lại phản hồi.', uncertain: true,
        }));
      }
    }
  }

  async function showNotifications() {
    if (!owner()) return;
    detail = null;
    clearTimeout(expiry);
    const token = { owner: owner() };
    notifications = token;
    showSheet('Thông báo', '<p role="status" data-invitation-notifications>Đang tải thông báo…</p>');
    const current = () => notifications === token && owner() === token.owner && sheet.open
      && body.querySelector('[data-invitation-notifications]');
    try {
      const [result, chats] = await Promise.all([
        repository().notifications(token.owner), unreadChats ? unreadChats(token.owner).catch(() => []) : [],
      ]);
      const notifications = [...chats, ...result.notifications]
        .sort((left, right) => Date.parse(right.at) - Date.parse(left.at)).slice(0, 50);
      if (current()) showSheet('Thông báo', '<div data-notification-center>'
        + invitationNotifications(notifications) + '</div>');
    } catch {
      if (current()) showSheet('Thông báo', '<p role="alert">Chưa tải được thông báo.</p>'
        + '<button type="button" class="button outline" data-action="notifications">Thử lại</button>');
    }
  }

  async function reconfirm(id) {
    const state = detail;
    if (!state || !isCurrent(state) || state.id !== id || state.busy || state.uncertain
      || state.value?.presence?.state !== 'waiting') return;
    state.busy = true;
    showSheet('Công việc đã nhận', invitationDetail(state.value, { busy: true }));
    try {
      // Even a failed response may have committed. Re-read the assignment before allowing a retry.
      await repository().reconfirm(state.owner, id).catch(() => {});
      if (!isCurrent(state)) return;
      const result = await repository().detail(state.owner, id);
      const confirmed = result.invitation.presence?.state === 'reconfirmed';
      paint(state, result, { message: confirmed ? '' : 'Chưa xác nhận được. Hãy kiểm tra thời gian và thử lại.' });
      if (confirmed && isCurrent(state)) {
        announce('Đã xác nhận có mặt.');
        reconfirmed();
      }
    } catch {
      if (isCurrent(state)) {
        state.uncertain = true;
        showSheet('Công việc đã nhận', invitationDetail(state.value, {
          uncertain: true, message: 'Chưa tải được trạng thái. Hãy kiểm tra lại khi có kết nối.',
        }));
      }
    } finally {
      state.busy = false;
    }
  }

  function confirmCancellation(id, confirmCancel) {
    const state = detail;
    if (!state || !isCurrent(state) || state.id !== id || state.busy || state.uncertain
      || !state.value?.mission?.actions?.includes('cancel')) return;
    state.confirmCancel = confirmCancel;
    paint(state, { invitation: state.value }, { confirmCancel });
  }

  const canOfferEstimate = state => isCurrent(state) && !state.busy && !state.uncertain
    && !state.resolution && !state.confirmCancel && state.value?.mission?.state === 'departed';

  async function shareDeparturePosition(id, share) {
    const state = detail;
    if (!state || state.id !== id || !state.estimateConsent || !canOfferEstimate(state)) return;
    state.estimateConsent = false;
    state.estimating = true;
    paint(state, { invitation: state.value });

    let position = null;
    try {
      if (share) position = await currentPosition(navigator.geolocation).catch(() => null);
      if (!canOfferEstimate(state)) return;
      const gateway = repository();
      // A lost response can follow a committed write. Recover by reading the saved estimate.
      await gateway.estimateDeparture(state.owner, id, position).catch(() => {});
      if (!canOfferEstimate(state)) return;
      const result = await gateway.detail(state.owner, id);
      if (canOfferEstimate(state)) state.value = result.invitation;
    } catch {
      // The trip is underway even when position or an updated estimate is unavailable.
    } finally {
      state.estimating = false;
      if (canOfferEstimate(state)) paint(state, { invitation: state.value });
    }
  }

  async function transition(id, action) {
    const state = detail;
    if (!state || !isCurrent(state) || state.id !== id || state.busy || state.uncertain
      || !state.value?.mission?.actions?.includes(action) || (action === 'cancel' && !state.confirmCancel)) return;
    state.busy = true;
    state.confirmCancel = false;
    state.estimateConsent = false;
    paint(state, { invitation: state.value }, { busy: true });
    const gateway = repository();
    let receipt;
    try {
      receipt = await gateway.missionAction(state.owner, id, action);
    } catch {
      // The write may have committed. Wait for the canonical state before allowing a retry.
    }
    try {
      if (owner() !== state.owner) return;
      const result = await gateway.detail(state.owner, id);
      if (owner() !== state.owner) return;
      const saved = Boolean(result.invitation.mission?.[missionFields[action]]);
      state.busy = false;
      state.estimateConsent = saved && action === 'depart' && receipt?.status === 'recorded' && receipt.estimate;
      paint(state, result, { message: saved ? '' : 'Chưa lưu được thay đổi. Hãy kiểm tra thời gian và thử lại.' });
      if (saved) {
        missionChanged();
        if (action === 'cancel' && lists.accepted.ready) void load('accepted');
        if (isCurrent(state)) announce(missionMessages[action]);
      }
    } catch {
      state.busy = false;
      paint(state, { invitation: state.value }, { uncertain: true,
        message: 'Kết nối bị gián đoạn. Hãy kiểm tra trạng thái trước khi thử lại.' });
    } finally {
      state.busy = false;
    }
  }

  function openResolution(id, action) {
    const state = detail;
    if (!state || !isCurrent(state) || state.id !== id || state.busy || state.uncertain
      || !state.value?.mission?.resolution_actions?.includes(action)) return;
    state.resolution = action;
    const form = resolutionForm(action, 'worker');
    showSheet(form.title, form.body);
  }

  function backFromResolution() {
    if (detail?.resolution && !detail.busy) void open(detail.id);
  }

  async function resolve(form) {
    const state = detail;
    if (!state?.resolution || !isCurrent(state) || state.busy || !body.contains(form)) return;
    const reason = resolutionReason(form);
    if (reason === undefined) return;
    state.busy = true;
    for (const control of form.elements) control.disabled = true;
    const gateway = repository();
    let receipt;
    try { receipt = await gateway.missionResolution(state.owner, state.id, state.resolution, reason); } catch {
      // The request may have committed. Read back before allowing another action.
    }
    try {
      if (!isCurrent(state)) return;
      const result = await gateway.detail(state.owner, state.id);
      if (!isCurrent(state)) return;
      state.resolution = null;
      paint(state, result, { message: receipt?.status === 'not_available' ? 'Trạng thái đã thay đổi. Hãy kiểm tra lại công việc.' : '' });
      missionChanged();
    } catch {
      state.resolution = null;
      paint(state, { invitation: state.value }, { uncertain: true, message: 'Chưa tải được trạng thái. Hãy kiểm tra lại trước khi thử lại.' });
    } finally {
      state.busy = false;
    }
  }

  body.addEventListener('submit', event => {
    if (event.target.dataset.missionResolution !== 'worker') return;
    event.preventDefault();
    void resolve(event.target);
  });

  function refreshVisibleNotifications() {
    if (notifications?.owner === owner() && sheet.open
        && body.querySelector('[data-notification-center], [data-invitation-notifications]')) {
      void showNotifications();
    }
  }

  return { reset, close, load, open, respond, reconfirm, confirmCancellation, transition, shareDeparturePosition, openResolution, backFromResolution,
    showNotifications, refreshVisibleNotifications, pending: () => pending ?? 0, homePending: () => pending, chatState: () => lists.accepted,
    render: tab => invitationList(lists[tab], tab === 'accepted') };
}
