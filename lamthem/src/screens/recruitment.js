import { icon } from '../components/icons.js';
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
export function recruitmentReview(request, catalogue, progress) {
  const editable = request.state !== 'confirmed';
  const activity = catalogue.find(item => item.code === request.activity_code)?.label ?? request.activity;
  const place = [request.address, request.area, request.address_alias].filter(Boolean).map(html);
  const amount = recruitmentAmount(request.pay_vnd_per_person);
  const pay = amount ? `${recruitmentVnd(amount)}${request.pay_type === 'hourly' ? '/giờ' : '/người'}` : empty;
  const slotList = request.slots.map(({ day, start, end }) => `<li>${html(localDayLabel(day))} · ${html(start)} – ${html(end)}</li>`).join('');
  return `<form class="sheet-form recruitment-review" data-recruitment-view="review">
    ${editable ? '' : `<section data-recruitment-progress aria-live="polite">${invitationProgress(progress, request.id)}</section>`}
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
      <button class="button outline" type="button" data-recruitment-action="duplicate">Tuyển lại</button>
      <button class="button outline" type="button" data-recruitment-action="need-name">Lưu nhu cầu để dùng lại</button>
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
      <div class="assistant-history-actions"><button class="button outline" type="button" data-action="recruitment-open" data-value="${html(item.id)}">${item.state === 'confirmed' ? 'Xem chi tiết' : 'Tiếp tục'}</button>
      ${item.state === 'confirmed' ? `<button class="button assistant-text-button" type="button" data-action="recruitment-reuse" data-value="${html(item.id)}">Tuyển lại</button>` : ''}</div>
    </article>`).join('')}
    ${state.more ? `<button class="button outline" type="button" data-action="recruitment-more" ${state.loading ? 'disabled' : ''}>${state.loading ? 'Đang tải…' : 'Xem thêm'}</button>` : ''}
    ${state.error ? '<p class="form-error" role="alert">Không tải được thêm yêu cầu. Hãy thử lại.</p>' : ''}
  </div>`;
  return `<div class="recruitment-posted"><div class="assistant-posted-actions"><button class="button primary" type="button" data-action="recruitment-new">${icon('plus')} Tạo yêu cầu tuyển người</button>
    <button class="button outline" type="button" data-action="needs-open">Nhu cầu đã lưu</button></div>
    ${content}</div>`;
}
