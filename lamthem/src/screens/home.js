import { timeInVietnam, timeRange, todayInVietnam, weekdayIndex } from '../domain/calendar.js';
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
    <img class="jade-ready-art" src="./assets/studio-jade/ready.webp" alt="" loading="lazy" width="176" height="176">
    <div>
      <h2 id="ready-title">Sẵn sàng làm việc</h2>
      <p class="availability-caption" id="availability-caption" data-active="${active}">${caption}</p>
    </div>
    ${readyControl}
  </section>`;
}

export function renderHome(data, state, request, savedNeeds = '') {
  return `<div class="jade-home">
    <div class="jade-home-primary">
      <section class="jade-hero">
        <picture><source media="(min-width: 700px)" srcset="./assets/studio-jade/calendar-wide.webp">
        <img src="./assets/studio-jade/calendar-mobile.webp" alt="" width="780" height="434" fetchpriority="high"></picture>
        <h1>Việc làm theo<br>lịch của bạn</h1>
        ${renderHeroHours(data)}
      </section>
      <div class="jade-home-actions">
        <a class="button primary" href="#/jobs">${icon('search')} Tìm việc</a>
        <button class="button jade-action-secondary" type="button" data-action="focus-recruitment">${icon('people')} Tìm người</button>
      </div>
      ${renderScheduleShortcut(data)}
      <section class="upcoming" aria-labelledby="upcoming-title">${renderUpcoming(data)}</section>
    </div>
    <div class="jade-home-tools">
      ${renderReadyCard(state)}
      <section class="jade-recruitment-entry" aria-labelledby="search-title">
        <div class="search-content">
          <h2 id="search-title">Bạn cần tìm ai?</h2>
          <p class="assistant-note jade-recruitment-hint">Mô tả công việc, Làm Thêm sẽ giúp bạn tìm người phù hợp.</p>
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
      <div data-saved-needs-home>${savedNeeds}</div>
    </div>
  </div>`;
}

function todayHours(data) {
  const slots = data.today ? data.exceptions?.[data.today] ?? data.weekly?.[weekdayIndex(data.today)] ?? [] : [];
  return slots.map(timeRange);
}

export function renderHeroHours(data) {
  const hours = todayHours(data);
  const slot = hours.length === 1 ? hours[0] : '';
  return '<span class="jade-hero-hours" aria-hidden="true"' + (slot ? '' : ' hidden') + '>' + escapeHtml(slot) + '</span>';
}

export function renderScheduleShortcut(data) {
  const hours = todayHours(data);
  const description = hours.length ? 'Đang có: ' + hours.join(' · ') : 'Xem và chỉnh các khung giờ rảnh';
  return `<a class="jade-schedule-link" href="#/calendar">
    <span class="jade-schedule-icon">${icon('calendar')}</span>
    <span><strong>Lịch rảnh của bạn</strong><small>${escapeHtml(description)}</small></span>
    ${icon('chevronRight')}</a>`;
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
