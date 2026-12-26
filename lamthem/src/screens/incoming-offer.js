import { claimOfferAlert, claimOfferPresentation, pushState } from '../../push-state.js';
import { icon } from '../components/icons.js';
import { participantIdentity } from '../components/participant-avatar.js';
import { timeInVietnam, TIME_ZONE } from '../domain/calendar.js';
import { recruitmentVnd } from '../domain/recruitment.js';
import { createOfferSound } from '../services/offer-sound.js';
import { escapeHtml as html } from '../utils/html.js';

const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const freshnessMs = 60_000;
const day = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, dateStyle: 'full' });
const distance = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

function offerContent(invitation) {
  const times = invitation.slots.slice(0, 3).map(slot =>
    '<li><strong>' + html(day.format(new Date(slot.start))) + '</strong><span>' +
    html(timeInVietnam(new Date(slot.start)) + ' – ' + timeInVietnam(new Date(slot.end))) + '</span></li>');
  if (invitation.slots.length > times.length) {
    times.push('<li><span>+' + (invitation.slots.length - times.length) + ' khung giờ</span></li>');
  }
  const meters = invitation.distance_m;
  const vicinity = Number.isFinite(meters) && meters >= 0
    ? (meters < 500 ? 'Dưới 0,5 km' : 'Khoảng ' + distance.format(meters / 1000) + ' km') + ' đường chim bay' : '';
  return '<header class="incoming-offer-heading"><span class="incoming-offer-bell">' + icon('bell') + '</span>' +
    '<h2 id="incoming-offer-title">Bạn có lời mời làm việc mới!</h2>' +
    '<button class="incoming-offer-close" data-offer-action="dismiss" aria-label="Đóng lời mời">' + icon('close') + '</button></header>' +
    '<h3>' + html(invitation.activity) + '</h3>' +
    (invitation.requester ? '<p class="incoming-offer-person">' + participantIdentity(invitation.id, invitation.requester) + '</p>' : '') +
    '<div class="incoming-offer-location">' + icon('pin') + '<span>' + html(invitation.area || 'Nha Trang') +
    (vicinity ? '<small>' + html(vicinity) + '</small>' : '') + '</span></div>' +
    '<div class="incoming-offer-times">' + icon('calendar') + '<ul>' + times.join('') + '</ul></div>' +
    '<p class="incoming-offer-pay"><span>Tiền công mỗi người</span><strong>' + html(recruitmentVnd(invitation.individual_vnd)) + '</strong></p>' +
    (invitation.requirements ? '<p class="incoming-offer-requirements"><strong>Yêu cầu bắt buộc</strong><span>' +
      html(invitation.requirements) + '</span></p>' : '') +
    '<button class="incoming-offer-details" type="button" data-offer-action="details">Xem chi tiết</button>' +
    '<div class="incoming-offer-actions"><button class="button outline" type="button" data-offer-action="refuse">Từ chối</button>' +
    '<button class="button primary" type="button" data-offer-action="accept">' + icon('check') + 'Nhận việc</button></div>';
}

export function createIncomingOffers({ repository, openDetail, detailIsOpen, changed, announce, onRecruitmentResponse, onConnected, onInvitationChanged,
  sound = createOfferSound(), claim = claimOfferAlert, claimPresentation = claimOfferPresentation } = {}) {
  const dialog = document.createElement('dialog');
  dialog.className = 'incoming-offer';
  dialog.setAttribute('aria-labelledby', 'incoming-offer-title');
  document.body.append(dialog);

  const pending = new Map();
  const handled = new Set();
  let actor;
  let disconnect;
  let active;
  let checking;
  let deciding = false;
  let expiresTimer;
  let enabled = false;
  let epoch = 0;

  const preference = owner => 'lamthem-offer-sound:' + owner;
  const settings = () => ({ enabled, supported: sound.supported });
  const visible = () => document.visibilityState === 'visible';
  const showingResponse = () => deciding && detailIsOpen();

  function remember(id) {
    handled.add(id);
    if (handled.size > 80) handled.delete(handled.values().next().value);
  }

  function hide() {
    clearTimeout(expiresTimer);
    sound.stop();
    active = null;
    if (dialog.open) dialog.close();
    dialog.replaceChildren();
  }

  function inspect(id) {
    remember(id);
    pending.get(id)?.reportSound?.(false);
    pending.delete(id);
    if (active?.invitation.id === id) hide();
  }

  function clearPending() {
    for (const offer of pending.values()) offer.reportSound?.(false);
    pending.clear();
  }

  function show(result, remaining) {
    remember(result.invitation.id);
    active = result;
    dialog.innerHTML = offerContent(result.invitation);
    dialog.showModal();
    performance.clearMarks('lamthem-incoming-offer-shown');
    performance.mark('lamthem-incoming-offer-shown');
    expiresTimer = setTimeout(() => {
      hide();
      announce('Lời mời đã hết hạn.');
      onInvitationChanged?.();
      void next();
    }, remaining);
  }

  function openFromNotification(owner, result) {
    const invitation = result.invitation;
    const remaining = Date.parse(invitation?.expires_at) - Date.parse(result.server_now);
    if (!owner || owner !== actor || !visible() || invitation?.state !== 'open' ||
      !idPattern.test(invitation.id) || !(remaining > 0)) return false;
    if (active?.invitation.id === invitation.id) return true;

    inspect(invitation.id);
    hide();
    show(result, remaining);
    return true;
  }

  async function next() {
    if (!actor || !visible() || checking || active || showingResponse()) return;
    const entry = pending.entries().next().value;
    if (!entry) return;
    const [id, offer] = entry;
    const owner = actor;
    const started = performance.now();
    const token = epoch;
    checking = id;
    let sounded = false;
    const eligible = () => epoch === token && actor === owner && visible() && !active && !showingResponse() &&
      pending.get(id) === offer && !handled.has(id);
    try {
      const result = await repository().detail(owner, id);
      const serverTime = Date.parse(result.server_now);
      const age = serverTime - offer.at + (performance.now() - started);
      const left = Date.parse(result.invitation?.expires_at) - serverTime - (performance.now() - started);
      if (!eligible() || result.invitation?.id !== id || result.invitation?.state !== 'open' ||
        !Number.isFinite(age) || age < -3000 || age > freshnessMs || !(left > 0)) return;
      if (!await claimPresentation(owner, id).catch(() => true) || !eligible()) return;

      show(result, left);
      // The shared claim coordinates sound only. The offer can still appear if Push sounded first.
      if (enabled && sound.ready() && await claim(owner, id) && active === result && visible() && enabled) {
        sounded = sound.play(true);
      }
    } catch {
      // The system notification and normal inbox remain available when detail or audio fails.
    } finally {
      offer.reportSound?.(sounded);
      if (epoch === token) {
        checking = null;
        if (pending.get(id) === offer && !showingResponse() && (!active || active.invitation.id === id)) {
          pending.delete(id);
        }
        if (!active) void next();
      }
    }
  }

  function receive(event, payload, owner = actor) {
    if (!owner || owner !== actor || !idPattern.test(payload?.id)) return false;
    if (event === 'closed') {
      const shown = active?.invitation.id === payload.id;
      inspect(payload.id);
      if (shown) announce('Lời mời này không còn nhận phản hồi.');
      if (visible()) onInvitationChanged?.();
      void next();
      return true;
    }
    if (event === 'worker_refused' || event === 'worker_accepted') {
      if (!idPattern.test(payload.job)) return false;
      if (!handled.has(payload.id)) {
        remember(payload.id);
        onRecruitmentResponse?.(event, payload.job);
      }
      return true;
    }
    const at = Date.parse(payload.at);
    if (event !== 'offer' || !Number.isFinite(at) || !visible()) return false;
    if (handled.has(payload.id) || pending.has(payload.id)) return true;
    if (pending.size >= 12) return false;
    pending.set(payload.id, { at });
    onInvitationChanged?.();
    void next();
    return true;
  }

  async function receivePush(payload, owner) {
    if (!receive('offer', payload, owner) || !enabled || !sound.ready()) return false;
    const offer = pending.get(payload.id);
    if (!offer) return false;
    offer.soundResult ??= new Promise(resolve => { offer.reportSound = resolve; });
    return offer.soundResult;
  }

  function account(owner) {
    if (owner === actor) return;
    epoch++;
    disconnect?.();
    hide();
    clearPending();
    handled.clear();
    checking = null;
    deciding = false;
    actor = owner;
    enabled = false;
    if (owner) {
      try { enabled = localStorage.getItem(preference(owner)) === 'on'; } catch { /* local preference unavailable */ }
      disconnect = repository().subscribe(owner, (event, payload) => receive(event, payload, owner), () => {
        if (owner === actor) onConnected?.();
      });
    } else disconnect = null;
  }

  async function setSound(value) {
    if (!actor || !sound.supported) return;
    const owner = actor;
    if (value && !await sound.unlock()) {
      if (owner === actor) announce('Không thể bật âm thanh trên thiết bị này.');
      return;
    }
    if (owner !== actor) return;
    enabled = value;
    if (!value) sound.stop();
    try { localStorage.setItem(preference(owner), value ? 'on' : 'off'); } catch { /* use this session */ }
    void pushState(state => {
      const preferences = Object.entries(state.offerSound ?? {}).filter(([id]) => id !== owner).slice(-19);
      state.offerSound = Object.fromEntries([...preferences, [owner, value]]);
    }).catch(() => {});
    changed();
    document.querySelector('[data-action="offer-sound-toggle"]')?.focus({ preventScroll: true });
  }

  async function preview() {
    const owner = actor;
    if (owner && await sound.unlock() && owner === actor && visible() && !active) sound.play();
    else if (owner && owner === actor && !active) announce('Không thể phát âm thanh trên thiết bị này.');
  }

  function quiet() {
    if (!visible()) {
      hide();
      clearPending();
    } else void next();
  }

  function prime(event) {
    if (event.isTrusted && enabled && visible()) void sound.unlock();
  }
  document.addEventListener('pointerup', prime, { passive: true });
  document.addEventListener('keydown', prime);
  window.addEventListener('pagehide', () => { hide(); clearPending(); });

  function choose(action) {
    if (!active) return;
    const result = active;
    const id = result.invitation.id;
    inspect(id);
    if (action === 'dismiss') void next();
    else {
      deciding = true;
      void openDetail(id, { result, accept: action === 'details' ? undefined : action === 'accept' });
    }
  }
  dialog.addEventListener('click', event => {
    const action = event.target.closest('[data-offer-action]')?.dataset.offerAction;
    if (action) choose(action);
  });
  dialog.addEventListener('cancel', event => { event.preventDefault(); choose('dismiss'); });

  function resume() {
    deciding = false;
    void next();
  }

  return { account, inspect, quiet, receive, receivePush, openFromNotification, resume, settings, setSound, preview };
}
