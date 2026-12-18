import { icon } from '../components/icons.js';
import { jadeThumbnail } from '../components/jade-illustrations.js';
import { longDate, shiftDays, todayInVietnam } from '../domain/calendar.js';
import { activitySuggestions, templateDay } from '../domain/recruitment-assistant.js';
import { recruitmentAmount, recruitmentVnd } from '../domain/recruitment.js';
import { RADIUS_OPTIONS } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';
import { recruitmentBudget } from './recruitment.js';

const fields = {
  intro: ['Bạn cần tìm ai?', 'briefcase'],
  activity: ['Bạn cần người làm công việc gì?', 'briefcase'],
  people: ['Bạn cần tuyển bao nhiêu người?', 'people'],
  dates: ['Bạn cần người vào ngày nào?', 'calendar'],
  hours: ['Bạn cần các bạn làm từ mấy giờ đến mấy giờ?', 'clock'],
  pay: ['Bạn muốn trả bao nhiêu cho mỗi người?', 'coins'],
  place: ['Công việc diễn ra ở đâu?', 'pin'],
  requirements: ['Bạn có yêu cầu hoặc hướng dẫn gì thêm?', 'info'],
  preferences: ['Bạn muốn tìm người như thế nào?', 'people'],
};
const modeLabels = { manual: 'Chọn thủ công', auto: 'Tự động', favorites: 'Người yêu thích' };
const timingLabels = { planned: 'Lên lịch trước', instant: 'Cần người ngay' };
const payLabels = { hourly: 'Theo giờ', fixed: 'Theo công việc' };
const safe = value => html(String(value ?? ''));
const control = (id, title, extras = '', style = 'outline') =>
  '<button class="button ' + style + '" type="button" data-recruitment-action="' + id + '" ' + extras + '>' + title + '</button>';
const option = (id, title, current) =>
  '<option value="' + safe(id) + '"' + (String(id) === String(current) ? ' selected' : '') + '>' + safe(title) + '</option>';
const options = (labels, current) => Object.entries(labels).map(([id, title]) => option(id, title, current)).join('');
const input = (label, name, value, attrs = '') =>
  '<label class="field">' + label + '<input name="' + name + '" value="' + safe(value) + '" ' + attrs + '></label>';
const textarea = (label, name, value, limit, attributes = '') =>
  '<label class="field">' + label + '<textarea name="' + name + '" rows="3" maxlength="' + limit + '" ' +
  attributes + '>' + safe(value) + '</textarea></label>';
const alert = '<p class="form-error assistant-alert" data-recruitment-message role="alert"></p>';

export function assistantActivityOptions(catalogue, query, selected) {
  const matches = activitySuggestions(catalogue, query);
  const groups = new Map();
  for (const activity of matches) {
    if (!groups.has(activity.category)) groups.set(activity.category, []);
    groups.get(activity.category).push(activity);
  }
  return '<option value="">' + (matches.length ? 'Chọn hoạt động' : 'Không tìm thấy hoạt động') + '</option>' +
    [...groups].map(([name, activities]) => '<optgroup label="' + safe(name) + '">' +
      activities.map(item => option(item.code, item.label, selected)).join('') + '</optgroup>').join('');
}

function quickValue(name, value, label) {
  return control('assistant-quick', label, 'data-field="' + name + '" data-value="' + safe(value) + '"');
}

function dates(value, today) {
  const { draft, pattern, anchor } = value;
  if (pattern?.length && !anchor) {
    return '<div class="assistant-quick">' + quickValue('first_day', today, 'Hôm nay')
      + quickValue('first_day', shiftDays(today, 1), 'Ngày mai') + '</div>'
      + input('Chọn ngày khác', 'first_day', '', 'type="date" min="' + today + '"');
  }

  return '<div class="assistant-quick">' + quickValue('day-0', today, 'Hôm nay')
    + quickValue('day-0', shiftDays(today, 1), 'Ngày mai') + '</div>'
    + draft.slots.map((slot, i) => input(i ? 'Ngày của khung giờ ' + (i + 1) : 'Ngày làm đầu tiên',
      'day-' + i, slot.day, 'type="date" min="' + today + '"')).join('')
    + '<label class="field">Hình thức<select name="timing">' + options(timingLabels, draft.timing || 'planned') + '</select></label>';
}

function hours(value, today) {
  const { draft, templateOnly } = value;
  return '<p class="assistant-note">Giờ Việt Nam · Cùng một nhóm làm tất cả khung giờ.</p>'
    + (draft.duration_hint_minutes ? '<p class="assistant-note">Thời lượng bạn nêu: ' + safe(draft.duration_hint_minutes) + ' phút.</p>' : '')
    + draft.slots.map((slot, i) => '<fieldset class="assistant-slot"><legend>Khung giờ ' + (i + 1) + '</legend>'
      + '<div class="assistant-slot-head">' + (templateOnly
        ? input('Ngày thứ', 'day-' + i, Math.max(1, Math.round((Date.parse(slot.day) - Date.parse(templateDay)) / 86400000) + 1),
          'type="number" inputmode="numeric" min="1" max="2921940" step="1"')
        : draft.slots.length === 1 && slot.day
          ? '<p class="assistant-note assistant-slot-date">' + safe(longDate(slot.day)) + '</p>'
            + '<input type="hidden" name="day-' + i + '" value="' + safe(slot.day) + '">'
          : input('Ngày làm', 'day-' + i, slot.day, 'type="date" min="' + today + '"'))
      + (draft.slots.length > 1 ? control('assistant-remove-slot', icon('close'), 'aria-label="Bỏ khung giờ ' + (i + 1)
        + '" data-index="' + i + '"', 'outline assistant-square') : '') + '</div>'
      + '<div class="recruitment-pair">' + input('Bắt đầu', 'start-' + i, slot.start, 'type="time"')
      + input('Kết thúc', 'end-' + i, slot.end, 'type="time"') + '</div></fieldset>').join('')
    + '<p class="assistant-note">Chọn 00:00 để kết thúc vào nửa đêm.</p>'
    + control('assistant-add-slot', icon('plus') + ' Thêm khung giờ');
}

function answerFields(value, step, today) {
  const { draft, metadata } = value;
  if (step === 'intro') return textarea('Mô tả công việc', 'description', draft.description, 450,
    'placeholder="Ví dụ: Tôi cần 2 bạn phục vụ tối nay"') +
    control('voice', icon('mic') + ' Nhập bằng giọng nói');
  if (step === 'activity') return input('Tìm trong danh mục', 'query', '', 'type="search" data-assistant-filter autocomplete="off"')
    + '<label class="field">Hoạt động<select name="activity_code">' + assistantActivityOptions(metadata.catalogue, '', draft.activity_code)
    + '</select></label>' + control('assistant-interpret', 'Hiểu mô tả hoạt động', 'hidden data-assistant-interpret');
  if (step === 'people') return '<div class="assistant-quick">' + [1, 2, 3, 4].map(count => quickValue('headcount', count, String(count))).join('')
    + '</div>' + input('Số người', 'headcount', draft.headcount, 'inputmode="numeric" maxlength="10" autocomplete="off"');
  if (step === 'dates') return dates(value, today);
  if (step === 'hours') return hours(value, today);
  if (step === 'pay') return '<fieldset class="assistant-choice"><legend>Cách tính tiền công</legend>'
    + Object.entries(payLabels).map(([key, label]) => '<label><input name="pay_type" type="radio" value="' + key + '"'
      + (key === draft.pay_type ? ' checked' : '') + '> ' + label + '</label>').join('') + '</fieldset>'
    + input('Số tiền (₫)', 'pay_vnd_per_person', draft.pay_vnd_per_person, 'inputmode="numeric" maxlength="25" autocomplete="off"')
    + '<div data-recruitment-budget>' + recruitmentBudget(draft, { estimate: true }) + '</div>';
  if (step === 'place') return (metadata.locations.length ? '<label class="field">Địa điểm đã dùng<select data-assistant-location>'
    + '<option value="">Chọn địa điểm</option>' + metadata.locations.map((location, i) => option(i, location.alias, '')).join('')
    + '</select></label>' : '')
    + input('Địa chỉ làm việc', 'address', draft.address, 'maxlength="240" autocomplete="street-address"')
    + '<div class="assistant-location">' + control('assistant-gps', icon('pin') + ' Dùng vị trí hiện tại')
    + '<small data-assistant-gps-feedback role="status">' + (value.position ? 'Đã xác nhận vị trí làm việc.' : '') + '</small></div>'
    + '<details class="assistant-details"' + (draft.area || draft.address_alias ? ' open' : '') + '><summary>Khu vực và tên gợi nhớ</summary>'
    + input('Khu vực', 'area', draft.area, 'maxlength="120"') + input('Tên gợi nhớ', 'address_alias', draft.address_alias, 'maxlength="60"')
    + '</details>';
  if (step === 'requirements') return textarea('Yêu cầu bắt buộc', 'requirements', draft.requirements, 1000)
    + textarea('Hướng dẫn thêm', 'notes', draft.notes, 1000)
    + '<div class="assistant-quick">' + control('voice', icon('mic') + ' Đọc yêu cầu')
    + control('assistant-no-requirements', 'Không có yêu cầu') + '</div>';
  return '<label class="field">Cách tuyển<select name="selection_mode">' + options(modeLabels, draft.selection_mode || 'manual') + '</select></label>'
    + '<label class="field">Bán kính<select name="radius_m">' + RADIUS_OPTIONS.map(radius => option(radius, radius / 1000 + ' km', value.radius)).join('')
    + '</select></label>' + (value.templateOnly ? '<label class="field">Hình thức<select name="timing">'
      + options(timingLabels, draft.timing || 'planned') + '</select></label>' : '');
}

function answerSummary(value) {
  const { draft, metadata } = value;
  const label = metadata.catalogue.find(item => item.code === draft.activity_code)?.label;
  const rate = recruitmentAmount(draft.pay_vnd_per_person);
  return [
    ['activity', 'Hoạt động', label],
    ['people', 'Số người', draft.headcount ? draft.headcount + ' người' : ''],
    ['dates', 'Ngày làm', draft.slots[0]?.day && !value.templateOnly ? longDate(draft.slots[0].day) : ''],
    ['pay', 'Tiền công', rate ? recruitmentVnd(rate) + (draft.pay_type === 'hourly' ? '/giờ' : '/người') : ''],
    ['place', 'Nơi làm việc', draft.address],
  ].filter(([, , answer]) => answer);
}

export function renderAssistant(value, today = todayInVietnam()) {
  const { step, notice, original } = value;
  const analysing = Boolean(value.analysis);
  const [question, glyph] = fields[step];
  const previous = answerSummary(value).filter(([field]) => field !== step);
  const descriptionHint = step === 'intro'
    ? '<p class="assistant-note">Bạn có thể bỏ qua và trả lời từng câu hỏi. Nhập địa chỉ ở phần nơi làm việc.</p>' : '';
  return '<form class="sheet-form assistant-flow" data-recruitment-view="assistant" novalidate>'
    + '<div class="assistant-question' + (analysing ? ' is-waiting' : '') + '"><span class="assistant-glyph">' + icon(glyph) + '</span><div>'
    + '<h3 tabindex="-1" data-assistant-question>' + question + '</h3>'
    + (notice ? '<p class="assistant-note" role="status">' + safe(notice) + '</p>' : '') + '</div></div>'
    + (analysing ? '<p class="assistant-note" role="status" aria-live="polite">Đang đọc mô tả công việc…</p>'
      + control('assistant-skip', 'Trả lời từng câu hỏi') : answerFields(value, step, today) + descriptionHint + alert
      + '<div class="assistant-actions">'
      + (value.back.length || value.editing ? control('assistant-back', 'Quay lại') : '')
      + '<button class="button primary" type="submit">' + (step === 'intro' ? 'Tiếp tục với trợ lý' : value.editing ? 'Cập nhật' : 'Tiếp tục')
      + ' ' + icon('arrow') + '</button></div>')
    + (!analysing && previous.length ? '<details class="assistant-details assistant-answers"><summary>Thông tin đã có (' + previous.length
      + ')</summary><ul>' + previous.map(([key, title, answer]) => '<li><span>' + safe(title) + '<strong>' + safe(answer)
        + '</strong></span>' + control('assistant-edit', 'Sửa', 'data-field="' + key + '" aria-label="Sửa ' + safe(title.toLocaleLowerCase('vi-VN'))
          + '"', 'assistant-text-button') + '</li>').join('') + '</ul></details>' : '')
    + (!analysing && !value.templateOnly ? control('assistant-draft', 'Lưu bản nháp', '', 'assistant-text-button') : '')
    + (original ? '<details class="assistant-details"><summary>Mô tả ban đầu</summary><p>' + safe(original) + '</p></details>' : '')
    + '</form>';
}

const slotDay = (day, templateOnly) => templateOnly
  ? 'Ngày ' + (Math.round((Date.parse(day) - Date.parse(templateDay)) / 86400000) + 1) : longDate(day);

export function renderAssistantSummary(value) {
  const { draft, metadata, templateOnly, template, radius } = value;
  const label = metadata.catalogue.find(item => item.code === draft.activity_code)?.label ?? draft.activity;
  const rate = recruitmentAmount(draft.pay_vnd_per_person);
  const slots = '<ul class="assistant-times">' + draft.slots.map(({ day, start, end }) =>
    '<li>' + safe(slotDay(day, templateOnly)) + ' · <strong>' + safe(start) + ' – ' + safe(end) + '</strong></li>').join('') + '</ul>';
  const info = [
    ['activity', 'Công việc', 'briefcase', safe(label)],
    ['people', 'Số người', 'people', safe(draft.headcount) + ' người'],
    [templateOnly ? 'hours' : 'dates', 'Hình thức và ngày làm', 'calendar', safe(timingLabels[draft.timing]) + slots],
    ['place', 'Nơi làm việc', 'pin', [draft.address, draft.area, draft.address_alias].filter(Boolean).map(safe).join(' · ') +
      (value.position ? '<small class="assistant-note">Đã xác nhận vị trí</small>' : '')],
    ['pay', 'Tiền công', 'coins', rate ? recruitmentVnd(rate) + (draft.pay_type === 'hourly' ? '/giờ' : '/người') : ''],
    ['requirements', 'Yêu cầu và hướng dẫn', 'info',
      (draft.requirements ? '<span>' + safe(draft.requirements) + '</span>' : '<span>Không có yêu cầu bắt buộc</span>') +
      (draft.notes ? '<small>' + safe(draft.notes) + '</small>' : '')],
    ['preferences', 'Cách tuyển và bán kính', 'search', safe(modeLabels[draft.selection_mode] || modeLabels.manual)
      + ' · ' + safe(Number(radius) / 1000) + ' km'],
  ];
  return '<form class="sheet-form assistant-flow assistant-review" data-recruitment-view="assistant-summary">'
    + '<div class="assistant-question"><span class="assistant-glyph">' + icon('check') + '</span><div><h3 data-assistant-question tabindex="-1">'
    + (templateOnly ? 'Nhu cầu của bạn' : 'Kiểm tra trước khi tìm người') + '</h3>'
    + (!templateOnly ? '<p class="assistant-note">Bạn sẽ xem ứng viên và xác nhận riêng trước khi gửi lời mời.</p>' : '') + '</div></div>'
    + recruitmentBudget(draft) + '<ul class="assistant-summary">' + info.map(([key, title, glyph, body]) => '<li><span class="assistant-summary-icon">' + icon(glyph)
      + '</span><div><span class="assistant-summary-label">' + title + '</span><div class="assistant-summary-value">' + body + '</div></div>'
      + '<div>' + control('assistant-edit', 'Sửa', 'data-field="' + key + '" aria-label="Sửa ' + title.toLocaleLowerCase('vi-VN')
        + '"', 'assistant-text-button')
      + (key === 'dates' ? control('assistant-edit', 'Sửa giờ', 'data-field="hours"', 'assistant-text-button') : '')
      + '</div></li>').join('') + '</ul>'
    + alert + '<div class="assistant-actions assistant-review-actions">'
    + (templateOnly ? control('need-update', 'Lưu thay đổi', '', 'primary') :
      '<button class="button primary" type="submit">Xác nhận và tìm người ' + icon('arrow') + '</button>'
      + control('need-name', 'Lưu nhu cầu để dùng lại')
      + (template ? control('need-update', 'Cập nhật nhu cầu đã lưu', '', 'assistant-text-button') : ''))
    + '</div></form>';
}

export function renderNeedName(name, isRename) {
  return '<form class="sheet-form assistant-flow" data-recruitment-view="need-name">'
    + input('Tên nhu cầu', 'name', name, 'required maxlength="80" placeholder="Ví dụ: Phục vụ buổi tối" autocomplete="off"')
    + (isRename ? '' : '<p class="assistant-note">Bạn sẽ chọn ngày mới khi dùng lại nhu cầu này.</p>') + alert
    + '<div class="assistant-actions">' + control('need-back', 'Quay lại')
    + '<button class="button primary" type="submit">' + (isRename ? 'Đổi tên' : 'Lưu nhu cầu') + '</button></div></form>';
}

function needExcerpt(need) {
  const { pattern, headcount, pay_vnd_per_person, pay_type } = need.template;
  const times = pattern.slice(0, 2).map(({ start, end }) => safe(start) + ' – ' + safe(end)).join(' · ');
  const rate = recruitmentAmount(pay_vnd_per_person);
  return safe(headcount) + ' người · ' + times + (pattern.length > 2 ? ' (+' + (pattern.length - 2) + ')' : '')
    + '<br>' + (rate ? recruitmentVnd(rate) + (pay_type === 'hourly' ? '/giờ' : '/người') : '');
}

export function renderSavedNeeds(items, { home = false, more = false, error = false } = {}) {
  if (home && !items.length) return '';
  const subset = home ? items.slice(0, 3) : items;
  const action = (id, label, item, style = 'outline') => home
    ? '<button type="button" class="button ' + style + '" data-action="' + id + '" data-value="' + safe(item.id) + '">' + label + '</button>'
    : control(id, label, 'data-value="' + safe(item.id) + '"', style);
  return '<section class="assistant-saved" aria-label="Nhu cầu đã lưu"' + (home ? '' : ' data-recruitment-view="needs"') + '>'
    + (home ? '<div class="assistant-saved-heading"><h2>Nhu cầu đã lưu</h2><button class="button assistant-text-button"'
      + ' type="button" data-action="needs-open">Xem tất cả</button></div>' : '')
    + (subset.length ? subset.map(item => '<article class="assistant-need-card">'
      + (jadeThumbnail(undefined, item.activity) || '<span class="assistant-summary-icon">' + icon('briefcase') + '</span>')
      + '<div><h3>' + safe(item.name) + '</h3><p>' + needExcerpt(item) + '</p></div>'
      + '<div class="assistant-need-actions">' + action('need-reuse', 'Dùng lại', item)
      + (home ? '' : action('need-edit', 'Sửa nhu cầu', item, 'assistant-text-button')
        + action('need-rename', 'Đổi tên', item, 'assistant-text-button')
        + action('need-remove', 'Xóa', item, 'assistant-text-button')) + '</div></article>').join('')
      : '<p class="assistant-note">Bạn chưa có nhu cầu đã lưu.</p>')
    + (!home && more ? control('need-more', 'Xem thêm') : '') + (error ? alert : '') + '</section>';
}
