import { participantAvatar, participantIdentity } from '../components/participant-avatar.js';
import { TIME_ZONE, timeInVietnam } from '../domain/calendar.js';
import { recruitmentVnd as vnd } from '../domain/recruitment.js';
import { escapeHtml as html } from '../utils/html.js';

const states = {
  unpaid: 'Chưa thanh toán',
  declared: 'Chờ xác nhận đã nhận tiền',
  confirmed: 'Đã nhận tiền',
  issue: 'Có vấn đề về thanh toán',
  blocked: 'Chưa thể thanh toán',
};
const methods = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản ngân hàng' };
const reasons = {
  not_received: 'Chưa nhận được tiền',
  amount_differs: 'Số tiền nhận khác với tiền công',
  disagreement: 'Có tranh chấp về số tiền',
  interrupted: 'Bất đồng thanh toán sau gián đoạn',
  other: 'Vấn đề khác',
};
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: TIME_ZONE });
const stamp = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE });
const help = '<p class="payment-note">Hai bên thanh toán trực tiếp. Làm Thêm ghi nhận xác nhận của mỗi bên.</p>';
const recipeNote = '<p class="payment-note">Công việc thử nghiệm · Không chuyển tiền thật</p>';
export const canIncludeAmount = reason => ['amount_differs', 'disagreement', 'interrupted'].includes(reason);

function button(action, title, { id = '', primary = false, disabled = false } = {}) {
  return '<button type="button" data-payment="' + action + '" data-id="' + html(id) + '" class="button '
    + (primary ? 'primary' : 'outline') + '"' + (disabled ? ' disabled' : '') + '>' + title + '</button>';
}

function totals(lines) {
  return '<dl class="payment-totals">' + lines.map(([title, value]) =>
    '<div><dt>' + title + '</dt><dd>' + html(value) + '</dd></div>').join('') + '</dl>';
}

function state(payment) {
  return '<span class="payment-status" data-state="' + html(payment.state) + '">' + html(states[payment.state]) + '</span>';
}

function formattedSlots(slots) {
  if (!slots?.length) return '';
  return '<ul class="payment-slots">' + slots.map(slot => {
    const start = new Date(slot.start);
    const end = new Date(slot.end);
    return '<li>' + html(date.format(start) + ' · ' + timeInVietnam(start) + ' – '
      + (date.format(start) === date.format(end) ? timeInVietnam(end) : '24:00')) + '</li>';
  }).join('') + '</ul>';
}

function team(view) {
  const data = view.data;
  return '<section class="card payment-panel"><h3>' + html(data.activity) + '</h3>'
    + (data.recipe ? recipeNote : '') + totals([
      ['Tổng tiền công dự kiến', vnd(data.planned_vnd)],
      ['Đã báo thanh toán', vnd(data.declared_vnd)],
      ['Đã xác nhận nhận tiền', vnd(data.received_vnd)],
      ['Còn cần thanh toán', vnd(data.remaining_vnd)],
      ['Đã xác nhận', data.confirmed_count + '/' + data.assignment_count],
      ['Đang chờ xác nhận', data.awaiting_count],
      ['Có vấn đề', data.issue_count],
    ]) + (data.closed ? '<p class="payment-status" data-state="confirmed">Đã hoàn tất thanh toán cho cả đội</p>' : '')
    + '<p class="payment-note">Số tiền còn cần thanh toán chỉ gồm các khoản đủ điều kiện chưa được báo thanh toán và chưa có vấn đề.</p></section>'
    + (data.assignments.length ? '<div class="payment-list">' + data.assignments.map(payment => listRow(payment)).join('') + '</div>'
      : '<p>Chưa có người nhận công việc.</p>');
}

function listRow(payment, isIncome = false) {
  const title = isIncome ? html(payment.activity) : participantIdentity(payment.invitation, payment.counterparty || 'Người làm');
  return '<div class="card payment-list-row"><div><strong>' + title
    + '</strong>' + state(payment) + '<span>' + html(vnd(payment.planned_vnd)) + '</span>'
    + (payment.recipe ? '<span class="payment-note">Thử nghiệm</span>' : '') + '</div>'
    + button('detail', 'Chi tiết', { id: payment.invitation }) + '</div>';
}

function income(view) {
  const data = view.data;
  return '<section class="card payment-panel"><h3>Thu nhập đã xác nhận</h3>'
    + totals([['Tháng này', vnd(data.month_vnd)], ['Tổng thu nhập', vnd(data.total_vnd)]])
    + (data.recipe_vnd && data.recipe_vnd !== '0' ? totals([['Thu nhập thử nghiệm · Tách riêng', vnd(data.recipe_vnd)]]) : '')
    + '<p class="payment-note">Thu nhập tính theo ngày xác nhận nhận tiền, giờ Việt Nam. Số tiền do hai bên xác nhận.</p></section>'
    + '<section class="card payment-panel"><h3>Đang chờ thanh toán</h3>'
    + totals([['Đã báo thanh toán, chờ xác nhận', vnd(data.awaiting_vnd)], ['Đã làm xong, chưa thanh toán', vnd(data.unpaid_vnd)],
      ['Có vấn đề', data.issue_count]]) + '</section>'
    + '<h3>Lịch sử thanh toán</h3>'
    + (data.items.length ? '<div class="payment-list">' + data.items.map(payment => listRow(payment, true)).join('') + '</div>'
      : '<p>Chưa có khoản thanh toán nào.</p>')
    + (data.more ? button('more', 'Xem thêm', { disabled: view.busy }) : '');
}

function qrImage(view) {
  if (!view.qrUrl) return '';
  return '<figure class="payment-qr' + (view.zoom ? ' enlarged' : '') + '"><img alt="Mã QR ngân hàng" src="' + html(view.qrUrl)
    + '"><figcaption>' + button('zoom', view.zoom ? 'Thu nhỏ mã QR' : 'Mở rộng mã QR') + '</figcaption></figure>';
}

function bank(view) {
  return '<section class="card payment-panel"><p>Mã QR chỉ được chia sẻ với người tuyển khi bạn cho phép trong từng công việc.</p>'
    + qrImage(view)
    + (view.qrUrl ? '' : '<p class="payment-note">Chưa có mã QR ngân hàng.</p>')
    + '<label>Ảnh mã QR <input type="file" data-bank-qr accept="image/png,image/jpeg,image/webp"'
    + (view.busy ? ' disabled' : '') + '></label>'
    + (view.preview ? '<p>Ảnh đã chọn</p>' + button('save-qr', 'Lưu mã QR', { primary: true, disabled: view.busy })
      + button('discard-qr', 'Hủy ảnh đã chọn', { disabled: view.busy }) : '')
    + (view.saved ? button('delete-qr', view.confirm === 'delete-qr' ? 'Xác nhận xóa mã QR' : 'Xóa mã QR', { disabled: view.busy }) : '')
    + '</section>';
}

function methodPicker(view) {
  return '<fieldset class="payment-methods"><legend>Phương thức thanh toán</legend>'
    + Object.entries(methods).map(([key, label]) => '<label><input type="radio" name="payment-method" value="'
      + key + '"' + (view.method === key ? ' checked' : '') + (view.busy || view.confirm ? ' disabled' : '') + '> ' + label + '</label>').join('')
    + '</fieldset>';
}

function payerControls(view, data) {
  if (data.state === 'declared' && data.method === 'bank_transfer' && data.qr_shared) {
    return qrImage(view) || button('view-qr', 'Xem mã QR ngân hàng', { disabled: view.busy });
  }
  if (data.state !== 'unpaid') return '';
  const bankHelp = view.method === 'bank_transfer'
    ? (data.recipe ? '' : '<p class="payment-note">Thực hiện chuyển khoản trong ứng dụng ngân hàng của bạn.</p>')
      + (data.qr_shared ? (qrImage(view) || button('view-qr', 'Xem mã QR ngân hàng', { disabled: view.busy }))
        : '<p class="payment-note">Người làm chưa chia sẻ mã QR. Bạn vẫn có thể thanh toán trực tiếp.</p>')
    : (data.recipe ? '' : '<p class="payment-note">Trao tiền trực tiếp cho người làm trước khi xác nhận.</p>');
  return methodPicker(view) + bankHelp
    + (view.confirm === 'declare' ? confirmPrompt(view, data, 'declare') : button('confirm-declare', 'Xác nhận đã thanh toán', {
      primary: true, disabled: view.busy,
    }));
}

function workerControls(view, data) {
  if (!['unpaid','declared'].includes(data.state)) return '';
  const share = data.qr_shared
    ? button('unshare_qr', 'Ngừng chia sẻ mã QR', { disabled: view.busy })
    : (data.has_bank_qr ? button('share_qr', 'Chia sẻ mã QR với người tuyển', { disabled: view.busy })
      : button('bank', 'Thêm mã QR ngân hàng', { disabled: view.busy }));
  return (data.state === 'declared'
    ? '<p class="payment-note">Người thuê đã xác nhận thanh toán</p>'
      + (view.confirm === 'receive' ? confirmPrompt(view, data, 'receive')
        : button('confirm-receive', 'Tôi đã nhận tiền', { primary: true, disabled: view.busy })) : '')
    + (!view.confirm ? share : '');
}

function confirmPrompt(view, data, action) {
  const declaring = action === 'declare';
  return '<div class="payment-confirm"><strong>' + (declaring ? 'Xác nhận đã trả cho ' : 'Xác nhận đã nhận đủ tiền từ ')
    + html(data.counterparty || 'thành viên Làm Thêm') + '</strong><p>' + html(data.activity) + ' · '
    + html(vnd(data.planned_vnd)) + ' · ' + html(methods[declaring ? view.method : data.method]) + '</p>'
    + '<div class="recruitment-pair">' + button('cancel', 'Quay lại', { disabled: view.busy })
    + button(action, declaring ? 'Xác nhận thanh toán' : 'Xác nhận đã nhận tiền', { primary: true, disabled: view.busy })
    + '</div></div>';
}

function issueForm(view) {
  const draft = view.issueDraft ?? {};
  const allowed = Object.entries(reasons).filter(([key]) => key !== 'interrupted' || view.data.interrupted);
  const selected = draft.reason ?? (view.data.interrupted ? 'interrupted' : 'not_received');
  return '<form class="payment-confirm" data-payment-issue><label for="settlement-issue-reason">Vấn đề</label><select id="settlement-issue-reason" name="reason" required>'
    + allowed.map(([key, label]) => '<option value="' + key + '"'
      + (key === selected ? ' selected' : '') + '>' + label + '</option>').join('')
    + '</select><label data-payment-amount' + (canIncludeAmount(selected) ? '' : ' hidden')
    + '>Số tiền thực nhận (₫, nếu muốn cung cấp)<input name="amount" type="text" inputmode="numeric" pattern="[0-9]+" maxlength="16"'
    + (canIncludeAmount(selected) ? '' : ' disabled') + ' value="'
    + html(draft.amount ?? '') + '"></label><label>Mô tả ngắn (không bắt buộc)<textarea name="note" rows="3" maxlength="500">'
    + html(draft.note ?? '') + '</textarea></label>'
    + '<div class="recruitment-pair">' + button('cancel', 'Quay lại', { disabled: view.busy })
    + '<button class="button primary" type="submit"' + (view.busy ? ' disabled' : '') + '>Gửi báo cáo</button></div></form>';
}

function detail(view) {
  const data = view.data;
  return '<section class="card payment-panel payment-detail"><div class="participant-identity">'
    + participantAvatar(data.invitation, { className: 'invitation-avatar' })
    + '<div><h3>' + html(data.counterparty || 'Thành viên Làm Thêm')
    + '</h3><p>' + html(data.activity) + (data.area ? ' · ' + html(data.area) : '') + '</p></div></div>' + formattedSlots(data.slots)
    + state(data) + (data.recipe ? recipeNote : '') + '<div class="payment-amount"><span>Tiền công đã thỏa thuận</span><strong>' + html(vnd(data.planned_vnd))
    + '</strong></div>'
    + (data.method ? totals([
      ['Phương thức', methods[data.method]], ['Đã báo thanh toán', vnd(data.declared_vnd)],
      ['Thời điểm báo thanh toán', stamp.format(new Date(data.declared_at))],
      ...(data.received_at ? [['Đã xác nhận nhận tiền', vnd(data.received_vnd)], ['Thời điểm xác nhận', stamp.format(new Date(data.received_at))]] : []),
    ]) : '')
    + (data.interrupted ? '<p>Khoản tiền sau gián đoạn cần được hai bên thống nhất.</p>'
      : (data.state === 'blocked' ? '<p>Cần xác nhận hoàn thành công việc trước khi thanh toán.</p>' : ''))
    + (data.reports ?? []).map(report => '<div class="payment-confirm"><strong>' + html(reasons[report.kind]) + '</strong>'
      + '<p class="payment-note">' + (report.role === 'worker' ? 'Người làm' : 'Người tuyển') + ' · '
      + html(stamp.format(new Date(report.at))) + '</p>'
      + (report.note ? '<p>' + html(report.note) + '</p>' : '')
      + (report.received_vnd !== null ? '<p>Số tiền báo đã nhận: ' + html(vnd(report.received_vnd)) + '</p>' : '')
      + '</div>').join('')
    + '</section><section class="payment-actions">' + (view.confirm === 'issue' ? issueForm(view)
      : (data.role === 'requester' ? payerControls(view,data) : workerControls(view,data))
        + (data.may_report && !view.confirm ? button('confirm-issue', 'Báo cáo vấn đề', { disabled: view.busy }) : ''))
    + '</section>' + help;
}

export function settlementView(view) {
  const panels = { team, detail, income, bank };
  return '<div class="sheet-form payment-view" data-payment-view="' + view.kind + '">'
    + (view.back ? button('back', 'Quay lại', { disabled: view.busy }) : '')
    + (view.error ? '<p class="form-error" role="alert">' + html(view.error) + '</p>' : '')
    + (view.notice ? '<p class="payment-note" role="status">' + html(view.notice) + '</p>' : '')
    + (view.busy ? '<p class="payment-note" role="status">Đang xử lý…</p>' : '')
    + (view.data ? panels[view.kind](view) : (view.busy ? '' : button('reload', 'Tải lại')))
    + '</div>';
}
