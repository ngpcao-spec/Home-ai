import { icon } from '../components/icons.js';
import { TIME_ZONE, timeInVietnam } from '../domain/calendar.js';
import { recruitmentVnd } from '../domain/recruitment.js';
import { escapeHtml as html } from '../utils/html.js';

const day = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, dateStyle: 'short' });
const distance = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const stateLabels = {
  open: 'Đang chờ phản hồi', accepted: 'Đã nhận', refused: 'Đã từ chối',
  closed: 'Lời mời đã đóng', expired: 'Lời mời đã hết hạn',
};
export const invitationMessages = {
  full: 'Đã đủ người. Chỗ này không còn trống.',
  closed: 'Lời mời này không còn nhận phản hồi.',
  expired: 'Lời mời đã hết hạn.',
  refused: 'Đã từ chối lời mời.',
  accepted: 'Đã xác nhận. Tất cả khung giờ đã được giữ trong lịch của bạn.',
  ineligible: 'Bạn hiện không còn đáp ứng điều kiện của công việc này. Hãy kiểm tra hoạt động, mức lương và lịch rảnh.',
  slot_conflict: 'Công việc trùng với một khung giờ bạn đã nhận. Lịch của bạn vẫn giữ nguyên.',
  terms_changed: 'Điều kiện công việc đã thay đổi. Lời mời này không thể xác nhận.',
  selection_changed: 'Một số ứng viên đã thay đổi hoặc đã được mời. Hãy tìm lại và kiểm tra lựa chọn trước khi gửi.',
  wave_open: 'Đang chờ phản hồi cho lượt lời mời hiện tại. Bạn có thể gửi lượt tiếp theo sau khi lượt này kết thúc.',
  empty: 'Không còn ứng viên phù hợp chưa được mời.',
  stopped: 'Yêu cầu này đã dừng tuyển.',
};

function stamp(date) {
  return day.format(new Date(date)) + ' · ' + timeInVietnam(new Date(date));
}

function slotLine(slot) {
  const starts = new Date(slot.start);
  const ends = new Date(slot.end);
  const end = day.format(starts) === day.format(ends) ? timeInVietnam(ends) : '24:00';
  return day.format(starts) + ' · ' + timeInVietnam(starts) + ' – ' + end;
}

function slotList(slots, format = slotLine) {
  return '<ul class="invitation-slots">' + slots.map(slot => '<li>' + html(format(slot)) + '</li>').join('') + '</ul>';
}

function info(glyph, title, content) {
  return '<div class="invitation-info">' + icon(glyph) + '<div><span>' + title + '</span><div>' + content + '</div></div></div>';
}

function button(action, text, { value = '', style = 'outline', disabled = false, matching = false } = {}) {
  return '<button type="button" class="button ' + style + '" data-' + (matching ? 'match-' : '') + 'action="' + action
    + '" data-value="' + html(value) + '"' + (disabled ? ' disabled' : '') + '>' + text + '</button>';
}

function badge(state) {
  return '<span class="badge invitation-status" data-state="' + html(state) + '">' + html(stateLabels[state] ?? '') + '</span>';
}

export function invitationConfirmation(state) {
  const selection = state.confirmation;
  const request = state.request;
  return '<section class="sheet-form" data-recruitment-view="matching"><div class="sheet-callout invitation-heading"><strong>'
    + html(state.result?.activity || state.activity) + '</strong><span>Cần ' + html(request.headcount)
    + ' người · Gửi lời mời cho ' + html(selection.count) + ' người đã chọn</span></div>'
    + '<div class="card invitation-facts">'
    + info('calendar', 'Ngày và giờ làm', slotList(request.slots,
      slot => day.format(new Date(slot.day + 'T12:00:00+07:00')) + ' · ' + slot.start + ' – ' + slot.end))
    + info('pin', 'Khu vực', html(request.area || 'Nha Trang'))
    + info('coins', 'Tiền công mỗi người', recruitmentVnd(request.totals.per_person_vnd))
    + info('coins', 'Ngân sách cả đội', recruitmentVnd(request.totals.budget_vnd))
    + '</div><p class="recruitment-note">Lời mời được gửi riêng. Chỗ làm được giữ sau khi người nhận đồng ý và hệ thống xác nhận.</p>'
    + '<p class="form-error" role="alert">' + html(state.error || '') + '</p><div class="recruitment-pair">'
    + button('back-confirmation', 'Quay lại', { matching: true, disabled: state.busy })
    + button('send-wave', state.busy ? 'Đang gửi…' : 'Gửi lời mời', { matching: true, style: 'primary', disabled: state.busy })
    + '</div></section>';
}

export function invitationProgress(progress) {
  if (!progress) return '<p class="recruitment-note" role="status">Đang tải tiến độ tuyển người…</p>';
  if (progress.error) return '<p class="form-error" role="alert">Chưa tải được tiến độ tuyển người.</p>'
    + '<button class="button outline" type="button" data-recruitment-action="refresh-progress">Thử lại</button>';
  if (progress.state === 'ready') return '<p class="sheet-callout">' + icon('check') + ' Đã lưu riêng tư · Chưa tìm người</p>';
  const title = progress.state === 'filled' ? 'Đã tuyển đủ người'
    : progress.state === 'stopped' ? 'Đã dừng tuyển' : 'Đang tuyển người';
  const confirmed = progress.invitations.filter(item => item.state === 'accepted');
  const others = progress.invitations.filter(item => item.state !== 'accepted');
  const avatar = item => /^https:\/\/lh[3-6]\.googleusercontent\.com\/[^\s]+$/.test(item.avatar ?? '')
    ? '<img src="' + html(item.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : icon('person');
  const rows = items => '<ul class="invitation-people">' + items.map(item => '<li><span class="invitation-avatar">'
    + avatar(item) + '</span><strong>' + html(item.name || 'Thành viên Làm Thêm') + '</strong>' + badge(item.state) + '</li>').join('') + '</ul>';
  return '<div class="invitation-progress">'
    + '<section class="invitation-progress-card"><h2>' + title + '</h2>'
    + '<div class="invitation-meter"><svg viewBox="0 0 124 124" aria-hidden="true">'
    + '<circle cx="62" cy="62" r="57"></circle><circle cx="62" cy="62" r="57" pathLength="100" stroke-dasharray="'
    + Math.min(100, Math.round(progress.confirmed / progress.headcount * 100)) + ' 100"></circle></svg>'
    + '<div><strong>' + progress.confirmed + '/' + progress.headcount + '</strong><span>Đã xác nhận</span></div></div>'
    + '<p>Còn ' + progress.remaining + ' chỗ</p></section>'
    + '<section class="card invitation-facts"><h3>Đội đã xác nhận</h3>'
    + (confirmed.length ? rows(confirmed) : '<p>Chưa có người xác nhận.</p>') + '</section>'
    + '<section class="card invitation-facts"><h3>Lời mời</h3><p>' + progress.pending + ' đang chờ · ' + progress.refused + ' đã từ chối</p>'
    + (others.length ? rows(others) : '') + '</section>'
    + '<div class="recruitment-pair"><button class="button outline" type="button" data-recruitment-action="refresh-progress">Cập nhật</button>'
    + (progress.state === 'recruiting'
      ? '<button class="button outline" type="button" data-recruitment-action="stop-recruiting">Dừng tuyển</button>' : '')
    + '</div></div>';
}

export function invitationList(state, accepted) {
  if (state.loading && !state.ready) return '<p role="status">Đang tải công việc…</p>';
  if (state.error && !state.ready) return '<p role="alert">Chưa tải được công việc.</p>' + button('invitation-refresh', 'Thử lại');
  const cards = state.items.map(invitation => '<article class="card invitation-card"><div class="invitation-card-heading">'
    + '<span class="invitation-symbol">' + icon('briefcase') + '</span><div><h2>' + html(invitation.activity) + '</h2>'
    + '<p>' + html(invitation.requester || 'Thành viên Làm Thêm') + '</p></div>' + badge(invitation.state) + '</div>'
    + '<p>' + html(slotLine(invitation.slots[0])) + (invitation.slots.length > 1 ? ' · ' + invitation.slots.length + ' khung giờ' : '') + '</p>'
    + '<p class="invite-price">' + recruitmentVnd(invitation.individual_vnd) + '</p>'
    + button('invitation-open', accepted ? 'Xem chi tiết' : 'Xem lời mời',
      { value: invitation.id, style: invitation.state === 'open' ? 'primary' : 'outline' }) + '</article>');
  return cards.length ? '<div class="jobs-grid">' + cards.join('') + '</div>'
    + (state.error ? '<p role="alert">Chưa tải được thêm công việc.</p>' : '')
    + (state.next ? button('invitation-more', state.loading ? 'Đang tải…' : 'Xem thêm', { disabled: state.loading }) : '')
    : '<p class="card account-empty">' + (accepted ? 'Bạn chưa nhận công việc nào.' : 'Bạn chưa có lời mời nào.') + '</p>';
}

export function invitationDetail(invitation, { message = '', uncertain = false, busy = false } = {}) {
  const open = invitation.state === 'open';
  const approximate = invitation.distance_m === 0 ? 'Dưới 0,5 km đường chim bay'
    : 'Khoảng ' + distance.format(invitation.distance_m / 1000) + ' km đường chim bay';
  const pay = recruitmentVnd(invitation.pay_vnd) + (invitation.pay_type === 'hourly' ? '/giờ' : '/người cho cả công việc');
  return '<section class="sheet-form" data-invitation-detail="' + html(invitation.id) + '">'
    + '<div class="sheet-callout invitation-heading"><span class="invitation-symbol">' + icon('briefcase') + '</span><div><strong>'
    + html(invitation.activity) + '</strong><span>' + html(invitation.requester || 'Thành viên Làm Thêm') + '</span></div>' + badge(invitation.state) + '</div>'
    + '<div class="card invitation-facts">'
    + info('calendar', invitation.days + ' ngày làm việc', slotList(invitation.slots))
    + info('pin', 'Nơi làm việc', html(invitation.area || 'Nha Trang') + '<small>' + approximate + '</small>'
      + (invitation.address ? '<strong class="invitation-address">' + html(invitation.address) + '</strong>' : ''))
    + info('coins', 'Tiền công', html(pay) + '<strong class="invite-price">' + recruitmentVnd(invitation.individual_vnd) + '</strong>')
    + (invitation.requirements ? info('check', 'Yêu cầu bắt buộc', html(invitation.requirements)) : '')
    + (invitation.notes ? info('info', 'Hướng dẫn thêm', html(invitation.notes)) : '')
    + '</div>' + (open ? '<p class="invitation-deadline">' + icon('clock') + '<span><strong data-invitation-countdown></strong>'
      + 'Hạn phản hồi ' + html(stamp(invitation.expires_at)) + '</span></p>' : '')
    + (message ? '<p class="form-error" role="status">' + html(message) + '</p>' : '')
    + (uncertain ? button('invitation-open', 'Kiểm tra trạng thái', { value: invitation.id, style: 'primary' }) : open
      ? '<div class="recruitment-pair">' + button('invitation-refuse', 'Từ chối', { value: invitation.id, disabled: busy })
        + button('invitation-accept', busy ? 'Đang xử lý…' : 'Nhận công việc', { value: invitation.id, style: 'primary', disabled: busy })
        + '</div>' : '') + '</section>';
}

const notificationLabels = {
  received: 'Có lời mời mới', accepted: 'Đã xác nhận công việc', worker_accepted: 'Có người nhận công việc',
  worker_refused: 'Có người từ chối', unavailable: 'Lời mời không còn hiệu lực', filled: 'Đã tuyển đủ người', expired: 'Lời mời đã hết hạn',
};
export function invitationNotifications(notifications) {
  if (!notifications.length) return '<p class="account-message">Bạn chưa có thông báo nào.</p>';
  return '<div class="invitation-notifications">' + notifications.map(item =>
    '<button type="button" class="card invitation-notice" data-action="' + (item.invitation ? 'invitation-open' : 'recruitment-open')
    + '" data-value="' + html(item.invitation || item.job) + '"><strong>' + html(notificationLabels[item.kind])
    + '</strong><span>' + html(item.activity) + '</span><small>' + html(stamp(item.at)) + '</small></button>').join('') + '</div>';
}
