import { icon } from '../components/icons.js';
import { todayInVietnam } from '../domain/calendar.js';
import {
  displayDuration, recruitmentAmount, recruitmentTotals, recruitmentVnd,
} from '../domain/recruitment.js';
import { escapeHtml as html } from '../utils/html.js';
import { invitationProgress } from './invitations.js';

const timingLabels = { instant: 'Cần người ngay', planned: 'Lên lịch trước' };
const payLabels = { hourly: 'Theo giờ', fixed: 'Trọn gói mỗi người' };
const modeLabels = { auto: 'Tự động', manual: 'Chọn thủ công', favorites: 'Người yêu thích' };
const empty = 'Chưa nhập';
const message = role => `<p data-recruitment-message class="${role === 'alert' ? 'form-error' : 'recruitment-note'}" role="${role}"></p>`;

const options = (labels, value) => Object.entries(labels).map(([key, label]) =>
  `<option value="${html(key)}"${key === value ? ' selected' : ''}>${html(label)}</option>`).join('');

function activityOptions(catalogue, selected) {
  const groups = new Map();
  for (const { category, code, label } of catalogue) {
    if (!groups.has(category)) groups.set(category, {});
    groups.get(category)[code] = label;
  }
  return [...groups].map(([category, entries]) =>
    `<optgroup label="${html(category)}">${options(entries, selected)}</optgroup>`).join('');
}

function input(label, name, value, attributes = '') {
  return `<label class="field">${label}<input name="${name}" value="${html(value)}" ${attributes}></label>`;
}

function textarea(label, name, value, limit, attrs = '', rows = 2) {
  return `<label class="field">${label}<textarea name="${name}" rows="${rows}" maxlength="${limit}" ${attrs}>${html(value)}</textarea></label>`;
}

function select(label, name, current, labels, placeholder) {
  return `<label class="field">${label}<select name="${name}">
    <option value="">${placeholder}</option>${options(labels, current)}</select></label>`;
}

function fieldGroup(title, glyph, content) {
  return `<section class="card recruitment-block">
    <h3>${icon(glyph)} ${title}</h3>${content}
  </section>`;
}

function slotRow(slot, index, removable) {
  return `<fieldset class="recruitment-slot" data-recruitment-slot>
    <legend>Khung giờ ${index + 1}</legend>
    <div class="recruitment-slot-top">
      ${input('Ngày làm', 'day-' + index, slot.day, `type="date" min="${todayInVietnam()}"`)}
      ${removable ? `<button class="icon-button" type="button" data-recruitment-action="remove-slot" data-index="${index}"
        aria-label="Bỏ khung giờ ${index + 1}">${icon('close')}</button>` : ''}
    </div>
    <div class="recruitment-pair">
      ${input('Bắt đầu', 'start-' + index, slot.start, 'type="time"')}
      ${input('Kết thúc', 'end-' + index, slot.end, 'type="time"')}
    </div>
  </fieldset>`;
}

export function recruitmentBudget(request, options) {
  const totals = recruitmentTotals(request, options);
  if (!totals) return '';
  return `<dl class="recruitment-budget">
    <div><dt>Thời lượng mỗi người</dt><dd>${displayDuration(totals.minutes)}${totals.estimated ? ' (tạm tính)' : ''}</dd></div>
    <div><dt>Mỗi người</dt><dd>${recruitmentVnd(totals.perPerson)}</dd></div>
    ${request.pay_type === 'fixed' ? `<div><dt>Tương đương</dt><dd>${recruitmentVnd(totals.hourlyEquivalent)}/giờ</dd></div>` : ''}
    <div class="recruitment-total"><dt>${totals.estimated ? 'Ngân sách tạm tính' : 'Tổng ngân sách'}</dt><dd>${recruitmentVnd(totals.total)}</dd></div>
  </dl>`;
}

export function recruitmentForm(request, { catalogue, locations }, { feedback = '' } = {}) {
  const money = request.pay_type === 'hourly' ? 'Mức lương (₫/giờ)' : 'Mức lương mỗi người (₫)';
  const choices = locations.map(({ alias }, index) => `<option value="${index}">${html(alias)}</option>`).join('');
  return `<form class="sheet-form recruitment-form" data-recruitment-view="edit" novalidate>
    <div class="recruitment-intro">
      ${textarea('Mô tả công việc cần người', 'description', request.description, 450, 'placeholder="Ví dụ: Cần 2 bạn phục vụ tối nay" aria-describedby="recruitment-assist-help"', 3)}
      <div class="recruitment-pair">
        <button class="button outline" type="button" data-recruitment-action="voice">${icon('mic')} Nhập giọng nói</button>
        <button class="button outline" type="button" data-recruitment-action="analyse">${icon('sparkles')} Gợi ý bằng AI</button>
      </div>
      <p class="recruitment-note" id="recruitment-assist-help">Khi dùng AI, phần mô tả được gửi đến OpenAI. Hãy điền địa chỉ riêng ở mục Nơi làm việc.</p>
      <p class="recruitment-note" data-recruitment-status role="status">${html(feedback)}</p>
    </div>
    ${fieldGroup('Công việc', 'briefcase', `
      <label class="field">Hoạt động
        <select name="activity_code"><option value="">Chọn hoạt động</option>${activityOptions(catalogue, request.activity_code)}</select>
      </label>
      <div class="recruitment-pair recruitment-mission-fields">
        ${input('Số người', 'headcount', request.headcount, 'inputmode="numeric" maxlength="10"')}
        ${select('Hình thức', 'timing', request.timing, timingLabels, 'Chọn')}
      </div>`)}
    ${fieldGroup('Thời gian làm việc', 'calendar', `
      <p class="recruitment-note">Cùng một nhóm làm tất cả các khung giờ. Giờ Việt Nam · 00:00 là cuối ngày khi giờ bắt đầu muộn hơn.</p>
      <p class="recruitment-note">Với yêu cầu cần người ngay kéo dài nhiều ngày, khung giờ đầu dùng chế độ sẵn sàng và các khung giờ sau dùng lịch làm việc.</p>
      ${request.slots.map((slot, index) => slotRow(slot, index, request.slots.length > 1)).join('')}
      <button class="button outline" type="button" data-recruitment-action="add-slot">
        ${icon('plus')} Thêm khung giờ
      </button>`)}
    ${fieldGroup('Nơi làm việc', 'pin', `
      ${choices ? `<label class="field">Địa điểm đã dùng<select data-recruitment-location><option value="">Chọn địa điểm</option>${choices}</select></label>` : ''}
      ${input('Địa chỉ làm việc', 'address', request.address, 'maxlength="240" autocomplete="off" aria-describedby="recruitment-location-help"')}
      <p class="recruitment-note" id="recruitment-location-help">Địa chỉ chính xác chỉ hiển thị cho bạn.</p>
      ${input('Khu vực (không bắt buộc)', 'area', request.area, 'maxlength="120" autocomplete="off"')}
      ${input('Tên gợi nhớ địa điểm (không bắt buộc)', 'address_alias', request.address_alias, 'maxlength="60" autocomplete="off"')}`)}
    ${fieldGroup('Tiền công', 'coins', `
      ${select('Cách tính lương', 'pay_type', request.pay_type, payLabels, 'Chọn cách tính lương')}
      ${input(`<span data-recruitment-pay-label>${money}</span>`, 'pay_vnd_per_person', request.pay_vnd_per_person,
        'maxlength="25" inputmode="numeric" autocomplete="off"')}
      <div data-recruitment-budget>${recruitmentBudget(request, { estimate: true })}</div>`)}
    ${fieldGroup('Yêu cầu thêm', 'info', `
      ${textarea('Yêu cầu bắt buộc (nếu có)', 'requirements', request.requirements, 1000)}
      ${textarea('Hướng dẫn thêm (không bắt buộc)', 'notes', request.notes, 1000)}`)}
    ${message('alert')}
    <div class="recruitment-pair recruitment-actions">
      <button class="button outline" type="button" data-recruitment-action="draft">Lưu bản nháp</button>
      <button class="button primary" type="submit">Xem lại yêu cầu ${icon('arrow')}</button>
    </div>
  </form>`;
}

const localDayLabel = day => day.split('-').reverse().join('/');

function detail(label, glyph, content, field, editable) {
  return `<li class="recruitment-detail">
    <span class="recruitment-glyph">${icon(glyph)}</span>
    <div><span class="recruitment-detail-label">${label}</span><div class="recruitment-detail-value">${content}</div></div>
    ${editable ? `<button class="button recruitment-edit-link" type="button" data-recruitment-action="edit"
      data-field="${field}" aria-label="Sửa ${label.toLocaleLowerCase('vi-VN')}">Sửa</button>` : ''}
  </li>`;
}

const value = text => html(text || empty);
export function recruitmentReview(request, catalogue, progress, estimates) {
  const editable = request.state !== 'confirmed';
  const activity = catalogue.find(item => item.code === request.activity_code)?.label ?? request.activity;
  const place = [request.address, request.area, request.address_alias].filter(Boolean).map(html);
  const amount = recruitmentAmount(request.pay_vnd_per_person);
  const pay = amount ? `${recruitmentVnd(amount)}${request.pay_type === 'hourly' ? '/giờ' : '/người'}` : empty;
  const slotList = request.slots.map(({ day, start, end }) => `<li>${html(localDayLabel(day))} · ${html(start)} – ${html(end)}</li>`).join('');
  return `<form class="sheet-form recruitment-review" data-recruitment-view="review">
    ${editable ? '' : `<section data-recruitment-progress>${invitationProgress(progress, estimates)}</section>`}
    <div class="sheet-callout recruitment-description">
      <strong>Mô tả của bạn</strong><p>${value(request.description)}</p>
      ${editable ? '<button class="button recruitment-edit-link" type="button" data-recruitment-action="edit" data-field="description" aria-label="Sửa mô tả">Sửa</button>' : ''}
    </div>
    <ul class="card recruitment-summary" aria-label="Chi tiết công việc">
      ${detail('Hoạt động', 'briefcase', value(activity), 'activity_code', editable)}
      ${detail('Số người', 'people', `${html(request.headcount)} người`, 'headcount', editable)}
      ${detail('Thời gian', 'calendar', `${value(timingLabels[request.timing])}<ul>${slotList}</ul>`, 'timing', editable)}
      ${detail('Nơi làm việc', 'pin', place.join('<br>'), 'address', editable)}
      ${detail('Tiền công', 'coins', `${pay} · ${value(payLabels[request.pay_type])}`, 'pay_type', editable)}
      ${detail('Yêu cầu bắt buộc', 'check', request.requirements ? html(request.requirements) : 'Không có', 'requirements', editable)}
      ${detail('Hướng dẫn thêm', 'info', request.notes ? html(request.notes) : 'Không có', 'notes', editable)}
    </ul>
    ${recruitmentBudget(request)}
    ${editable ? `<label class="field card recruitment-mode">Cách chọn người (không bắt buộc)
      <select name="selection_mode"><option value="">Chọn sau</option>${options(modeLabels, request.selection_mode)}</select>
    </label>
    <p class="recruitment-note">Xác nhận chỉ lưu yêu cầu riêng tư. Hệ thống chưa tìm người hoặc gửi lời mời.</p>
    ${message('alert')}
    <div class="recruitment-pair recruitment-actions">
      <button class="button outline" type="button" data-recruitment-action="edit">Quay lại sửa</button>
      <button class="button primary" type="submit">Xác nhận yêu cầu</button>
    </div>` : `<button class="button primary" type="button" data-recruitment-action="matching"
      ${progress?.state === 'filled' || progress?.state === 'stopped' ? 'hidden' : ''}>
      ${progress?.state === 'recruiting' ? 'Tiếp tục tuyển người' : 'Tìm người phù hợp'}</button>
    <div class="recruitment-pair recruitment-actions">
      <button class="button outline" type="button" data-recruitment-action="duplicate">Dùng lại yêu cầu</button>
      <button class="button primary" type="button" data-recruitment-action="done">Đóng</button>
    </div>`}
  </form>`;
}

export function recruitmentVoice(status, supported) {
  const labels = {
    idle: 'Bắt đầu ghi âm',
    requesting: 'Đang chờ quyền mic…',
    recording: 'Dừng ghi âm',
    recorded: 'Gửi để chép lời',
    sending: 'Đang chép lời…',
  };
  return `<section class="sheet-form recruitment-voice" data-recruitment-view="voice">
    <div class="sheet-callout">${icon('mic')} Ghi tối đa 30 giây</div>
    <p class="recruitment-note">${supported ? 'Bản ghi chỉ được gửi đến OpenAI khi bạn chọn gửi. Hãy đọc nội dung công việc, tránh đọc địa chỉ hay thông tin riêng.' : 'Thiết bị này chưa hỗ trợ ghi âm. Bạn vẫn có thể nhập bằng chữ.'}</p>
    ${message('alert')}
    <div class="recruitment-pair">
      <button class="button outline" type="button" data-recruitment-action="back-text">Nhập bằng chữ</button>
      ${supported ? `<button class="button primary" type="button" data-recruitment-action="voice-${status}" ${['requesting', 'sending'].includes(status) ? 'disabled' : ''}>${labels[status]}</button>` : ''}
    </div>
  </section>`;
}

export function renderRecruitmentList(state) {
  const when = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
  let content = '<p class="card account-empty">Bạn chưa lưu yêu cầu tuyển người.</p>';
  if (state.error) content = `<div class="card recruitment-block">
    <p role="alert">Không thể tải yêu cầu tuyển người.</p>
    <button class="button outline" type="button" data-action="recruitment-retry">Thử lại</button>
  </div>`;
  if (state.loading && !state.items.length) content = '<p class="card account-empty" role="status">Đang tải yêu cầu…</p>';
  if (state.items.length) content = `<div class="recruitment-requests">
    ${state.items.map(item => `<article class="card recruitment-list-item">
      <span class="recruitment-glyph">${icon('briefcase')}</span>
      <div><h2>${value(item.activity || 'Yêu cầu tuyển người')}</h2>
        <p>${item.headcount ? `${html(item.headcount)} người · ` : ''}${html(when.format(new Date(item.updated_at)))}</p>
        <span class="badge">${item.state === 'confirmed' ? 'Đã lưu riêng tư' : 'Bản nháp'}</span>
      </div>
      <button class="button outline" type="button" data-action="recruitment-open" data-value="${html(item.id)}">${item.state === 'confirmed' ? 'Xem chi tiết' : 'Tiếp tục'}</button>
    </article>`).join('')}
    ${state.more ? `<button class="button outline" type="button" data-action="recruitment-more" ${state.loading ? 'disabled' : ''}>${state.loading ? 'Đang tải…' : 'Xem thêm'}</button>` : ''}
    ${state.error ? '<p class="form-error" role="alert">Không tải được thêm yêu cầu. Hãy thử lại.</p>' : ''}
  </div>`;
  return `<div class="recruitment-posted"><button class="button primary" type="button" data-action="recruitment-new">${icon('plus')} Tạo yêu cầu tuyển người</button>
    ${content}</div>`;
}
