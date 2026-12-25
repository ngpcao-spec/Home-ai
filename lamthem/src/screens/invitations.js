import { icon } from '../components/icons.js';
import { jadeMissionCover, jadeThumbnail } from '../components/jade-illustrations.js';
import { TIME_ZONE, timeInVietnam } from '../domain/calendar.js';
import { notificationLink } from '../domain/notification-links.js';
import { recruitmentVnd } from '../domain/recruitment.js';
import { escapeHtml as html } from '../utils/html.js';
import { resolutionButtons } from './mission-resolution.js';

const day = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, dateStyle: 'short' });
const distance = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const stateLabels = {
  open: 'Đang chờ phản hồi', accepted: 'Đã nhận', refused: 'Đã từ chối',
  closed: 'Lời mời đã đóng', expired: 'Lời mời đã hết hạn', cancelled: 'Đã hủy tham gia',
};
const missionLabels = {
  confirmed: 'Đã xác nhận công việc', reconfirmed: 'Đã xác nhận có mặt', departed: 'Đang trên đường',
  arrived: 'Đã đến nơi', working: 'Đang làm việc', scheduled_end: 'Đã hết giờ làm dự kiến',
  reported: 'Đã báo hoàn thành', cancelled: 'Đã hủy tham gia', recruiting: 'Đang tìm người thay thế',
  work_confirmed: 'Đã xác nhận hoàn thành', work_disputed: 'Có bất đồng về kết quả',
  interruption_pending: 'Đã báo gián đoạn', interruption_disputed: 'Có bất đồng về gián đoạn',
  interrupted: 'Đã kết thúc do gián đoạn', disputed: 'Có bất đồng cần xử lý', resolved: 'Đã giải quyết các phần việc',
};
const missionActions = {
  depart: 'Tôi bắt đầu đi', arrive: 'Tôi đã đến nơi', start: 'Bắt đầu làm việc', report: 'Tôi đã hoàn thành công việc',
  cancel: 'Báo không thể đến',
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
  return day.format(new Date(slot.start)) + ' · ' + slotHours(slot);
}

function slotHours(slot) {
  const starts = new Date(slot.start);
  const ends = new Date(slot.end);
  return timeInVietnam(starts) + ' – ' + (day.format(starts) === day.format(ends) ? timeInVietnam(ends) : '24:00');
}

function slotList(slots, format = slotLine) {
  return '<ul class="invitation-slots">' + slots.map(slot => '<li>' + html(format(slot)) + '</li>').join('') + '</ul>';
}

function info(glyph, title, content) {
  return '<div class="invitation-info">' + icon(glyph) + '<div><span>' + title + '</span><div>' + content + '</div></div></div>';
}

function button(action, text, { value = '', style = 'outline', disabled = false, matching = false, operation } = {}) {
  return '<button type="button" class="button ' + style + '" data-' + (matching ? 'match-' : '') + 'action="' + action
    + '" data-value="' + html(value) + '"' + (operation ? ' data-operation="' + html(operation) + '"' : '')
    + (disabled ? ' disabled' : '') + '>' + text + '</button>';
}

function badge(state) {
  return '<span class="badge invitation-status" data-state="' + html(state) + '">' + html(stateLabels[state] ?? '') + '</span>';
}

function presenceLabel(presence) {
  if (presence.state === 'reconfirmed') return 'Đã xác nhận có mặt';
  if (presence.alerted) return 'Người làm chưa xác nhận sẽ có mặt.';
  if (presence.state === 'waiting') return 'Chờ xác nhận có mặt';
  if (presence.state === 'closed') return 'Đã qua thời gian xác nhận có mặt';
  return 'Có thể xác nhận có mặt từ ' + stamp(presence.opens_at);
}

function presenceCard(invitation, busy, uncertain) {
  if (!invitation.presence || invitation.state !== 'accepted') return '';
  if (invitation.mission?.arrived_at) return '';
  const presence = invitation.presence;
  return '<section class="card invitation-facts presence-card"><h3>Xác nhận có mặt</h3><p>'
    + html(presenceLabel(presence)) + (presence.reconfirmed_at ? ' · ' + html(stamp(presence.reconfirmed_at)) : '')
    + '</p>' + (presence.state === 'waiting' && !uncertain
      ? button('invitation-reconfirm', busy ? 'Đang xác nhận…' : 'Xác nhận có mặt',
        { value: invitation.id, style: 'primary', disabled: busy }) : '') + '</section>';
}

function displayedEstimate(estimate) {
  if (estimate?.state !== 'estimated' || !Number.isInteger(estimate.minutes)
    || estimate.minutes < 0 || !Number.isFinite(Date.parse(estimate.arrives_at))) return '';
  return '<div class="mission-eta"><dl class="mission-times">'
    + '<div><dt>Thời gian di chuyển ước tính</dt><dd>' + html(estimate.minutes) + ' phút</dd></div>'
    + '<div><dt>Dự kiến đến lúc</dt><dd>' + html(stamp(estimate.arrives_at)) + '</dd></div></dl>'
    + '<p class="mission-note">Thời gian chỉ mang tính tham khảo.</p></div>';
}

function missionTimes(mission, pending = false) {
  if (!mission) return '';
  const time = (label, date) => date ? '<div><dt>' + label + '</dt><dd>' + html(stamp(date)) + '</dd></div>' : '';
  const estimate = displayedEstimate(mission.departure_eta);
  return '<dl class="mission-times">' + time('Giờ xuất phát', mission.departed_at)
    + time('Đến nơi', mission.arrived_at) + time('Bắt đầu làm', mission.started_at)
    + time('Báo hoàn thành', mission.reported_at) + time('Xác nhận hoàn thành', mission.work_confirmed_at)
    + time('Báo bất đồng', mission.work_disputed_at) + time('Hủy tham gia', mission.cancelled_at) + '</dl>'
    + (estimate || (mission.state === 'departed' && !pending ? '<p class="mission-note">Chưa có thời gian đến dự kiến</p>' : ''))
    + (mission.work_dispute_reason ? '<p class="mission-note">Lý do bất đồng: ' + html(mission.work_dispute_reason) + '</p>' : '')
    + interruptionDetails(mission.interruption);
}

function interruptionDetails(interruption) {
  if (!interruption) return '';
  const party = interruption.reported_by === 'worker' ? 'Người làm' : 'Người tuyển';
  const released = interruption.released_slots?.length ?? 0;
  return '<div class="mission-interruption"><p class="mission-note">' + party + ' báo lúc ' + html(stamp(interruption.at)) + '</p>'
    + '<p class="mission-note">Lý do: ' + html(interruption.reason) + '</p>'
    + (interruption.resolved_at ? '<p class="mission-note">Phản hồi lúc ' + html(stamp(interruption.resolved_at)) + '</p>' : '')
    + (interruption.dispute_reason ? '<p class="mission-note">Lý do bất đồng: ' + html(interruption.dispute_reason) + '</p>' : '')
    + (interruption.decision === 'agreed' ? '<p class="mission-note">Đã giải phóng ' + html(released) + ' khung giờ chưa bắt đầu.</p>' : '')
    + '</div>';
}

function reviewAction(mission, invitation, job) {
  const label = mission.review_state === 'pending_resolution' ? 'Xem trạng thái đánh giá'
    : mission.review_state === 'available' ? (job ? 'Đánh giá người làm' : 'Đánh giá người thuê') : null;
  return label ? button('review-open', label, { value: invitation, operation: job }) : '';
}

function missionCard(invitation, { busy, uncertain, confirmCancel, estimating, estimateConsent }) {
  const mission = invitation.mission;
  if (!mission) return '';
  const actions = uncertain ? [] : (mission.actions ?? []).filter(action => Object.hasOwn(missionActions, action));
  const state = '<section class="card invitation-facts mission-card"><h3>Tiến độ công việc</h3><strong>'
    + html(missionLabels[mission.state] ?? '') + '</strong>' + missionTimes(mission, estimating || estimateConsent);
  if (confirmCancel) return state + '<p role="alert">Bạn có chắc không thể tham gia? Chỗ của bạn sẽ được mở lại.</p>'
    + '<div class="recruitment-pair">' + button('mission-cancel-back','Quay lại',{value:invitation.id,disabled:busy})
    + button('mission-cancel-confirm','Xác nhận không thể đến',{value:invitation.id,style:'primary',disabled:busy}) + '</div></section>';
  const controls = actions.map((action,index) => button('mission-' + action, missionActions[action], {
    value: invitation.id, style: index === 0 && action !== 'cancel' ? 'primary' : 'outline', disabled: busy,
  })).join('');
  return state + (estimateConsent && !busy && !uncertain && mission.state === 'departed'
    ? '<div class="mission-eta"><p>Cho phép Làm Thêm dùng vị trí hiện tại một lần để ước tính thời gian đến. Bạn có thể bỏ qua và vẫn tiếp tục công việc.</p>'
      + '<a href="./estimation-trajet.html" target="_blank" rel="noopener">Quyền riêng tư vị trí</a><div class="mission-actions">'
      + button('mission-share-position', 'Cho phép dùng vị trí một lần', { value: invitation.id, style: 'primary' })
      + button('mission-skip-position', 'Bỏ qua', { value: invitation.id }) + '</div></div>' : '')
    + (estimating ? '<p class="mission-note" role="status">Đang ước tính thời gian đến…</p>' : '')
    + (controls ? '<div class="mission-actions">' + controls + '</div>' : '')
    + (mission.settlement_status === 'pending' || mission.interruption
      ? button('settlement-detail', 'Thanh toán', { value: invitation.id }) : '')
    + (busy || uncertain ? '' : reviewAction(mission, invitation.id) + resolutionButtons(mission, invitation.id, 'worker')) + '</section>';
}

export function missionStateLabel(state) {
  return Object.hasOwn(missionLabels, state) ? missionLabels[state] : '';
}

export function upcomingMissionAction(upcoming) {
  const target = upcoming.mission?.actions?.find(action => action !== 'cancel' && Object.hasOwn(missionActions, action));
  const waiting = upcoming.presence?.state === 'waiting' && !upcoming.mission?.arrived_at;
  return waiting ? 'Xem và xác nhận có mặt' : target ? missionActions[target] : '';
}

export function upcomingMission(upcoming) {
  const action = upcomingMissionAction(upcoming);
  const pay = upcoming.pay_vnd ? recruitmentVnd(upcoming.pay_vnd) + (upcoming.pay_type === 'hourly' ? '/giờ' : '/người') : '';
  return '<button class="card compact-job jade-upcoming-job" type="button" data-action="invitation-open" data-value="' + html(upcoming.id) + '">'
    + '<span class="invitation-symbol">' + (jadeThumbnail(upcoming.category_code, upcoming.activity) || icon('briefcase')) + '</span>'
    + '<span class="compact-copy"><strong>' + html(upcoming.activity) + '</strong>'
    + (upcoming.area ? '<span class="meta">' + icon('pin') + html(upcoming.area) + '</span>' : '')
    + '<span class="meta compact-time">' + icon('clock') + html(slotLine(upcoming.next_slot)) + '</span>'
    + (pay ? '<span class="meta price">' + icon('coins') + html(pay) + '</span>' : '')
    + (action ? '<span class="jade-upcoming-next">' + html(action) + '</span>'
      : upcoming.mission ? '<span class="mission-note">' + html(missionLabels[upcoming.mission.state] ?? '') + '</span>' : '')
    + '</span>' + icon('chevronRight') + '</button>';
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

export function invitationProgress(progress, job) {
  if (!progress) return '<p class="recruitment-note" role="status">Đang tải tiến độ tuyển người…</p>';
  if (progress.error) return '<p class="form-error" role="alert">Chưa tải được tiến độ tuyển người.</p>'
    + '<button class="button outline" type="button" data-recruitment-action="refresh-progress">Thử lại</button>';
  if (progress.state === 'ready') return '<p class="sheet-callout">' + icon('check') + ' Đã lưu riêng tư · Chưa tìm người</p>';
  const title = progress.state === 'filled' ? (progress.headcount === 1 ? 'Đã tìm được người làm' : 'Đã tuyển đủ người')
    : progress.state === 'stopped' ? 'Đã dừng tuyển'
      : progress.confirmed > 0 ? 'Đã có người nhận việc' : 'Đang tuyển người';
  const confirmed = progress.invitations.filter(item => item.state === 'accepted');
  const others = progress.invitations.filter(item => item.state !== 'accepted');
  const avatar = item => /^https:\/\/lh[3-6]\.googleusercontent\.com\/[^\s]+$/.test(item.avatar ?? '')
    ? '<img src="' + html(item.avatar) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : icon('person');
  const rows = items => '<ul class="invitation-people">' + items.map(item => '<li><span class="invitation-avatar">'
    + avatar(item) + '</span><strong>' + html(item.name || 'Thành viên Làm Thêm') + '</strong>' + badge(item.state)
    + (item.presence && !item.mission?.arrived_at ? '<span class="invitation-person-presence" data-alerted="' + Boolean(item.presence.alerted) + '">'
      + html(presenceLabel(item.presence)) + '</span>' : '')
    + (item.mission ? '<div class="mission-person">' + (item.mission.state !== 'reconfirmed'
      ? '<strong>' + html(missionLabels[item.mission.state] ?? '') + '</strong>' : '')
      + missionTimes(item.mission) + button('chat-open', 'Nhắn tin', { value: item.id })
      + reviewAction(item.mission, item.id, job) + resolutionButtons(item.mission, item.id, 'requester') + '</div>' : '') + '</li>').join('') + '</ul>';
  return '<div class="invitation-progress">'
    + '<section class="invitation-progress-card"><h2>' + title + '</h2>'
    + '<div class="invitation-meter"><svg viewBox="0 0 124 124" aria-hidden="true">'
    + '<circle cx="62" cy="62" r="57"></circle><circle cx="62" cy="62" r="57" pathLength="100" stroke-dasharray="'
    + Math.min(100, Math.round(progress.confirmed / progress.headcount * 100)) + ' 100"></circle></svg>'
    + '<div><strong>' + progress.confirmed + '/' + progress.headcount + '</strong><span>Đã xác nhận</span></div></div>'
    + '<p>Còn ' + progress.remaining + ' chỗ</p>'
    + (progress.mission ? '<p class="mission-note">' + html(missionLabels[progress.mission.state] ?? '') + '</p>' : '') + '</section>'
    + '<section class="card invitation-facts"><h3>Đội đã xác nhận</h3>'
    + (confirmed.length ? rows(confirmed) : '<p>Chưa có người xác nhận.</p>')
    + (job && confirmed.length ? button('chat-broadcast', 'Gửi lời dặn chung', { value: job })
      + button('settlement-team', 'Thanh toán cho đội', { value: job }) : '') + '</section>'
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
    + '<span class="invitation-symbol">' + (jadeThumbnail(invitation.category_code, invitation.activity) || icon('briefcase')) + '</span><div><h2>' + html(invitation.activity) + '</h2>'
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

export function invitationDetail(invitation, options = {}) {
  const { message = '', uncertain = false, busy = false } = options;
  const open = invitation.state === 'open';
  const approximate = invitation.distance_m === 0 ? 'Dưới 0,5 km đường chim bay'
    : 'Khoảng ' + distance.format(invitation.distance_m / 1000) + ' km đường chim bay';
  const pay = recruitmentVnd(invitation.pay_vnd) + (invitation.pay_type === 'hourly' ? '/giờ' : '/người cho cả công việc');
  const contact = invitation.state === 'accepted' && invitation.mission && !options.confirmCancel;
  const notes = [
    ['check', 'Yêu cầu bắt buộc', invitation.requirements],
    ['info', 'Hướng dẫn thêm', invitation.notes],
  ].filter(([, , text]) => text);
  const focusedSummary = contact && notes.length > 0;
  const terms = info('calendar', invitation.days + ' ngày làm việc', slotList(invitation.slots))
    + info('pin', 'Nơi làm việc', (invitation.address ? '<strong>' + html(invitation.address) + '</strong> · ' : '') + html(approximate))
    + info('coins', 'Tiền công mỗi người', '<strong class="invite-price">' + recruitmentVnd(invitation.individual_vnd) + '</strong>');
  const status = invitation.state === 'accepted'
    ? '<span class="jade-mission-confirmed"><span>' + icon('check') + '</span>Đã xác nhận</span>' : badge(invitation.state);
  return '<section class="sheet-form jade-mission" data-invitation-detail="' + html(invitation.id) + '">'
    + jadeMissionCover(invitation.category_code, invitation.activity)
    + '<header class="jade-mission-heading"><h3>' + html(invitation.activity) + '</h3>'
    + status + '<p>' + html(invitation.requester || 'Thành viên Làm Thêm') + '</p></header>'
    + '<div class="jade-mission-meta" aria-label="Tóm tắt công việc">'
    + '<span>' + icon('pin') + html(invitation.area || 'Nha Trang') + '</span>'
    + '<strong>' + icon('coins') + html(pay) + '</strong>'
    + '<span>' + icon('clock') + html(invitation.slots.length === 1 ? slotHours(invitation.slots[0]) : invitation.days + ' ngày') + '</span></div>'
    + '<section class="card invitation-facts jade-mission-facts"><h4>' + icon('list') + ' Thông tin công việc</h4>'
    + (focusedSummary
      ? '<ul class="jade-mission-notes">' + notes.map(([, label, text]) =>
        '<li><strong>' + label + '</strong><p>' + html(text) + '</p></li>').join('') + '</ul>'
      : terms + notes.map(([glyph, label, text]) => info(glyph, label, html(text))).join(''))
    + '</section>'
    + (contact
      ? '<div class="jade-mission-contact">' + button('chat-open', icon('chat') + ' Nhắn tin', { value: invitation.id, style: 'primary' }) + '</div>' : '')
    + (focusedSummary ? '<section class="card invitation-facts jade-mission-terms"><h4>Lịch, địa chỉ và tiền công</h4>' + terms + '</section>' : '')
    + presenceCard(invitation, busy, uncertain) + missionCard(invitation, options)
    + (open ? '<p class="invitation-deadline">' + icon('clock') + '<span><strong data-invitation-countdown></strong>'
      + 'Hạn phản hồi ' + html(stamp(invitation.expires_at)) + '</span></p>' : '')
    + (message ? '<p class="form-error" role="status">' + html(message) + '</p>' : '')
    + (uncertain ? button('invitation-open', 'Kiểm tra trạng thái', { value: invitation.id, style: 'primary' }) : open
      ? '<div class="recruitment-pair">' + button('invitation-refuse', 'Từ chối', { value: invitation.id, disabled: busy })
        + button('invitation-accept', busy ? 'Đang xử lý…' : 'Nhận công việc', { value: invitation.id, style: 'primary', disabled: busy })
        + '</div>' : '') + '</section>';
}

const notificationLabels = {
  chat_received: 'Bạn có tin nhắn mới',
  received: 'Có lời mời mới', accepted: 'Đã xác nhận công việc', worker_accepted: 'Có người nhận công việc',
  worker_refused: 'Có người từ chối', unavailable: 'Lời mời không còn hiệu lực', filled: 'Đã tuyển đủ người', expired: 'Lời mời đã hết hạn',
  mission_24h: 'Nhắc lịch làm việc', presence_2h: 'Hãy xác nhận có mặt', presence_1h: 'Nhắc lại xác nhận có mặt',
  presence_30m: 'Người làm chưa xác nhận sẽ có mặt.',
  worker_departed: 'Người làm đang trên đường', worker_arrived: 'Người làm đã đến nơi',
  worker_started: 'Người làm đã bắt đầu làm việc', worker_reported: 'Người làm đã báo hoàn thành',
  worker_cancelled: 'Người làm báo không thể đến',
  work_confirmed: 'Người tuyển đã xác nhận hoàn thành', work_disputed: 'Người tuyển chưa đồng ý về kết quả',
  interruption_reported: 'Có báo cáo gián đoạn', interruption_agreed: 'Hai bên đã đồng ý gián đoạn',
  interruption_disputed: 'Có bất đồng về gián đoạn',
  payment_declared: 'Người thuê đã xác nhận thanh toán', payment_received: 'Người làm đã xác nhận nhận tiền',
  payment_reported: 'Có vấn đề về thanh toán', payment_reported_by_requester: 'Có vấn đề về thanh toán',
  review_open: 'Bạn có thể gửi đánh giá', review_published: 'Đánh giá đã công bố',
};
export function invitationNotifications(notifications) {
  if (!notifications.length) return '<p class="account-message">Bạn chưa có thông báo nào.</p>';
  return '<div class="invitation-notifications">' + notifications.map(item => {
    const href = notificationLink(item);
    if (!href) return '';
    const label = item.kind === 'presence_30m' && item.reconfirmed_at
      ? 'Người làm đã xác nhận có mặt' : notificationLabels[item.kind] ?? 'Thông báo công việc';
    const time = item.first_start ? '<span>Bắt đầu ' + html(stamp(item.first_start)) + '</span>' : '';
    const details = item.kind === 'mission_24h' && item.address
      ? '<span>' + html(item.address) + ' · ' + html(recruitmentVnd(item.individual_vnd)) + '</span>' : '';
    return '<a class="card invitation-notice" href="' + html(href) + '"><strong>' + html(label)
      + '</strong><span>' + html(item.activity) + '</span>' + time + details
      + '<small>' + html(stamp(item.at)) + '</small></a>';
  }).join('') + '</div>';
}
