import { invitationDetail, invitationList, invitationMessages, invitationNotifications } from './invitations.js';

const empty = () => ({ items: [], next: null, ready: false, loading: false, error: false });
const detailTitle = 'Lời mời làm việc';
const unavailable = 'Không thể tải lời mời này. Hãy kiểm tra kết nối và thử lại.';

export function createInvitationInbox({ sheet, body, showSheet, repository, owner, update, announce, accepted, reconfirmed }) {
  let lists;
  let pending;
  let detail;
  let expiry;
  let notifications;
  reset();

  function reset() {
    lists = { invitations: empty(), accepted: empty() };
    pending = 0;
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
    showSheet(state.value.state === 'accepted' ? 'Công việc đã nhận' : detailTitle, invitationDetail(state.value, options));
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

  async function open(id) {
    if (!id || !owner()) return;
    notifications = null;
    clearTimeout(expiry);
    const state = { id, owner: owner(), busy: false, uncertain: false };
    detail = state;
    showSheet(detailTitle, '<p role="status">Đang tải lời mời…</p>');
    try {
      paint(state, await repository().detail(state.owner, id));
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
      const result = await repository().notifications(token.owner);
      if (current()) showSheet('Thông báo', '<div data-notification-center>'
        + invitationNotifications(result.notifications) + '</div>');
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

  function refreshVisibleNotifications() {
    if (notifications?.owner === owner() && sheet.open && body.querySelector('[data-notification-center]')) {
      void showNotifications();
    }
  }

  return { reset, close, load, open, respond, reconfirm, showNotifications, refreshVisibleNotifications, pending: () => pending,
    render: tab => invitationList(lists[tab], tab === 'accepted') };
}
