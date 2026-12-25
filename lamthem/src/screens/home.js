import { isDay, isTime, shiftDays, shortDate, timeInVietnam, timeRange, todayInVietnam, vietnamInstant, weekdayIndex } from '../domain/calendar.js';
import { recruitmentVnd } from '../domain/recruitment.js';
import { icon } from '../components/icons.js';
import { jadeCategory, jadeThumbnail } from '../components/jade-illustrations.js';
import { escapeHtml } from '../utils/html.js';
import { missionStateLabel, upcomingMission, upcomingMissionAction } from './invitations.js';

const countFormat = new Intl.NumberFormat('vi-VN');
const requestDate = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
});
const homeRequestLimit = 3;
const missionIcons = {
  food: 'utensils', hotel: 'briefcase', home: 'sparkles', event: 'people',
  shop: 'bag', handling: 'box', delivery: 'box', office: 'list', media: 'photo',
};

export function homeCount(value) {
  return Number.isSafeInteger(value) && value >= 0 ? countFormat.format(value) : '—';
}

export function availabilityLabel(expiry, now = new Date()) {
  if (!expiry || expiry <= now) return 'Bật để nhận lời mời';
  const day = todayInVietnam(new Date(expiry)) === todayInVietnam(now) ? 'hôm nay' : 'ngày mai';
  return `Đến ${timeInVietnam(expiry)} ${day}`;
}

export function renderReadyCard(state) {
  const waiting = state.availabilityStatus === 'loading' || state.availabilityStatus === 'saving';
  const failed = state.availabilityStatus === 'error';
  const active = !failed && Boolean(state.availabilityUntil && state.availabilityUntil > Date.now());
  const caption = waiting ? 'Đang cập nhật…'
    : failed ? 'Thử lại' : availabilityLabel(state.availabilityUntil);
  const switchState = failed ? '' : `role="switch" aria-checked="${active}"`;
  return `<button class="jade-home-status" id="availability-switch" type="button" ${switchState}
      aria-labelledby="ready-title" aria-describedby="availability-caption" data-action="availability" ${waiting ? 'disabled' : ''}>
    <span class="jade-status-icon">${icon('calendarCheck')}</span>
    <span class="jade-status-copy">
      <strong id="ready-title">Sẵn sàng<span class="jade-ready-dot" aria-hidden="true"></span></strong>
      <small id="availability-caption">${caption}</small>
    </span>
  </button>`;
}

function statusLink(action, glyph, key, count, label) {
  return `<button class="jade-home-status" type="button" data-action="${action}">
    <span class="jade-status-icon">${icon(glyph)}</span>
    <span class="jade-status-copy">
      <strong data-home-${key}-count>${homeCount(count)}</strong><small>${label}</small>
    </span>
  </button>`;
}

function homeAction(action, artwork, title, description, primary = false) {
  return `<button class="jade-home-action${primary ? ' jade-home-action-primary' : ''}" type="button" data-action="${action}">
    <img class="jade-home-action-art" src="./assets/studio-jade/glass-v2/${artwork}.webp" alt="">
    <span class="jade-home-action-label"><strong>${title}</strong>${icon('chevronRight')}</span>
    <span class="jade-home-action-copy">${description}</span>
  </button>`;
}

export function renderHome(data, state, requests = {}) {
  return `<div class="jade-home">
    <div class="jade-home-overview">
      <section class="jade-hero">
        <img class="jade-hero-art" src="./assets/studio-jade/glass-v2/hero.webp" alt="" width="686" height="304" fetchpriority="high">
        <h1>Việc làm theo<br>lịch của bạn</h1>
        ${renderHeroHours(data)}
      </section>
      <section class="jade-home-statuses" aria-label="Trạng thái công việc">
        ${renderReadyCard(state)}
        ${statusLink('home-invitations', 'mail', 'invitation', data.pendingInvitations, 'Lời mời mới')}
        ${statusLink('home-accepted', 'calendar', 'mission', data.homeMissions?.length, 'Công việc sắp tới')}
      </section>
      <div class="jade-home-actions">
        ${homeAction('worker-registration', 'work-art', 'Tìm việc', 'Chọn công việc bạn muốn làm', true)}
        ${homeAction('focus-recruitment', 'people-art', 'Tìm người', 'Đăng việc và tìm người làm phù hợp')}
      </div>
      <section class="jade-home-upcoming" aria-labelledby="upcoming-title">
        <div class="jade-upcoming-heading">
          <h2 id="upcoming-title">Công việc sắp tới</h2>
          <button class="jade-see-all" type="button" data-action="home-accepted">Xem tất cả ${icon('chevronRight')}</button>
        </div>
        <div data-home-upcoming>${renderUpcoming(data)}</div>
      </section>
    </div>
    ${renderScheduleShortcut(data)}
    <section aria-labelledby="home-posted-title">
      <div class="jade-upcoming-heading">
        <h2 id="home-posted-title">Yêu cầu đã đăng</h2>
        <button class="jade-see-all" type="button" data-action="recruitment-posted"
          aria-label="Xem tất cả yêu cầu đã đăng">Xem tất cả ${icon('chevronRight')}</button>
      </div>
      <div data-home-posted>${renderHomeRequests(requests)}</div>
    </section>
  </div>`;
}

function recentPostedRequests(items) {
  return items.filter(item => item.state === 'confirmed').slice(0, homeRequestLimit);
}

export function needsMoreHomeRequests({ items, more }) {
  return more && recentPostedRequests(items).length < homeRequestLimit;
}

export function renderHomeRequests({ items = [], ready, loading, error }) {
  const posted = recentPostedRequests(items);
  if (!posted.length) {
    if (error) return '<div class="jade-home-empty" role="alert"><p>Không thể tải yêu cầu đã đăng.</p>'
      + '<button class="button outline" type="button" data-action="recruitment-retry">Thử lại</button></div>';
    if (loading || !ready) return '<p class="jade-home-empty" role="status">Đang tải yêu cầu đã đăng…</p>';
    return '<p class="jade-home-empty">Bạn chưa đăng yêu cầu tuyển người.</p>';
  }
  return `<ul class="jade-conversations jade-home-requests">
    ${posted.map(item => {
      const title = item.activity || 'Yêu cầu tuyển người';
      const headcount = Number(item.headcount);
      const updated = Date.parse(item.updated_at);
      const details = [
        Number.isSafeInteger(headcount) && headcount > 0 ? countFormat.format(headcount) + ' người' : '',
        Number.isFinite(updated) ? 'Cập nhật ' + requestDate.format(updated) : '',
      ].filter(Boolean).join(' · ');
      const thumbnail = jadeThumbnail(undefined, title) || '<span class="jade-thread-icon">' + icon('briefcase') + '</span>';
      return `<li><button class="jade-conversation" type="button" data-action="recruitment-open" data-value="${escapeHtml(item.id)}">
        ${thumbnail}<span><strong>${escapeHtml(title)}</strong>${details ? '<small>' + escapeHtml(details) + '</small>' : ''}</span>
        ${icon('chevronRight')}</button></li>`;
    }).join('')}
  </ul>`;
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

export function collectHomeMissions(bookings, accepted, now = Date.now()) {
  const details = new Map(accepted.map(item => [item.id, item]));
  const missions = new Map();
  for (const slot of bookings) {
    const { id, title, day, start, end } = slot;
    if (!id || !title || !isDay(day) || !isTime(start) || !(isTime(end) || end === '24:00') || start >= end) continue;
    if (vietnamInstant(day, end) <= now) continue;
    const detail = details.get(id);
    if (detail?.state === 'cancelled') continue;
    const startsAt = vietnamInstant(day, start);
    if (missions.get(id)?.startsAt <= startsAt) continue;
    missions.set(id, { id, title, day, start, end, startsAt, detail });
  }
  return [...missions.values()].sort((left, right) => left.startsAt - right.startsAt);
}

function renderMissionCard(mission, today, next) {
  const { id, title, day, detail } = mission;
  const terms = next?.id === id ? next : detail;
  const category = jadeCategory(terms?.category_code, title);
  const glyph = category === 'food' && /cà phê|pha chế/iu.test(title) ? 'cup' : missionIcons[category] ?? 'briefcase';
  const date = day === today ? 'Hôm nay' : day === shiftDays(today, 1) ? 'Ngày mai' : shortDate(day);
  const schedule = `${date} · ${timeRange(mission)}`;
  const unit = terms?.pay_type === 'hourly' ? '/giờ' : terms?.pay_type === 'fixed' ? '/người' : '';
  const pay = unit && Number.isSafeInteger(terms.pay_vnd) && terms.pay_vnd > 0 ? recruitmentVnd(terms.pay_vnd) + unit : '';
  const action = next?.id === id ? upcomingMissionAction(next) : '';
  const state = terms?.mission?.state ?? 'confirmed';
  const status = state === 'confirmed' && mission.startsAt > Date.now()
    ? 'Sắp diễn ra' : missionStateLabel(state) || 'Đã xác nhận';
  return `<li><button class="jade-home-mission" type="button" data-action="job" data-value="${escapeHtml(id)}">
    <span class="jade-home-mission-icon">${icon(glyph)}</span>
    <span class="jade-home-mission-copy">
      <strong>${escapeHtml(title)}</strong>
      ${terms?.area ? `<span class="jade-home-mission-meta">${icon('pin')}<span>${escapeHtml(terms.area)}</span></span>` : ''}
      <span class="jade-home-mission-meta">${icon('calendar')}<span>${escapeHtml(schedule)}</span></span>
      ${action ? `<span class="jade-upcoming-next">${escapeHtml(action)}</span>` : ''}
    </span>
    <span class="jade-home-mission-end">
      <span class="jade-home-mission-state">${status}</span>
      ${pay ? `<span class="jade-home-mission-pay">${escapeHtml(pay)}</span>` : ''}
    </span>
  </button></li>`;
}

export function renderUpcoming({ upcoming, homeMissions, today = todayInVietnam() }) {
  const next = upcoming?.item;
  const slotEnded = Date.parse(next?.next_slot?.end) <= Date.now();
  const showBackup = next && (!homeMissions || (slotEnded && !homeMissions.some(mission => mission.id === next.id)));
  const backup = showBackup ? upcomingMission(next) : '';
  if (homeMissions?.length) {
    return `<ul class="jade-home-missions" data-home-missions aria-label="Lịch đã xác nhận trong 30 ngày tới">
      ${homeMissions.map(mission => renderMissionCard(mission, today, next)).join('')}
    </ul>` + backup;
  }
  if (upcoming?.error) return '<div class="jade-home-empty" role="alert"><p>Chưa tải được công việc sắp tới.</p>'
    + '<button class="button outline" type="button" data-action="upcoming-retry">Thử lại</button></div>' + backup;
  if (!homeMissions) return '<p class="jade-home-empty" role="status">Đang tải công việc sắp tới…</p>' + backup;
  return backup || '<p class="jade-home-empty">Chưa có công việc trong 30 ngày tới.</p>';
}
