import { icon } from '../components/icons.js';
import { SHORT_WEEKDAYS, WEEKDAYS, timeRange } from '../domain/calendar.js';
import { activitySuggestions, quickActivities, standardHourBlocks } from '../domain/recruitment-assistant.js';
import { formatHourlyMinimum, parseHourlyMinimum } from '../domain/worker-activities.js';
import { registrationSteps, selectedActivities } from '../domain/worker-registration.js';
import { RADIUS_OPTIONS } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';

export const registrationTitle = 'Đăng ký việc làm';

const questions = {
  activities: ['Bạn muốn làm những công việc gì?', 'briefcase'],
  rates: ['Bạn muốn nhận mức lương bao nhiêu?', 'coins'],
  travel: ['Bạn có thể đi làm xa bao nhiêu?', 'pin'],
  availability: ['Bạn rảnh vào những ngày nào?', 'calendar'],
  summary: ['Thông tin đăng ký của bạn', 'check'],
};
const quickRadii = [3000, 5000, 10000];
const hourLabels = { morning: ['Buổi sáng', 'sunrise'], afternoon: ['Buổi chiều', 'sun'], evening: ['Buổi tối', 'moon'] };
const jobIcons = { food: 'utensils', home: 'sparkles', event: 'people', shop: 'bag', handling: 'box', delivery: 'box' };
const safe = value => html(String(value ?? ''));
const action = (name, label, attributes = '', style = 'outline') =>
  `<button type="button" class="button ${style}" data-worker-action="${name}" ${attributes}>${label}</button>`;
const valueOf = value => `data-worker-value="${safe(value)}"`;
const pressed = value => `aria-pressed="${value}"`;

function choice(name, value, label, glyph, isSelected, detail = '', disabled = false) {
  return action(name, `<span class="assistant-option-glyph">${icon(glyph)}</span><span class="assistant-option-label">
    ${safe(label)}${detail ? `<small>${safe(detail)}</small>` : ''}</span><span class="worker-choice-check">${icon('check')}</span>`,
  `${valueOf(value)} ${pressed(isSelected)} ${disabled ? 'disabled' : ''}`, 'outline assistant-option worker-choice');
}

const grid = (label, content, extra = '') => `<div class="assistant-options ${extra}" role="group" aria-label="${label}">${content.join('')}</div>`;
const rateAmount = text => {
  const { value } = parseHourlyMinimum(text);
  return value == null ? 'Không đặt mức lương tối thiểu' : formatHourlyMinimum(value) + ' ₫/giờ';
};

function activeRows(state) {
  const byId = new Map(selectedActivities(state.draft).map(item => [item.id, item]));
  return state.snapshot.catalogue.filter(item => byId.has(item.id)).map(item => ({ ...item, rate: byId.get(item.id).rate }));
}

export function workerCatalogueResults(state) {
  const selected = new Set(selectedActivities(state.draft).map(row => row.id));
  const items = state.snapshot.catalogue.filter(item => item.available || selected.has(item.id));
  const available = state.searching ? activitySuggestions(items, state.query) : quickActivities(
    items.filter(item => item.available), state.snapshot.suggestions,
  );
  if (!available.length) return '<p class="assistant-note" role="status">Không tìm thấy công việc phù hợp. Hãy thử từ khóa ngắn hơn.</p>';
  return grid('Chọn công việc', available.map(item => choice('activity', item.id, item.label,
    jobIcons[item.category_code] ?? 'briefcase', selected.has(item.id), item.available ? '' : 'Tạm ngừng trong danh mục')));
}

function activities(state) {
  const rows = activeRows(state);
  return `<p class="worker-count" role="status">Đã chọn ${rows.length} công việc</p>
    ${rows.length ? `<ul class="worker-tags" aria-label="Công việc đã chọn">${rows.map(item =>
      `<li>${action('activity', safe(item.label) + icon('close'), `${valueOf(item.id)} aria-label="Bỏ chọn ${safe(item.label)}"`, 'assistant-text-button')}</li>`
    ).join('')}</ul>` : ''}
    ${state.searching ? `<label class="field">Tìm trong danh mục<input type="search" name="worker-query" maxlength="120"
      autocomplete="off" value="${safe(state.query)}"></label>` : ''}
    <div data-worker-catalogue>${workerCatalogueResults(state)}</div>
    ${state.searching ? action('toggle-search', 'Quay về gợi ý', '', 'assistant-text-button')
      : action('toggle-search', icon('search') + ' Tìm công việc khác', '', 'outline assistant-secondary')}`;
}

function rateInput(name, label, value, id = '') {
  return `<label class="field"><span ${id ? 'class="sr-only"' : ''}>${safe(label)}</span><span class="rate-currency"><input type="text" inputmode="numeric" autocomplete="off"
    maxlength="26" name="${safe(name)}" value="${safe(value)}" placeholder="Không bắt buộc" ${id ? `data-worker-rate="${safe(id)}"` : ''}>
    <span aria-hidden="true">₫/giờ</span></span></label>`;
}

function rates(state) {
  const saved = new Map(state.snapshot.activities.map(row => [row.activity_id, row.min_hourly_vnd]));
  const rows = activeRows(state);
  return `<p class="assistant-note">Để trống nếu bạn không đặt mức lương tối thiểu.</p>
    ${rows.length > 1 ? `<details class="assistant-details worker-bulk" ${state.bulkOpen ? 'open' : ''}>
      <summary>Dùng một mức lương cho các công việc đã chọn</summary>
      ${rateInput('worker-bulk-rate', 'Mức lương chung', state.bulkRate)}
      ${action('apply-rate', 'Áp dụng cho tất cả')}
    </details>` : ''}
    <ul class="worker-rates">${rows.map(item => `<li class="worker-rate">
      <h4>${safe(item.label)}</h4>
      ${rateInput('worker-rate-' + item.id, 'Mức lương tối thiểu cho ' + item.label, item.rate, item.id)}
      ${saved.get(item.id) != null ? action('saved-rate', 'Dùng mức đã lưu · ' + rateAmount(saved.get(item.id)),
        valueOf(item.id), 'assistant-text-button') : ''}
      ${action('clear-rate', 'Không đặt mức lương tối thiểu', valueOf(item.id), 'assistant-text-button')}
    </li>`).join('')}</ul>`;
}

function travel(state) {
  const { address, radius } = state.draft;
  const custom = !quickRadii.includes(radius);
  const options = quickRadii.map(km => choice('radius', km, km / 1000 + ' km', 'pin', km === radius));
  options.push(choice('other-radius', '', 'Khoảng cách khác', 'settings', custom));
  const reference = state.addressOpen ? `<label class="field"><span class="sr-only">Địa chỉ tham chiếu</span><input type="text" name="worker-address" maxlength="240"
    autocomplete="street-address" value="${safe(address)}"></label>
    ${state.position ? '<p class="worker-positive" data-worker-position role="status">' + icon('check') + ' Đã xác nhận vị trí.</p>' : ''}
    ${action('locate', icon('pin') + ' Xác nhận bằng vị trí hiện tại')}
    ${action('skip-address', state.snapshot.address ? 'Dùng địa chỉ đã lưu' : 'Bổ sung địa chỉ sau', '', 'assistant-text-button')}`
    : `<p>${safe(address || 'Chưa có địa chỉ tham chiếu')}</p>
      ${action('edit-address', address ? 'Sửa địa chỉ tham chiếu' : 'Thêm địa chỉ tham chiếu')}`;
  return grid('Phạm vi di chuyển', options)
    + (state.otherRadius ? grid('Khoảng cách khác', RADIUS_OPTIONS.filter(km => !quickRadii.includes(km))
      .map(km => choice('radius', km, km / 1000 + ' km', 'pin', km === radius))) : '')
    + `<section class="worker-reference"><h4>Địa chỉ tham chiếu</h4>
      ${!state.snapshot.address || state.addressOpen ? '<p class="assistant-note">Dùng cho việc đã lên lịch. Hãy xác nhận vị trí khi bạn đang ở địa chỉ này.</p>' : ''}
      ${reference}</section>`;
}

function availability(state) {
  const { days, draft } = state;
  const options = standardHourBlocks.map(slot => {
    const selected = days.filter(day => draft.weekly[day].some(range => range.start === slot.start && range.end === slot.end)).length;
    const [label, glyph] = hourLabels[slot.period];
    return choice('slot', slot.period, label, glyph, !selected ? false : selected === days.length ? true : 'mixed', timeRange(slot), !days.length);
  });
  return `<div class="jade-weekdays worker-days" role="group" aria-label="Chọn ngày để đặt giờ">
      ${SHORT_WEEKDAYS.map((day, index) => action('day', day,
        `${valueOf(index)} ${pressed(days.includes(index))} aria-label="${WEEKDAYS[index]}"`, 'outline')).join('')}
    </div>
    <div class="worker-day-groups" role="group" aria-label="Nhóm ngày">
      ${action('days', 'Cả tuần', valueOf('all'), 'assistant-text-button')}
      ${action('days', 'Thứ Hai–Thứ Sáu', valueOf('weekdays'), 'assistant-text-button')}
      ${action('days', 'Cuối tuần', valueOf('weekend'), 'assistant-text-button')}
    </div>
    <p class="assistant-note" role="status">${days.length ? `Đặt giờ cho ${days.map(day => SHORT_WEEKDAYS[day]).join(', ')}.`
      : 'Chọn ngày để đặt giờ.'}</p>
    ${grid('Khung giờ tiêu chuẩn', options, 'assistant-options-stack')}
    ${action('toggle-custom', 'Giờ tùy chỉnh', `aria-expanded="${state.customOpen}" ${days.length ? '' : 'disabled'}`)}
    ${state.customOpen ? `<div class="worker-custom-slot">
      <div class="recruitment-pair"><label class="field">Từ<input name="worker-start" type="time" value="${safe(state.custom.start)}"></label>
        <label class="field">Đến<input name="worker-end" type="time" value="${safe(state.custom.end)}"></label></div>
      <p class="assistant-note">Chọn 00:00 ở ô Đến để kết thúc lúc nửa đêm.</p>
      ${action('add-slot', 'Áp dụng cho ngày đã chọn', days.length ? '' : 'disabled')}
    </div>` : ''}
    ${weekList(draft.weekly, true)}`;
}

function weekList(weekly, remove = false) {
  const entries = weekly.map((slots, day) => slots.length ? `<li><strong>${WEEKDAYS[day]}</strong>
    <ul>${slots.map((slot, index) => `<li><span>${safe(timeRange(slot))}</span>
      ${remove ? action('remove-slot', icon('close'), `${valueOf(day + ':' + index)} aria-label="Bỏ ${WEEKDAYS[day]} ${safe(timeRange(slot))}"`,
        'assistant-text-button worker-remove') : ''}</li>`).join('')}</ul></li>` : '').join('');
  return entries ? `<ul class="worker-week-list">${entries}</ul>` : '<p class="assistant-note">Chưa có giờ rảnh hằng tuần.</p>';
}

function summary(state) {
  const rows = activeRows(state);
  const info = [
    ['activities', 'Công việc đã chọn', 'briefcase', rows.length ? rows.map(item => safe(item.label)).join('<br>') : 'Chưa chọn công việc'],
    ['rates', 'Lương tối thiểu mỗi giờ', 'coins',
      rows.length ? rows.map(item => safe(item.label) + ' · ' + safe(rateAmount(item.rate))).join('<br>') : 'Chưa chọn công việc'],
    ['travel', 'Phạm vi và địa chỉ tham chiếu', 'pin',
      `${state.draft.radius / 1000} km<br>${safe(state.draft.address || 'Chưa có địa chỉ tham chiếu')}`],
    ['availability', 'Lịch rảnh hằng tuần', 'calendar', weekList(state.draft.weekly)],
  ];
  return `${state.saved ? `<div class="sheet-callout worker-success" role="status">${icon('check')}
    <div><strong>Đã lưu thông tin</strong><p>Bạn có thể nhận lời mời phù hợp với công việc và lịch rảnh đã chọn.</p></div></div>` : ''}
    ${state.resume ? action('resume', 'Tiếp tục bản nháp') : ''}
    <ul class="assistant-summary worker-summary">${info.map(([step, label, glyph, content]) => `<li>
      <span class="assistant-summary-icon">${icon(glyph)}</span>
      <div><span class="assistant-summary-label">${label}</span><div class="assistant-summary-value">${content}</div></div>
      <div>${action('edit', 'Sửa', `${valueOf(step)} aria-label="Sửa ${label.toLocaleLowerCase('vi-VN')}"`, 'assistant-text-button')}</div>
    </li>`).join('')}</ul>`;
}

export function renderWorkerRegistration(state) {
  const { step, busy, feedback, notice, isFirstRegistration } = state;
  const [question, glyph] = questions[step];
  const ordinal = registrationSteps.indexOf(step) + 1;
  const body = { activities, rates, travel, availability, summary }[step](state);
  const recap = step === 'summary';
  const confirm = recap ? state.saved || state.viewing ? action('close', 'Xong', '', 'primary')
    : action('save', isFirstRegistration ? 'Xác nhận đăng ký việc làm' : 'Lưu thay đổi', '', 'primary')
    : action('next', state.editing ? 'Cập nhật' : 'Tiếp tục', '', 'primary');
  return `<div class="sheet-form assistant-flow worker-registration" data-worker-registration aria-busy="${busy}">
    ${(!recap || !state.viewing && !state.saved) ? `<div class="worker-progress"><span>Bước ${ordinal}/5</span>
      <progress value="${ordinal}" max="5" aria-label="Tiến độ đăng ký"></progress></div>` : ''}
    <div class="assistant-question"><span class="assistant-glyph">${icon(glyph)}</span>
      <div><h3 tabindex="-1" data-worker-question>${question}</h3></div></div>
    ${notice ? `<p class="assistant-note" role="status">${safe(notice)}</p>` : ''}
    <fieldset class="worker-registration-fields" ${busy ? 'disabled' : ''}><legend class="sr-only">${question}</legend>
      ${body}
      <p class="form-error" data-worker-feedback role="alert">${safe(feedback)}</p>
      ${state.stale ? action('reload', 'Tải lại hồ sơ để kiểm tra') : ''}
      <div class="worker-registration-actions">
        ${((!state.viewing && !state.saved && ordinal > 1) || state.editing) ? action('back', icon('chevronLeft') + ' Quay lại') : ''}
        ${confirm}
      </div>
    </fieldset>
  </div>`;
}
