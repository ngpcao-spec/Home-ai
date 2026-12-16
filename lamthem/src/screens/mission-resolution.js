import { escapeHtml as html } from '../utils/html.js';

const operations = {
  confirm_work: { label: 'Xác nhận hoàn thành', note: 'Xác nhận người này đã hoàn thành công việc. Tiền công sẽ được xử lý riêng.' },
  dispute_work: { label: 'Không đồng ý về kết quả', reason: true },
  interrupt: { label: 'Báo gián đoạn', reason: true, note: 'Bên còn lại sẽ nhận được thông báo để phản hồi.' },
  agree_interruption: { label: 'Đồng ý gián đoạn', note: 'Các khung giờ chưa bắt đầu của người làm này sẽ được giải phóng.' },
  dispute_interruption: { label: 'Không đồng ý gián đoạn', reason: true },
};

export function resolutionButtons(mission, invitation, side) {
  const available = (mission?.resolution_actions ?? []).filter(action => Object.hasOwn(operations, action));
  if (!available.length) return '';
  const opener = side === 'requester' ? 'data-recruitment-action="resolution"' : 'data-action="mission-resolution"';
  return '<div class="mission-actions">' + available.map(action => '<button class="button outline" type="button" '
    + opener + ' data-value="' + html(invitation) + '" data-operation="' + action + '">' + operations[action].label + '</button>').join('') + '</div>';
}

export function resolutionForm(action, side) {
  const operation = operations[action];
  const back = side === 'requester' ? 'data-recruitment-action="resolution-back"' : 'data-action="mission-resolution-back"';
  return { title: operation.label, body: '<form class="sheet-form" data-mission-resolution="' + side + '">'
    + (operation.note ? '<p>' + operation.note + '</p>' : '')
    + (operation.reason ? '<label class="field">Lý do<textarea name="reason" rows="4" maxlength="500" required></textarea></label>' : '')
    + '<p class="form-error" role="alert" data-resolution-error></p><div class="recruitment-pair">'
    + '<button type="button" class="button outline" ' + back + '>Quay lại</button>'
    + '<button type="submit" class="button primary">' + (operation.reason ? 'Xác nhận gửi' : operation.label) + '</button></div></form>' };
}

export function resolutionReason(form) {
  const field = form.elements.namedItem('reason');
  if (!field) return null;
  const reason = field.value.trim();
  if (reason) return reason;
  form.querySelector('[data-resolution-error]').textContent = 'Hãy nhập lý do.';
  field.focus();
  return undefined;
}
