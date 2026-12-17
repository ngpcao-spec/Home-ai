import { compressChatPhoto } from '../services/chat-photo.js';
import { chatBroadcast, chatClosure, chatRow, chatThread } from './chat-view.js';

const closed = 'Cuộc trò chuyện đã đóng hoặc không còn quyền gửi.';
const unavailable = 'Chưa mở được cuộc trò chuyện. Vui lòng thử lại.';
const errorText = {
  PHOTO_TOO_LARGE: 'Ảnh quá lớn. Hãy chọn ảnh nhỏ hơn.',
  PHOTO_INVALID: 'Không đọc được ảnh. Hãy chọn ảnh JPEG, PNG hoặc WebP.',
  SESSION_REQUIRED: 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.',
  LAMTHEM_CHAT_CLOSED: closed,
};
const compareId = (a, b) => a.length - b.length || a.localeCompare(b, 'en');
const afterId = (a, b) => a && compareId(a, b) > 0;
const recipeText = value => value.trim();
const isValidText = value => value.length > 0 && [...value].length <= 1000;
const maximumDelay = 2147483647;

export function createChat({ sheet, body, show, repository, openMission, updateUnread, announce }) {
  let ownerSession;
  let active;
  let online = navigator.onLine;

  function isCurrent(view) {
    return active === view && ownerSession === view.session && sheet.open && body.contains(view.root);
  }

  function leave() {
    const previous = active;
    active = null;
    if (!previous) return;
    previous.observer?.disconnect();
    previous.abort?.abort();
    clearTimeout(previous.timer);
    previous.urls?.forEach(url => URL.revokeObjectURL(url));
  }

  function setAccount(owner) {
    if (ownerSession?.owner === owner) return;
    leave();
    ownerSession?.unsubscribe?.();
    const session = owner ? { owner, unread: new Set(), connected: false } : null;
    ownerSession = session;
    updateUnread(0, []);
    if (!session) return;
    session.unsubscribe = repository().subscribe(owner, payload => onMessage(session, payload), status => {
      if (ownerSession !== session) return;
      session.connected = status === 'SUBSCRIBED';
      paintConnection();
      if (session.connected) resume();
    });
    void refreshUnread(session);
  }

  async function refreshUnread(session = ownerSession) {
    if (!session || ownerSession !== session) return;
    if (session.refreshing) {
      session.dirty = true;
      return;
    }
    session.refreshing = true;
    session.dirty = false;
    try {
      const result = await repository().unread(session.owner);
      if (ownerSession !== session || session.dirty) return;
      session.unread = new Set(result.threads.map(item => item.conversation));
      session.threads = result.threads;
      updateUnread(session.unread.size, session.threads);
    } catch {
      // An unavailable badge does not affect access to the conversation.
    } finally {
      session.refreshing = false;
      if (session.dirty && ownerSession === session) void refreshUnread(session);
    }
  }

  function onMessage(session, payload) {
    if (ownerSession !== session || typeof payload?.invitation !== 'string') return;
    if (active?.id === payload.invitation && isCurrent(active)) {
      if (typeof payload.id !== 'string' || !afterId(payload.id, active.cursor)) return;
      void sync(active);
      if (document.visibilityState !== 'visible' || !atBottom(active)) void refreshUnread(session);
    } else if (payload.incoming) {
      session.unread.add(payload.invitation);
      if (session.refreshing) session.dirty = true;
      updateUnread(session.unread.size);
      void refreshUnread(session);
    }
  }

  function paintConnection() {
    const target = active?.root?.querySelector('[data-chat-connection]');
    if (target) target.textContent = !online ? 'Mất kết nối'
      : ownerSession?.connected ? 'Đã kết nối' : 'Đang kết nối lại…';
  }

  function notice(view, text = '') {
    if (!isCurrent(view)) return;
    const target = view.root.querySelector('[data-chat-error]');
    if (target) {
      target.textContent = text;
      target.hidden = !text;
    }
  }

  function updateComposer(view) {
    const form = view.root.querySelector('[data-chat-form]');
    const closedForWrite = view.thread.reason !== 'open';
    form.hidden = closedForWrite;
    form.querySelector('[data-chat-command="pick"]').disabled = view.pendingPhoto || view.busy;
    const send = form.querySelector('button[type="submit"]');
    send.disabled = view.pendingPhoto || view.busy;
    send.setAttribute('aria-label', view.preview ? 'Gửi ảnh' : 'Gửi tin nhắn');
    const status = view.root.querySelector('[data-chat-transfer]');
    status.hidden = !(view.pendingPhoto || view.busy);
    status.textContent = view.pendingPhoto ? 'Đang chuẩn bị ảnh…' : view.preview ? 'Đang gửi ảnh…' : 'Đang gửi tin nhắn…';
  }

  function updateThread(view, value) {
    view.thread = value;
    clearTimeout(view.timer);
    view.root.querySelector('[data-chat-closure]').textContent = chatClosure(value);
    updateComposer(view);
    if (value.reason !== 'open' || !value.closes_at) return;
    const remaining = Date.parse(value.closes_at) - Date.parse(value.server_now);
    if (!Number.isFinite(remaining)) return;
    view.timer = setTimeout(() => {
      if (!isCurrent(view)) return;
      if (remaining > maximumDelay) void sync(view);
      else updateThread(view, { ...view.thread, reason: 'expired' });
    }, Math.max(1, Math.min(remaining, maximumDelay)));
  }

  function atBottom(view) {
    const list = view.scroll;
    return !list || list.scrollHeight - list.scrollTop - list.clientHeight < 64;
  }

  function clearPreview(view) {
    if (view.preview) {
      URL.revokeObjectURL(view.preview.url);
      view.urls.delete(view.preview.url);
      view.preview = null;
    }
    const preview = view.root.querySelector('[data-chat-preview]');
    preview.replaceChildren();
    preview.hidden = true;
    view.root.querySelector('[data-chat-file]').value = '';
  }

  function acknowledge(view, message) {
    const sending = view.sending;
    if (!sending || !message.mine || message.key !== sending.key) return;
    if (sending.photo) clearPreview(view);
    else {
      const input = view.root.querySelector('textarea');
      if (input.value.trim() === sending.payload) input.value = '';
    }
    view.sending = null;
    return true;
  }

  function merge(view, messages, older = false) {
    const scroll = view.scroll;
    const height = scroll.scrollHeight;
    let followLatest = atBottom(view);
    const list = view.root.querySelector('[data-chat-messages]');
    const newRows = [];
    for (const message of messages) {
      if (typeof message?.id !== 'string' || !/^[1-9][0-9]*$/.test(message.id)) continue;
      if (acknowledge(view, message)) followLatest = true;
      if (view.seen.has(message.id)) continue;
      view.seen.add(message.id);
      newRows.push(message);
      if (!message.mine && afterId(message.id, view.lastIncoming)) view.lastIncoming = message.id;
      if (!view.first || compareId(message.id, view.first) < 0) view.first = message.id;
    }
    for (const message of newRows) {
      const next = afterId(list.lastElementChild?.dataset.chatId, message.id)
        ? [...list.children].find(row => afterId(row.dataset.chatId, message.id)) : null;
      const markup = chatRow(message, view.thread.name);
      if (next) next.insertAdjacentHTML('beforebegin', markup);
      else list.insertAdjacentHTML('beforeend', markup);
    }
    for (const placeholder of list.querySelectorAll('[data-chat-photo]:not([data-observed])')) {
      if (!view.observer) continue;
      placeholder.dataset.observed = 'true';
      view.observer.observe(placeholder);
    }
    view.root.querySelector('[data-chat-empty]').hidden = view.seen.size > 0;
    updateComposer(view);
    if (older) scroll.scrollTop += scroll.scrollHeight - height;
    else if (followLatest) scroll.scrollTop = scroll.scrollHeight;
    void markRead(view);
  }

  async function markRead(view) {
    if (!isCurrent(view) || !atBottom(view) || document.visibilityState !== 'visible'
      || view.marking || !afterId(view.lastIncoming, view.acknowledged) || afterId(view.lastIncoming, view.cursor)) return;
    const last = view.lastIncoming;
    view.marking = true;
    let saved = false;
    try {
      await repository().markRead(view.session.owner, view.id, last);
      saved = true;
      if (!isCurrent(view)) return;
      view.acknowledged = last;
      if (!afterId(view.lastIncoming, last) && view.session.unread.delete(view.id)) {
        view.session.threads = (view.session.threads ?? []).filter(item => item.conversation !== view.id);
        updateUnread(view.session.unread.size, view.session.threads);
      }
      if (view.session.refreshing) view.session.dirty = true;
    } catch {
      // The read marker will be retried on resume or the next scroll.
    } finally {
      view.marking = false;
      if (saved && isCurrent(view) && afterId(view.lastIncoming, last)) void markRead(view);
    }
  }

  async function loadPhoto(view, button) {
    if (!isCurrent(view) || button.disabled || !button.isConnected) return;
    view.observer?.unobserve(button);
    button.disabled = true;
    button.textContent = 'Đang tải ảnh…';
    let url;
    try {
      const blob = await repository().download(view.session.owner, view.id, button.dataset.chatPhoto, view.abort.signal);
      if (!isCurrent(view) || !button.isConnected) return;
      const image = document.createElement('img');
      image.className = 'chat-photo';
      image.alt = 'Ảnh công việc';
      url = URL.createObjectURL(blob);
      view.urls.add(url);
      image.src = url;
      await image.decode();
      if (!isCurrent(view) || !button.isConnected) return;
      const followLatest = atBottom(view);
      button.replaceWith(image);
      if (followLatest) view.scroll.scrollTop = view.scroll.scrollHeight;
    } catch {
      if (url && view.urls.delete(url)) URL.revokeObjectURL(url);
      if (isCurrent(view)) {
        button.textContent = 'Tải lại ảnh';
        button.disabled = false;
      }
    }
  }

  async function open(id) {
    if (!ownerSession || !id) return;
    leave();
    const view = { id, session: ownerSession, seen: new Set(), urls: new Set(), cursor: '0', lastIncoming: '0', acknowledged: '0', abort: new AbortController() };
    active = view;
    show('Nhắn tin', '<div data-chat-loading><p role="status">Đang tải cuộc trò chuyện…</p></div>');
    view.root = body.querySelector('[data-chat-loading]');
    try {
      const result = await repository().history(view.session.owner, id);
      if (!isCurrent(view)) return;
      show('Nhắn tin', chatThread(result.thread));
      view.root = body.querySelector('[data-chat-thread]');
      view.scroll = view.root.querySelector('[data-chat-scroll]');
      view.scroll.addEventListener('scroll', () => void markRead(view), { passive: true, signal: view.abort.signal });
      if (typeof IntersectionObserver === 'function') {
        view.observer = new IntersectionObserver(items => {
          for (const item of items) if (item.isIntersecting) void loadPhoto(view, item.target);
        }, { root: view.scroll, rootMargin: '100px' });
      }
      updateThread(view, result.thread);
      view.cursor = result.messages.at(-1)?.id ?? '0';
      view.acknowledged = result.thread.read_through;
      view.root.querySelector('[data-chat-command="older"]').hidden = !result.more;
      merge(view, result.messages);
      paintConnection();
      if (view.syncAgain) void sync(view);
    } catch {
      if (!isCurrent(view)) return;
      show('Nhắn tin', '<div data-chat-loading><p role="alert">' + unavailable
        + '</p><button type="button" class="button outline" data-chat-command="retry">Thử lại</button></div>');
      view.root = body.querySelector('[data-chat-loading]');
    }
  }

  async function sync(view) {
    if (!isCurrent(view)) return;
    if (!view.thread || view.syncing) {
      view.syncAgain = true;
      return;
    }
    view.syncing = true;
    view.syncAgain = false;
    try {
      let more;
      do {
        // Advance only from pages read in order. A send receipt can arrive before a peer’s older message.
        const last = view.cursor;
        const result = await repository().history(view.session.owner, view.id, { after: last });
        if (!isCurrent(view)) return;
        updateThread(view, result.thread);
        view.cursor = result.messages.at(-1)?.id ?? last;
        merge(view, result.messages);
        more = result.more && afterId(view.cursor, last);
      } while (more);
    } catch {
      if (isCurrent(view)) notice(view, 'Chưa nhận được tin nhắn mới. Vui lòng kiểm tra kết nối.');
    } finally {
      view.syncing = false;
      if (view.syncAgain && isCurrent(view)) void sync(view);
    }
  }

  async function older(view, button) {
    if (!view.first || button.disabled) return;
    button.disabled = true;
    try {
      const result = await repository().history(view.session.owner, view.id, { before: view.first });
      if (!isCurrent(view)) return;
      updateThread(view, result.thread);
      merge(view, result.messages, true);
      button.hidden = !result.more;
    } catch {
      notice(view, 'Chưa tải được tin nhắn cũ.');
    } finally {
      button.disabled = false;
    }
  }

  async function pickPhoto(view, file) {
    if (!file || view.busy || view.pendingPhoto || view.thread.reason !== 'open') return;
    clearPreview(view);
    view.pendingPhoto = true;
    notice(view);
    updateComposer(view);
    try {
      const photo = await compressChatPhoto(file);
      if (!isCurrent(view)) return;
      const url = URL.createObjectURL(photo);
      view.urls.add(url);
      view.preview = { photo, url };
      const preview = view.root.querySelector('[data-chat-preview]');
      preview.innerHTML = '<img alt="Xem trước ảnh"><button type="button" class="button outline" data-chat-command="remove-photo">Bỏ ảnh</button>';
      preview.querySelector('img').src = url;
      preview.hidden = false;
    } catch (error) {
      notice(view, errorText[error.message] ?? errorText.PHOTO_INVALID);
    } finally {
      view.pendingPhoto = false;
      if (isCurrent(view)) updateComposer(view);
    }
  }

  async function send(view, form) {
    if (view.busy || view.pendingPhoto || view.thread.reason !== 'open') return;
    const photo = Boolean(view.preview);
    const payload = photo ? view.preview.photo : recipeText(form.elements.message.value);
    if (!photo && !isValidText(payload)) {
      notice(view, 'Nhập tin nhắn từ 1 đến 1.000 ký tự.');
      return;
    }
    if (!online) {
      notice(view, 'Mất kết nối. Bạn có thể gửi lại khi có mạng.');
      return;
    }
    if (view.sending?.payload !== payload || view.sending.photo !== photo) {
      view.sending = { key: crypto.randomUUID(), payload, photo };
    }
    const { key } = view.sending;
    view.busy = true;
    notice(view);
    updateComposer(view);
    try {
      const chat = repository();
      const result = photo ? await chat.upload(view.session.owner, view.id, key, payload)
        : await chat.send(view.session.owner, view.id, key, payload);
      if (isCurrent(view)) {
        merge(view, [result.message]);
        void sync(view);
      }
    } catch (error) {
      if (isCurrent(view) && view.sending?.key === key) {
        notice(view, errorText[error.message] ?? 'Chưa xác nhận gửi được. Bạn có thể thử lại.');
        if (error.message === 'LAMTHEM_CHAT_CLOSED') void sync(view);
      }
    } finally {
      view.busy = false;
      if (isCurrent(view)) updateComposer(view);
    }
  }

  function renderBroadcast(view, confirmation) {
    show('Gửi lời dặn chung', chatBroadcast(view, confirmation));
    view.root = body.querySelector('[data-chat-broadcast]');
  }

  async function openBroadcast(job) {
    if (!ownerSession || !job) return;
    leave();
    const view = { job, session: ownerSession, text: '', count: 0 };
    active = view;
    renderBroadcast(view, false);
    try {
      const result = await repository().broadcast(view.session.owner, job);
      if (!isCurrent(view)) return;
      Object.assign(view, { count: result.count, audience: result.audience, text: view.root.querySelector('textarea').value });
      renderBroadcast(view, false);
    } catch {
      notice(view, 'Chưa tải được danh sách người nhận.');
    }
  }

  async function sendBroadcast(view, button) {
    if (button.disabled || !view.key) return;
    button.disabled = true;
    notice(view);
    try {
      const result = await repository().broadcast(view.session.owner, view.job, view);
      if (!isCurrent(view)) return;
      if (result.status === 'changed') {
        Object.assign(view, { count: result.count, audience: result.audience, key: null,
          error: 'Danh sách đã thay đổi. Hãy kiểm tra và xác nhận lại.' });
        renderBroadcast(view, false);
      } else {
        announce('Đã gửi lời dặn cho ' + result.count + ' người.');
        openMission({ requester: true, job: view.job });
      }
    } catch {
      notice(view, 'Chưa xác nhận gửi được. Bạn có thể thử lại.');
    } finally {
      button.disabled = false;
    }
  }

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-chat-command],[data-chat-photo]');
    const view = active;
    if (!button || !view || !isCurrent(view)) return;
    if (button.dataset.chatPhoto) { void loadPhoto(view, button); return; }
    switch (button.dataset.chatCommand) {
      case 'retry': void open(view.id); break;
      case 'back': openMission({ ...view.thread, invitation: view.id }); break;
      case 'older': void older(view, button); break;
      case 'pick': view.root.querySelector('[data-chat-file]').click(); break;
      case 'remove-photo': if (!view.busy) { clearPreview(view); updateComposer(view); } break;
      case 'edit-broadcast': if (!view.root.querySelector('[data-chat-command="send-broadcast"]').disabled) renderBroadcast(view, false); break;
      case 'send-broadcast': void sendBroadcast(view, button); break;
      case 'back-broadcast': openMission({ requester: true, job: view.job }); break;
    }
  });

  body.addEventListener('change', event => {
    if (active && isCurrent(active) && event.target.matches('[data-chat-file]')) {
      void pickPhoto(active, event.target.files?.[0]);
    }
  });

  body.addEventListener('submit', event => {
    const view = active;
    if (!view || !isCurrent(view)) return;
    if (event.target.matches('[data-chat-form]')) {
      event.preventDefault();
      void send(view, event.target);
    }
    if (event.target.matches('[data-chat-broadcast-form]')) {
      event.preventDefault();
      const text = recipeText(event.target.elements.message.value);
      if (!isValidText(text)) { notice(view, 'Nhập lời dặn từ 1 đến 1.000 ký tự.'); return; }
      if (!view.count) return;
      if (view.text !== text || !view.key) view.key = crypto.randomUUID();
      view.text = text;
      view.error = '';
      renderBroadcast(view, true);
    }
  });

  function resume() {
    online = navigator.onLine;
    paintConnection();
    if (!online) return;
    if (active?.thread) void sync(active);
    void refreshUnread();
  }

  sheet.addEventListener('close', () => { if (!sheet.open) leave(); });
  window.addEventListener('offline', resume);
  window.addEventListener('online', resume);

  return { open, openBroadcast, leave, setAccount, resume };
}
