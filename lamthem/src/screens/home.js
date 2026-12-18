import { timeInVietnam, todayInVietnam } from '../domain/calendar.js';
import { compactJob } from '../components/cards.js';
import { icon } from '../components/icons.js';
import { escapeHtml } from '../utils/html.js';
import { upcomingMission } from './invitations.js';

export function availabilityLabel(expiry, now = new Date()) {
  if (!expiry || expiry <= now) return 'Bật để nhận lời mời';
  const day = todayInVietnam(new Date(expiry)) === todayInVietnam(now) ? 'hôm nay' : 'ngày mai';
  return `Đến ${timeInVietnam(expiry)} ${day}`;
}

export function renderReadyCard(state) {
  const active = Boolean(state.availabilityUntil && state.availabilityUntil > Date.now());
  const waiting = state.availabilityStatus === 'loading' || state.availabilityStatus === 'saving';
  const failed = state.availabilityStatus === 'error';
  const caption = waiting ? 'Đang kiểm tra trạng thái…'
    : failed ? 'Không thể xác nhận trạng thái nhận việc ngay.' : availabilityLabel(state.availabilityUntil);
  const readyControl = failed
    ? '<button class="button outline" type="button" data-action="availability">Thử lại</button>'
    : `<button class="switch" id="availability-switch" type="button" role="switch" aria-labelledby="ready-title"
        aria-describedby="availability-caption" aria-checked="${active}" data-action="availability" ${waiting ? 'disabled' : ''}>
        <span class="switch-track"></span>
      </button>`;
  return `<section class="card ready-card" aria-labelledby="ready-title">
    <div>
      <h2 id="ready-title">Sẵn sàng làm việc</h2>
      <p class="availability-caption" id="availability-caption" data-active="${active}">${caption}</p>
    </div>
    ${readyControl}
  </section>`;
}

export function renderHome(data, state, request) {
  return `<h1 class="sr-only">Trang chủ</h1>
    <div class="home-layout">
      <button class="location-button" type="button" data-action="location">
        ${icon('pin')} <span>${escapeHtml(data.profile.city)}</span> ${icon('chevronRight')}
      </button>
      ${renderReadyCard(state)}
      <section class="search-card" aria-labelledby="search-title">
        <img class="city-art" src="./assets/nha-trang.svg" alt="" width="520" height="146" fetchpriority="high">
        <div class="search-content">
          <h2 id="search-title">Bạn cần tìm ai?</h2>
          <form class="search-form" data-form="search" novalidate>
            <div class="request-field">
              <label class="sr-only" for="request">Mô tả công việc cần người</label>
              <textarea id="request" name="request" rows="2" maxlength="450" placeholder="Ví dụ: Tôi cần 2 bạn phục vụ tối nay" aria-describedby="request-error">${escapeHtml(request)}</textarea>
              <button class="icon-button microphone" type="button" data-action="microphone" aria-label="Nhập bằng giọng nói">${icon('mic')}</button>
            </div>
            <p class="form-error" id="request-error" role="alert"></p>
            <button class="button primary" type="submit">Tìm người ${icon('arrow')}</button>
          </form>
        </div>
      </section>
      <section class="upcoming" aria-labelledby="upcoming-title">${renderUpcoming(data)}</section>
    </div>`;
}

export function renderUpcoming(data) {
  const legacyNext = data.accepted?.[0];
  const status = data.upcoming;
  const content = status?.loading ? '<p class="card account-empty" role="status">Đang tải công việc sắp tới…</p>'
    : status?.error ? '<p class="card account-empty" role="alert">Chưa tải được công việc sắp tới. '
      + '<button class="button outline" type="button" data-action="upcoming-retry">Thử lại</button></p>'
      : status?.item ? upcomingMission(status.item) : legacyNext ? compactJob(legacyNext, data.today)
        : '<p class="card account-empty">Chưa có công việc sắp tới.</p>';
  return '<h2 id="upcoming-title">Công việc sắp tới</h2>' + content;
}
