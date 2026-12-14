import { icon } from '../components/icons.js';
import { jobWhen, meta, photo, rowButton, workerList } from '../components/cards.js';
import { longDate, shortDate, timeRange, WEEKDAYS, TIME_ZONE, suggestedEnd } from '../domain/calendar.js';
import { escapeHtml, ratingText, vnd } from '../utils/html.js';
import { activities } from '../mock/demo-data.js';

const closeButton = '<button class="button primary" type="button" data-action="close">Đóng</button>';

function options(count, selected) {
  return Array.from({ length: count }, (_, index) => {
    const value = String(index).padStart(2, '0');
    return `<option value="${value}" ${selected === value ? 'selected' : ''}>${value}</option>`;
  }).join('');
}

export function availabilitySheet(now, profile) {
  const [hour, minute] = suggestedEnd(now).split(':');
  return `<div class="sheet-callout">${icon('clock')} <strong>Nhận việc ngay</strong></div>
    <form class="sheet-form" data-form="availability" novalidate>
      <fieldset class="time-picker">
        <legend>Bạn rảnh đến mấy giờ?</legend>
        <label>Giờ<select name="hour">${options(24, hour)}</select></label>
        <span aria-hidden="true">:</span>
        <label>Phút<select name="minute">${options(60, minute)}</select></label>
      </fieldset>
      <p class="sheet-callout">${icon('calendar')} <strong id="availability-end-text">Hôm nay, đến ${hour}:${minute}</strong></p>
      <p class="sheet-note">${icon('info')} <span>Chế độ nhận việc ngay sẽ tự tắt vào giờ bạn chọn.</span></p>
      <p class="sheet-note">${icon('pin')} <span>${profile.city} · ${profile.radius} km</span></p>
      <p class="form-error" role="alert"></p>
      <button class="button primary" type="submit">Xác nhận</button>
    </form>`;
}

export function slotSheet(day, today) {
  const date = day < today ? today : day;
  return `<form class="sheet-form" data-form="slot" novalidate>
    <label class="field">Ngày
      <input type="date" name="date" value="${date}" min="${today}" required>
    </label>
    <div class="time-fields">
      <label class="field">Bắt đầu<input type="time" name="start" value="14:00" required></label>
      <label class="field">Kết thúc<input type="time" name="end" value="16:00" required></label>
    </div>
    <p class="sheet-note">${icon('clock')} <span>Giờ Việt Nam (UTC+7)</span></p>
    <p class="form-error" role="alert"></p>
    <button class="button primary" type="submit">Lưu giờ rảnh</button>
  </form>`;
}

export function weeklySheet(weekly) {
  return `<div class="sheet-callout">${icon('calendar')} <strong>Áp dụng cho mọi công việc</strong></div>
    <ul class="item-list">
      ${weekly.map((slots, index) => `<li class="week-row">
        <strong>${WEEKDAYS[index]}</strong>
        <span>${slots.length ? slots.map(timeRange).join('<br>') : '<span class="muted">Nghỉ</span>'}</span>
      </li>`).join('')}
    </ul>`;
}

function definitionRows(entries) {
  return `<dl class="definition-list">${entries.map(([glyph, label, value]) => `<div>
    <dt>${icon(glyph)} <span>${label}</span></dt><dd>${escapeHtml(value)}</dd>
  </div>`).join('')}</dl>`;
}

export function jobSheet(job, type, today) {
  const status = { invitations: 'Lời mời minh họa', accepted: 'Đã xác nhận', posted: 'Yêu cầu của bạn' };
  const venue = job.distance ? `${job.area} · ${ratingText(job.distance)} km` : job.area;
  return `${photo(job.photo, 'detail-photo')}
    <div class="detail-intro">
      <span class="badge">${status[type]}</span>
      <h3>${job.title}</h3>
      <p class="muted">${job.host} ${job.rating ? `<span class="rating">${icon('star')} ${ratingText(job.rating)}</span>` : ''}</p>
    </div>
    ${definitionRows([
      ['calendar', 'Thời gian', jobWhen(job, today)],
      ['pin', 'Địa điểm', venue],
      ['coins', 'Mức lương', `${vnd(job.rate)}/giờ`],
    ])}
    <div class="sheet-callout detail-total"><strong>${type === 'posted' ? 'Mỗi người' : 'Thù lao'}</strong> <strong>${vnd(job.pay)}</strong></div>
    <p class="sheet-note">${icon('info')} <span>${job.notes}</span></p>
    ${type === 'posted' ? `<section class="sheet-section">
      <h3>Đã xác nhận ${job.confirmed.length}/${job.needed} người</h3>
      ${workerList(job.confirmed)}
    </section>` : ''}
    ${closeButton}`;
}

export function historySheet(completed, income = false) {
  const total = completed.reduce((sum, item) => sum + item.pay, 0);
  return `${income ? `<div class="sheet-callout detail-total"><strong>Thu nhập mẫu</strong> <strong>${vnd(total)}</strong></div>` : ''}
    <ul class="item-list">
      ${completed.map(job => `<li class="history-item">
        <span class="row-icon">${icon('check')}</span>
        <div><strong>${job.title}</strong><span class="muted">${shortDate(job.day)} · ${job.host}</span></div>
        <strong class="price">${vnd(job.pay)}</strong>
      </li>`).join('')}
    </ul>`;
}

export function searchSheet(request, result) {
  const when = [result.period, result.hours ? timeRange(result.hours) : null].filter(Boolean).join(' · ');
  return `<blockquote class="sheet-callout search-summary">${escapeHtml(request)}</blockquote>
    ${definitionRows([
      ['briefcase', 'Công việc', result.activity ?? 'Chưa nhận ra công việc'],
      ['people', 'Số người', result.headcount ? `${result.headcount} người` : 'Chưa ghi rõ'],
      ['calendar', 'Thời gian', when || 'Chưa ghi rõ'],
      ...(result.rate ? [['coins', 'Mức lương', `${vnd(result.rate)}/giờ`]] : []),
    ])}
    ${result.budget ? `<div class="sheet-callout detail-total"><strong>Tổng chi phí dự kiến</strong><strong>${vnd(result.budget)}</strong></div>` : ''}
    <section class="sheet-section">
      <h3>Người phù hợp trong bản mẫu</h3>
      ${workerList(result.workers)}
    </section>
    <p class="sheet-note">${icon('info')} <span>Kết quả minh họa từ dữ liệu trên thiết bị.</span></p>
    ${closeButton}`;
}

export function locationSheet(profile) {
  return `<div class="sheet-callout">${icon('pin')} <strong>${profile.city} · ${profile.radius} km</strong></div>
    <div class="location-preview" aria-hidden="true">${icon('pin')}</div>
    <p class="sheet-note">${icon('info')} <span>Khu vực làm việc mẫu ở ${profile.area}, ${profile.city}.</span></p>
    ${closeButton}`;
}

export function notificationsSheet(data) {
  const invitation = data.invitations[0];
  const upcoming = data.accepted[0];
  return `<div class="card">
    ${rowButton({ glyph: 'briefcase', label: 'Lời mời phục vụ nhà hàng', action: 'job', value: invitation.id })}
    ${rowButton({ glyph: 'calendar', label: 'Công việc sắp tới của bạn', action: 'job', value: upcoming.id })}
  </div>
  <p class="sheet-note">${icon('info')} <span>Thông báo minh họa trong bản dùng thử.</span></p>`;
}

export function profileSheet(section, data) {
  const { profile } = data;
  switch (section) {
    case 'info':
      return `<div class="profile-identity sheet-profile">${photo(profile.photo, 'profile-photo')}
        <div><h3>${profile.name}</h3>${meta('pin', profile.city)}</div>
      </div>
      <p>${profile.bio}</p><p class="sheet-note">${icon('info')} <span>Hồ sơ dùng thử.</span></p>`;
    case 'rates':
      return `<div class="sheet-callout">${icon('coins')} <strong>Mức lương tối thiểu mỗi giờ</strong></div>
        ${definitionRows(profile.rates.map(({ activity, minimum, icon: glyph }) =>
          [glyph, activities[activity], minimum === null ? 'Không yêu cầu' : `${vnd(minimum)}/giờ`]))}`;
    case 'radius':
      return locationSheet(profile);
    case 'income':
      return historySheet(data.completed, true);
    case 'favorites':
      return workerList(data.workers.filter(worker => worker.favorite));
    case 'bank':
      return `<div class="sheet-callout">${icon('qr')} <strong>Chưa có mã QR</strong></div>
        <p>Bạn sẽ có thể thêm mã QR ngân hàng ở phiên bản có thanh toán.</p>`;
    case 'settings':
      return `${definitionRows([
        ['person', 'Ngôn ngữ', 'Tiếng Việt'],
        ['clock', 'Múi giờ', `Giờ Việt Nam (${TIME_ZONE})`],
        ['info', 'Phiên bản', 'Bản dùng thử'],
      ])}`;
    default:
      return '';
  }
}
