import { icon } from '../components/icons.js';
import { jadeThumbnail } from '../components/jade-illustrations.js';
import { isDay, longDate, shiftDays, todayInVietnam } from '../domain/calendar.js';
import { activitySuggestions, hourAnswerTarget, quickActivities, quickHours, standardHoursForDay, templateDay } from '../domain/recruitment-assistant.js';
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

const activityIcons = {
  restaurant_service: 'utensils', barista: 'cup', kitchen_help: 'chef', home_cleaning: 'sparkles',
  loading: 'box', sales: 'bag',
};
const categoryIcons = {
  'Ăn uống': 'utensils', 'Việc nhà': 'home', 'Sự kiện': 'people', 'Bán hàng': 'bag',
  'Bốc xếp': 'box', 'Giao hàng': 'box',
};
const activitySources = { habit: 'Bạn thường tuyển', popular: 'Được tuyển nhiều', initial: 'Gợi ý ban đầu' };
const hourSources = { habit: 'Giờ bạn đã dùng', popular: 'Giờ thường được chọn' };
const glyphFor = item => activityIcons[item.code] ?? categoryIcons[item.category] ?? 'briefcase';

function quickChoice(field, value, label, glyph, caption = '', attributes = '') {
  return control('assistant-pick', '<span class="assistant-option-glyph">' + icon(glyph) + '</span>'
    + '<span class="assistant-option-label">' + safe(label) + (caption ? '<small>' + safe(caption) + '</small>' : '') + '</span>',
  'data-field="' + field + '" data-value="' + safe(value) + '" ' + attributes, 'outline assistant-option');
}

const quickGrid = (choices, label, extra = '') => '<div class="assistant-options ' + extra + '" role="group" aria-label="' + label + '">'
  + choices.join('') + '</div>';
const detailsButton = (title, glyph) => control('assistant-detail', icon(glyph) + ' ' + title, '', 'outline assistant-secondary');
const quickBack = () => control('assistant-main', 'Quay về gợi ý', '', 'assistant-text-button');
const answer = (content, confirm = false) => ({ content, confirm });

const groupsPerPage = 4;
export function assistantActivityResults(value) {
  const catalogue = activitySuggestions(value.metadata.catalogue, value.activityQuery ?? '');
  const groups = new Map();
  for (const item of catalogue) {
    if (item.code === value.suggestedActivity?.code) continue;
    const label = item.category || 'Hoạt động khác';
    const key = item.category_code || label;
    if (!groups.has(key)) groups.set(key, { label, items: [] });
    groups.get(key).items.push(item);
  }

  const visible = (value.activityPages ?? 1) * groupsPerPage;
  const sections = [...groups.values()].slice(0, visible).map(group =>
    '<section class="assistant-catalogue-group"><h4>' + safe(group.label) + '</h4><div class="assistant-catalogue-rows">'
    + group.items.map(item => quickChoice('activity_code', item.code, item.label, glyphFor(item))).join('')
    + '</div></section>').join('');
  return '<div class="assistant-search-list">'
    + (sections || '<p class="assistant-note">Không tìm thấy hoạt động phù hợp.</p>')
    + (groups.size > visible ? control('assistant-more-activities', 'Xem thêm', '', 'outline assistant-secondary') : '')
    + '</div>';
}

export function shouldInterpretActivity(value) {
  return Boolean(value.activityQuery?.trim() && !value.suggestedActivity &&
    !activitySuggestions(value.metadata.catalogue, value.activityQuery).length);
}

function activityAnswer(value) {
  if (value.detail) {
    return answer(input('Tìm trong danh mục', 'query', value.activityQuery, 'type="search" data-assistant-filter maxlength="450" autocomplete="off"')
      + (value.suggestedActivity ? '<div data-suggested-activity>' + quickChoice('activity_code', value.suggestedActivity.code,
        value.suggestedActivity.label, glyphFor(value.suggestedActivity), 'Gợi ý từ mô tả') + '</div>' : '')
      + '<div data-assistant-activity-results>' + assistantActivityResults(value) + '</div>'
      + control('assistant-interpret', icon('sparkles') + ' Phân tích mô tả',
        'data-assistant-interpret' + (shouldInterpretActivity(value) ? '' : ' hidden'))
      + quickBack());
  }
  const choices = quickActivities(value.metadata.catalogue, value.suggestions);
  const sources = new Set(choices.map(item => item.source));
  return answer((sources.size === 1 ? '<p class="assistant-option-heading">' + activitySources[choices[0].source] + '</p>' : '')
    + quickGrid(choices.map(item => quickChoice('activity_code', item.code, item.label, glyphFor(item),
      sources.size > 1 ? activitySources[item.source] : '')), 'Chọn hoạt động')
    + detailsButton('Tìm công việc khác', 'search'));
}

function dateAnswer(value, today) {
  const { draft, pattern, anchor } = value;
  const awaitingAnchor = pattern?.length && !anchor;
  const needsIndividualDays = !awaitingAnchor && draft.slots.length > 1 && draft.slots.some(slot => !slot.day);
  if (!value.detail && !needsIndividualDays) {
    return answer(quickGrid([
      quickChoice('first_day', today, 'Hôm nay', 'calendar'),
      quickChoice('first_day', shiftDays(today, 1), 'Ngày mai', 'calendar'),
    ], 'Chọn ngày làm') + detailsButton('Chọn ngày khác', 'calendar'));
  }
  const dateFields = awaitingAnchor
    ? input('Chọn ngày khác', 'first_day', '', 'type="date" min="' + today + '"')
    : draft.slots.map((slot, i) => input(i ? 'Ngày của khung giờ ' + (i + 1) : 'Ngày làm đầu tiên',
      'day-' + i, slot.day, 'type="date" min="' + today + '"')).join('');
  return answer(dateFields + (awaitingAnchor ? '' : '<label class="field">Hình thức<select name="timing">'
    + options(timingLabels, draft.timing || 'planned') + '</select></label>') + (needsIndividualDays ? '' : quickBack()), true);
}

function hourFields(value, today) {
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

const hourPeriods = {
  morning: ['Buổi sáng', 'sunrise'],
  afternoon: ['Buổi chiều', 'sun'],
  evening: ['Buổi tối', 'moon'],
};
const hourStatus = { undated: 'Cần chọn ngày', started: 'Đã bắt đầu', past: 'Đã qua' };

function hourAnswer(value, today) {
  const { draft, templateOnly } = value;
  const { index, now } = hourAnswerTarget(draft, { template: templateOnly });
  const slot = draft.slots[index] ?? {};
  const indexAttribute = 'data-hour-index="' + index + '"';
  const dateLabel = isDay(slot.day) ? slotDay(slot.day, templateOnly) : 'Chưa chọn ngày';
  const heading = (draft.slots.length > 1 ? 'Khung giờ ' + (index + 1) + ' · ' : '') + dateLabel;
  if (value.detail) {
    const history = quickHours({ ...draft, slots: [slot] }, value.suggestions, { editing: true, now });
    const glyph = time => time < '12:00' ? 'sunrise' : time < '17:00' ? 'sun' : 'moon';
    const related = history.length ? '<p class="assistant-option-heading">' + safe(heading) + '</p>'
      + quickGrid(history.map(({ start, end, source }) => quickChoice('hours', start + '/' + end, start + ' – ' + end,
        glyph(start), hourSources[source], indexAttribute)), 'Gợi ý giờ làm') : '';
    return answer(related + hourFields(value, today) + quickBack(), true);
  }

  const options = standardHoursForDay(slot.day, now);
  const refreshAt = templateOnly ? Infinity : Math.min(...options.map(item => item.refreshAt ?? Infinity));
  const cards = options.map(({ period, start, end, state }) => {
    const [label, glyph] = hourPeriods[period];
    const status = hourStatus[state];
    return quickChoice('standard-hours', start + '/' + end, label, glyph, start + ' – ' + end + (status ? ' · ' + status : ''),
      indexAttribute + (status ? ' disabled' : ''));
  });
  const entered = slot.start || slot.end ? '<p class="assistant-note">Giờ đã nhập <strong>'
    + safe(slot.start || '…') + ' – ' + safe(slot.end || '…') + '</strong></p>' : '';
  return answer('<p class="assistant-option-heading">' + safe(heading) + '</p>' + entered
    + '<div class="assistant-options assistant-options-stack assistant-standard-hours" role="group" aria-label="Khung giờ tiêu chuẩn"'
    + (Number.isFinite(refreshAt) ? ' data-hour-refresh="' + refreshAt + '"' : '') + '>' + cards.join('') + '</div>'
    + detailsButton('Chọn giờ khác hoặc thêm ngày', 'clock'));
}

function payAnswer(value) {
  const { draft } = value;
  const choosingMode = !draft.pay_type || value.payChoosingMode;
  const modes = quickGrid(Object.entries(payLabels).map(([key, label]) =>
    quickChoice('pay_type', key, label, key === 'hourly' ? 'clock' : 'coins')), 'Cách tính tiền công');
  const rates = (value.suggestions?.rates ?? []).filter(({ type, amount }) => payLabels[type] && recruitmentAmount(amount)
    && (choosingMode || type === draft.pay_type)).slice(0, 3);
  const previous = rates.length ? '<p class="assistant-option-heading">Mức bạn đã dùng</p>'
    + quickGrid(rates.map(({ type, amount }) => quickChoice('rate', type + '/' + amount, recruitmentVnd(recruitmentAmount(amount)),
      'coins', payLabels[type])), 'Mức tiền công đã dùng') : '';
  if (choosingMode) return answer(modes + previous);
  const mode = '<div class="assistant-pay-mode"><span>' + safe(payLabels[draft.pay_type]) + '</span>'
    + control('assistant-pay-options', 'Đổi cách tính', '', 'assistant-text-button') + '</div>';
  if (!value.detail && rates.length) return answer(mode + previous + detailsButton('Nhập mức khác', 'coins'));
  const amountLabel = draft.pay_type === 'hourly' ? 'Số tiền mỗi giờ (₫)' : 'Số tiền mỗi người (₫)';
  return answer(mode + previous + '<input type="hidden" name="pay_type" value="' + safe(draft.pay_type) + '">'
    + input(amountLabel, 'pay_vnd_per_person', draft.pay_vnd_per_person, 'inputmode="numeric" maxlength="25" autocomplete="off"')
    + '<div data-recruitment-budget>' + recruitmentBudget(draft, { estimate: true }) + '</div>', true);
}

function placeAnswer(value) {
  const { draft, metadata } = value;
  const recent = metadata.locations.slice(0, 3).map((location, index) =>
    quickChoice('location', index, location.alias || location.address, 'pin', location.alias ? location.address : ''));
  const gps = control('assistant-gps', icon('pin') + ' Vị trí hiện tại', '', 'outline assistant-secondary');
  if (!value.detail) return answer(gps + (recent.length ? '<p class="assistant-option-heading">Nơi bạn đã dùng</p>'
    + quickGrid(recent, 'Nơi làm việc đã dùng', 'assistant-options-stack') : '') + detailsButton('Địa chỉ khác', 'plus'));
  const locations = metadata.locations.length > 3 ? '<details class="assistant-details"><summary>Các địa điểm đã lưu</summary>'
    + quickGrid(metadata.locations.map((location, index) => quickChoice('location', index, location.alias || location.address,
      'pin', location.alias ? location.address : '')), 'Địa điểm đã lưu', 'assistant-options-stack') + '</details>' : '';
  return answer(input('Địa chỉ làm việc', 'address', draft.address, 'maxlength="240" autocomplete="street-address"')
    + '<div class="assistant-location">' + gps
    + '<small data-assistant-gps-feedback role="status">' + (value.position ? 'Đã xác nhận vị trí làm việc.' : '') + '</small></div>'
    + '<details class="assistant-details"' + (draft.area || draft.address_alias ? ' open' : '') + '><summary>Khu vực và tên gợi nhớ</summary>'
    + input('Khu vực', 'area', draft.area, 'maxlength="120"') + input('Tên gợi nhớ', 'address_alias', draft.address_alias, 'maxlength="60"')
    + '</details>' + locations + quickBack(), true);
}

function requirementAnswer(value) {
  const { draft } = value;
  if (value.detail) return answer(textarea('Yêu cầu bắt buộc', 'requirements', draft.requirements, 1000)
    + textarea('Hướng dẫn thêm', 'notes', draft.notes, 1000)
    + control('voice', icon('mic') + ' Đọc yêu cầu') + quickBack(), true);
  const previous = (value.suggestions?.criteria ?? []).slice(0, 2);
  return answer(quickGrid([quickChoice('no-requirements', '', 'Không có yêu cầu đặc biệt', 'check')], 'Yêu cầu công việc',
    'assistant-options-stack') + (previous.length ? '<p class="assistant-option-heading">Yêu cầu bạn đã dùng</p>'
    + quickGrid(previous.map((item, index) => quickChoice('criteria', index, item.requirements || item.notes, 'list')),
      'Yêu cầu đã dùng', 'assistant-options-stack assistant-options-excerpts') : '') + detailsButton('Yêu cầu khác', 'plus'));
}

function answerFields(value, step, today) {
  const { draft } = value;
  if (step === 'intro') return answer(textarea('Mô tả công việc', 'description', draft.description, 450,
    'placeholder="Ví dụ: Tôi cần 2 bạn phục vụ tối nay"') + control('voice', icon('mic') + ' Nhập bằng giọng nói'), true);
  if (step === 'activity') return activityAnswer(value);
  if (step === 'people') return value.detail
    ? answer(input('Số người', 'headcount', draft.headcount, 'inputmode="numeric" maxlength="10" autocomplete="off"') + quickBack(), true)
    : answer(quickGrid([1, 2, 3, 4].map(count => quickChoice('headcount', count, count + ' người', count === 1 ? 'person' : 'people')),
      'Số người cần tuyển') + detailsButton('Số người khác', 'plus'));
  if (step === 'dates') return dateAnswer(value, today);
  if (step === 'hours') return hourAnswer(value, today);
  if (step === 'pay') return payAnswer(value);
  if (step === 'place') return placeAnswer(value);
  if (step === 'requirements') return requirementAnswer(value);
  return answer('<label class="field">Cách tuyển<select name="selection_mode">' + options(modeLabels, draft.selection_mode || 'manual') + '</select></label>'
    + '<label class="field">Bán kính<select name="radius_m">' + RADIUS_OPTIONS.map(radius => option(radius, radius / 1000 + ' km', value.radius)).join('')
    + '</select></label>' + (value.templateOnly ? '<label class="field">Hình thức<select name="timing">'
      + options(timingLabels, draft.timing || 'planned') + '</select></label>' : ''), true);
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
  const response = analysing ? null : answerFields(value, step, today);
  const [question, glyph] = fields[step];
  const previous = answerSummary(value).filter(([field]) => field !== step);
  const canGoBack = value.back.length || value.editing;
  const back = style => control('assistant-back', icon('chevronLeft') + ' Quay lại', '', style);
  const save = value.templateOnly ? '' : control('assistant-draft', 'Lưu bản nháp', '', 'assistant-text-button');
  const descriptionHint = step === 'intro'
    ? '<p class="assistant-note">Bạn có thể bỏ qua và trả lời từng câu hỏi. Nhập địa chỉ ở phần nơi làm việc.</p>' : '';
  return '<form class="sheet-form assistant-flow" data-recruitment-view="assistant" novalidate>'
    + '<div class="assistant-question' + (analysing ? ' is-waiting' : '') + '"><span class="assistant-glyph">' + icon(glyph) + '</span><div>'
    + '<h3 tabindex="-1" data-assistant-question>' + question + '</h3>'
    + (notice ? '<p class="assistant-note" role="status">' + safe(notice) + '</p>' : '') + '</div></div>'
    + (analysing ? '<p class="assistant-note" role="status" aria-live="polite">Đang đọc mô tả công việc…</p>'
      + control('assistant-skip', value.activityAnalysis ? 'Quay lại danh mục' : 'Trả lời từng câu hỏi') : response.content + descriptionHint + alert
      + (response.confirm ? '<div class="assistant-actions">' + (canGoBack ? back('outline') : '')
        + '<button class="button primary" type="submit">'
        + (step === 'intro' ? 'Tiếp tục với trợ lý' : value.editing ? 'Cập nhật' : 'Tiếp tục') + ' ' + icon('arrow') + '</button>'
        + '</div>' : '')
      + (save || canGoBack && !response.confirm ? '<div class="assistant-utilities">'
        + (!response.confirm && canGoBack ? back('assistant-text-button') : '') + save + '</div>' : ''))
    + (!analysing && previous.length ? '<details class="assistant-details assistant-answers"><summary>Thông tin đã có (' + previous.length
      + ')</summary><ul>' + previous.map(([key, title, answer]) => '<li><span>' + safe(title) + '<strong>' + safe(answer)
        + '</strong></span>' + control('assistant-edit', 'Sửa', 'data-field="' + key + '" aria-label="Sửa ' + safe(title.toLocaleLowerCase('vi-VN'))
          + '"', 'assistant-text-button') + '</li>').join('') + '</ul></details>' : '')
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
