import { icon } from '../components/icons.js';
import { rowButton } from '../components/cards.js';
import { escapeHtml as html } from '../utils/html.js';
import {
  daySchedule, longDate, monthDays, monthLabel, SHORT_WEEKDAYS, WEEKDAYS, weekDays, timeRange,
} from '../domain/calendar.js';

function renderDate(day, calendar, data, slots) {
  const selected = day === calendar.day;
  const current = day === data.today;
  const outsideMonth = calendar.mode === 'month' && day.slice(0, 7) !== calendar.day.slice(0, 7);
  const schedule = daySchedule(day, data, slots);
  const booked = schedule.some(slot => slot.type === 'booked');
  const available = schedule.some(slot => slot.type === 'available');
  const name = [`${longDate(day)}/${day.slice(0, 4)}`, booked ? 'Có công việc đã nhận' : '', available ? 'Có giờ rảnh' : '']
    .filter(Boolean).join(' · ');
  return `<button class="calendar-day" type="button" data-action="calendar-day" data-value="${day}" aria-pressed="${selected}"
    aria-label="${name}" ${current ? 'aria-current="date"' : ''} ${outsideMonth ? 'data-outside="true"' : ''}>
    <span class="day-number">${Number(day.slice(8))}</span>
    <span class="day-dots" aria-hidden="true">${booked ? '<i class="dot-booked"></i>' : ''}${available ? '<i></i>' : ''}</span>
  </button>`;
}

function renderSlot(slot) {
  const booked = slot.type === 'booked';
  const text = `<strong>${timeRange(slot)}</strong>${booked ? `<span>${html(slot.title)}</span>` : ''}`;
  const badge = `<span class="badge ${booked ? 'badge-booked' : ''}">${booked ? 'Đã nhận' : 'Có thể nhận việc'}</span>`;
  if (booked) {
    return `<button class="agenda-slot" type="button" data-action="job" data-value="${html(slot.id)}">
      <span>${text}</span>${badge}
    </button>`;
  }
  return `<div class="agenda-slot"><span>${text}</span>${badge}</div>`;
}

export function renderCalendar(data, calendar, slots, { ready = true, error = false } = {}) {
  const month = calendar.mode === 'month';
  const units = month ? 'tháng' : 'tuần';
  const dates = month ? monthDays(calendar.day) : weekDays(calendar.day);
  const schedule = ready ? daySchedule(calendar.day, data, slots) : [];
  const dayData = ready ? data : { ...data, available: [], exceptions: {}, weekly: data.weekly.map(() => []) };
  return `<h1 class="page-title">Lịch làm việc</h1>
    <div class="calendar-layout">
      <section class="card calendar-panel" aria-label="Lịch theo ${units}">
        <div class="calendar-toolbar">
          <button class="icon-button" type="button" data-action="calendar-step" data-value="-1" aria-label="${month ? 'Tháng' : 'Tuần'} trước">${icon('chevronLeft')}</button>
          <button class="month-toggle" type="button" data-action="calendar-mode" aria-expanded="${month}" aria-controls="calendar-dates"
            aria-label="${monthLabel(calendar.day)}. ${month ? 'Xem theo tuần' : 'Xem theo tháng'}">
            ${monthLabel(calendar.day)} ${icon('chevronDown')}
          </button>
          <button class="icon-button" type="button" data-action="calendar-step" data-value="1" aria-label="${month ? 'Tháng' : 'Tuần'} sau">${icon('chevronRight')}</button>
        </div>
        <div class="calendar-grid ${month ? 'month-grid' : ''}" id="calendar-dates">
          ${SHORT_WEEKDAYS.map((name, index) => `<span class="weekday" aria-label="${WEEKDAYS[index]}">${name}</span>`).join('')}
          ${dates.map(day => renderDate(day, calendar, dayData, slots)).join('')}
        </div>
        <div class="calendar-footer">
          <span class="legend"><i class="dot-booked"></i> Đã nhận</span>
          <span class="legend"><i></i> Giờ rảnh</span>
          <button class="text-button" type="button" data-action="calendar-today" ${calendar.day === data.today ? 'disabled' : ''}>Hôm nay</button>
        </div>
      </section>
      <div class="calendar-agenda">
        <section class="agenda" aria-labelledby="agenda-title">
          <h2 id="agenda-title">${longDate(calendar.day)}</h2>
          <div class="agenda-list">
            ${error ? '<p role="alert">Chưa tải được các khung giờ đã nhận.</p><button class="button outline" data-action="retry-bookings">Thử lại</button>'
              : !ready ? '<p role="status">Đang tải công việc đã nhận…</p>'
                : schedule.length ? schedule.map(renderSlot).join('') : '<p class="empty">Chưa có công việc hoặc giờ rảnh.</p>'}
          </div>
          ${data.exceptions?.[calendar.day] ? '<p class="lt-exception">' + (data.exceptions[calendar.day].length ? 'Lịch riêng cho ngày này' : 'Bận cả ngày') + '</p>' : ''}
          <button class="button outline" type="button" data-action="add-slot" ${data.exceptions && calendar.day < data.today ? 'disabled' : ''}>${icon('plus')} ${data.exceptions ? 'Chỉnh giờ ngày này' : 'Thêm giờ rảnh'}</button>
        </section>
        <div class="card">
          ${rowButton({ glyph: 'calendar', label: 'Lịch rảnh hằng tuần', action: 'weekly' })}
        </div>
      </div>
    </div>`;
}
