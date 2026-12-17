import { prepareBankQr } from '../services/settlement-repository.js';
import { canIncludeAmount, settlementView } from './settlement-view.js';

const titles = { detail: 'Thanh toán', team: 'Thanh toán cho đội', income: 'Thu nhập', bank: 'Mã QR ngân hàng' };
const failures = {
  LAMTHEM_PAYMENT_NOT_READY: 'Công việc này chưa đủ điều kiện thanh toán.',
  LAMTHEM_PAYMENT_NOT_DECLARED: 'Người tuyển chưa báo thanh toán.',
  LAMTHEM_PAYMENT_ALREADY_DECLARED: 'Khoản thanh toán đã được báo bằng phương thức khác.',
  LAMTHEM_PAYMENT_ALREADY_REPORTED: 'Vấn đề này đã được ghi nhận.',
  LAMTHEM_PAYMENT_RESOLVED_OR_DISPUTED: 'Khoản thanh toán đã được xác nhận hoặc đã có báo cáo.',
  LAMTHEM_PAYMENT_FORBIDDEN: 'Bạn không có quyền xem hoặc thay đổi khoản thanh toán này.',
  LAMTHEM_PAYMENT_INVALID: 'Hãy kiểm tra nội dung và số tiền đã nhập.',
  LAMTHEM_PAYMENT_QR_MISSING: 'Bạn cần lưu mã QR ngân hàng trong Cá nhân trước khi chia sẻ.',
  QR_FORBIDDEN: 'Bạn không có quyền xem mã QR này.',
  QR_MISSING: 'Mã QR hiện không có sẵn.',
  QR_TOO_LARGE: 'Ảnh quá lớn. Hãy chọn ảnh mã QR nhỏ hơn.',
  QR_INVALID: 'Hãy chọn ảnh mã QR định dạng PNG, JPG hoặc WebP hợp lệ.',
};
const success = {
  declare: 'Đã báo thanh toán cho người làm.',
  receive: 'Đã xác nhận nhận tiền.',
  issue: 'Đã gửi báo cáo về khoản thanh toán.',
  share_qr: 'Đã chia sẻ mã QR riêng cho công việc này.',
  unshare_qr: 'Đã ngừng chia sẻ mã QR.',
};

export function createSettlement({ sheet, body, show, owner, repository, connectionMessage, openReview }) {
  let active;
  const current = view => view === active && sheet.open && view.owner === owner();

  function paint(view, focus) {
    if (!current(view)) return;
    body.innerHTML = settlementView(view);
    if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
  }

  function setQr(view, blob) {
    if (view.qrUrl) URL.revokeObjectURL(view.qrUrl);
    view.qrUrl = blob ? URL.createObjectURL(blob) : null;
    view.zoom = false;
  }

  function leave() {
    if (active) setQr(active, null);
    active = null;
  }

  function errorMessage(error, fallback) {
    return failures[error?.message] ?? connectionMessage(error, fallback);
  }

  async function load(view, append = false) {
    if (view.busy) return;
    view.busy = true;
    view.error = '';
    paint(view);
    const repo = repository();
    try {
      if (view.kind === 'bank') {
        const image = await repo.qr(view.owner);
        if (!current(view)) return;
        setQr(view, image);
        view.saved = Boolean(image);
        view.data = {};
      } else {
        const key = append ? view.data.items.at(-1).invitation : view.id;
        const data = await repo[view.kind](view.owner, key);
        if (!current(view)) return;
        if (append) data.items.unshift(...view.data.items);
        view.data = data;
      }
    } catch (error) {
      if (current(view)) view.error = errorMessage(error, 'Chưa tải được thông tin. Vui lòng thử lại.');
    } finally {
      view.busy = false;
      paint(view);
    }
  }

  function open(kind, id, back) {
    if (!owner()) return;
    leave();
    const view = { kind, id, back, owner: owner(), method: 'cash', busy: false };
    active = view;
    show(titles[kind], settlementView(view));
    void load(view);
  }

  async function change(view, action, args) {
    if (view.busy) return;
    view.busy = true;
    view.error = '';
    view.notice = '';
    const repo = repository();
    paint(view);
    try {
      const result = await repo.change(view.owner, view.id, action, args);
      if (!current(view)) return;
      view.data = result;
      view.confirm = null;
      view.issueDraft = null;
      view.notice = success[action];
      if (!result.qr_shared) setQr(view, null);
    } catch (error) {
      if (!current(view)) return;
      view.error = errorMessage(error, 'Chưa xác định được kết quả. Hãy kiểm tra trạng thái trước khi thử lại.');
      // A lost response can follow a successful commit. Read the authoritative state without repeating a write.
      try {
        const fresh = await repo.detail(view.owner, view.id);
        if (!current(view)) return;
        const changed = fresh.state !== view.data.state || fresh.qr_shared !== view.data.qr_shared
          || fresh.may_report !== view.data.may_report;
        view.data = fresh;
        if (changed) {
          view.error = failures[error?.message] ?? '';
          view.confirm = null;
          view.issueDraft = null;
          if (!fresh.qr_shared) setQr(view, null);
          view.notice = 'Đã tải lại trạng thái từ hệ thống.';
        }
      } catch {
        // The original failure remains visible until the connection comes back.
      }
    } finally {
      view.busy = false;
      paint(view, view.error ? '[role="alert"]' : undefined);
    }
  }

  async function manageQr(view, action, file) {
    if (view.busy) return;
    view.busy = true;
    view.error = '';
    const repo = repository();
    paint(view);
    try {
      if (action === 'preview') {
        const preview = await prepareBankQr(file);
        if (!current(view)) return;
        view.preview = preview;
        setQr(view, preview);
      } else if (action === 'delete-qr') {
        await repo.deleteQr(view.owner);
        if (!current(view)) return;
        setQr(view, null);
        view.preview = null;
        view.saved = false;
      } else if (action === 'save-qr') {
        await repo.uploadQr(view.owner, view.preview);
        if (!current(view)) return;
        view.preview = null;
        view.saved = true;
      } else {
        const qr = await repo.qr(view.owner, view.id);
        if (!current(view)) return;
        setQr(view, qr);
      }
      view.confirm = null;
    } catch (error) {
      if (current(view)) view.error = errorMessage(error, 'Chưa xử lý được mã QR. Vui lòng thử lại.');
    } finally {
      view.busy = false;
      paint(view);
    }
  }

  body.addEventListener('click', event => {
    const view = active;
    const control = event.target.closest('[data-payment]');
    if (!view || !control || view.busy) return;
    const action = control.dataset.payment;
    if (action === 'detail' || action === 'bank') {
      open(action, control.dataset.id, () => open(view.kind, view.id, view.back));
    } else if (action === 'review') {
      openReview(control.dataset.id, () => open(view.kind, view.id, view.back));
    } else if (action === 'back') {
      view.back();
    } else if (action === 'reload' || action === 'more') {
      void load(view, action === 'more');
    } else if (action.startsWith('confirm-') || (action === 'delete-qr' && view.confirm !== action)) {
      view.confirm = action.replace('confirm-', '');
      paint(view, action === 'confirm-issue' ? '[name="reason"]' : '.payment-confirm button:last-child');
    } else if (action === 'cancel') {
      view.confirm = null;
      paint(view);
    } else if (action === 'declare') {
      void change(view, action, { p_method: view.method });
    } else if (['receive', 'share_qr', 'unshare_qr'].includes(action)) {
      void change(view, action);
    } else if (['view-qr', 'delete-qr', 'save-qr'].includes(action)) {
      void manageQr(view, action);
    } else if (action === 'discard-qr') {
      view.preview = null;
      setQr(view, null);
      void load(view);
    } else if (action === 'zoom') {
      view.zoom = !view.zoom;
      paint(view, '[data-payment="zoom"]');
      if (view.zoom) body.querySelector('.payment-qr.enlarged')?.scrollIntoView({ block: 'center' });
    }
  });
  body.addEventListener('change', event => {
    const view = active;
    if (!view || view.busy) return;
    const field = event.target;
    if (field.name === 'payment-method') {
      view.method = field.value;
      setQr(view, null);
      paint(view, '[name="payment-method"]:checked');
    } else if (field.matches('[data-bank-qr]') && field.files[0]) {
      void manageQr(view, 'preview', field.files[0]);
    } else if (field.name === 'reason' && field.closest('[data-payment-issue]')) {
      const amount = field.form.querySelector('[data-payment-amount]');
      amount.hidden = !canIncludeAmount(field.value);
      amount.querySelector('input').disabled = amount.hidden;
    }
  });
  body.addEventListener('submit', event => {
    const view = active;
    if (!view || !event.target.matches('[data-payment-issue]')) return;
    event.preventDefault();
    if (view.busy) return;
    const data = new FormData(event.target);
    const draft = { reason: data.get('reason'), note: data.get('note'), amount: data.get('amount') ?? '' };
    view.issueDraft = draft;
    void change(view, 'issue', { p_reason: draft.reason, p_note: draft.note,
      p_amount: canIncludeAmount(draft.reason) && draft.amount ? draft.amount : null });
  });
  sheet.addEventListener('close', () => { if (!sheet.open) leave(); });
  return { open, leave };
}
