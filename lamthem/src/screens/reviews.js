import { icon } from '../components/icons.js';
import { participantAvatar } from '../components/participant-avatar.js';
import { TIME_ZONE } from '../domain/calendar.js';
import { escapeHtml as html } from '../utils/html.js';

const stars = [1, 2, 3, 4, 5];
const formatter = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, dateStyle: 'short', timeStyle: 'short' });
const titles = { worker: 'Đánh giá người làm', requester: 'Đánh giá người thuê' };
const rules = 'Đánh giá hiển thị khi cả hai đã gửi hoặc sau 48 giờ kể từ lúc xác nhận hoàn thành hoặc đồng ý dừng công việc.';
const errors = {
  LAMTHEM_REVIEW_UNAVAILABLE: 'Bạn chưa thể đánh giá công việc này.',
  LAMTHEM_REVIEW_PENDING: 'Đánh giá đang chờ giải quyết.',
  LAMTHEM_REVIEW_EXPIRED: 'Đã hết thời hạn đánh giá.',
  LAMTHEM_REVIEW_IMMUTABLE: 'Đánh giá đã gửi được giữ nguyên.',
  LAMTHEM_REVIEW_STARS_INVALID: 'Hãy chọn từ 1 đến 5 sao.',
};

export function createReviewRepository(client) {
  async function call(method, owner, id, extra = {}) {
    const { data, error } = await client.rpc('lamthem_' + method, { p_owner: owner, p_invitation: id, ...extra });
    if (error) throw error;
    if (data?.owner !== owner || data?.invitation !== id) throw new Error('REVIEW_SESSION_CHANGED');
    return data;
  }
  return {
    read: (owner, id) => call('review', owner, id),
    submit: (owner, id, score) => call('submit_review', owner, id, { p_stars: score }),
  };
}

function button(action, label, { primary = false, disabled = false } = {}) {
  return '<button class="button ' + (primary ? 'primary' : 'outline') + '" type="button" data-review="' + action + '"'
    + (disabled ? ' disabled' : '') + '>' + label + '</button>';
}

function starGroup(score) {
  return '<fieldset class="review-stars"><legend>Bạn đánh giá thế nào?</legend><div>'
    + stars.map(value => '<label class="review-star' + (value <= score ? ' is-filled' : '')
      + '"><input class="sr-only" type="radio" name="review-stars" value="' + value + '" aria-label="' + value + ' sao"'
      + (value === score ? ' checked' : '') + '><span aria-hidden="true">' + icon('star') + '</span></label>').join('')
    + '</div></fieldset>';
}

function deadline(data, now) {
  const ends = Date.parse(data.deadline);
  if (!Number.isFinite(ends)) return '';
  const minutes = Math.max(0, Math.ceil((ends - now) / 60_000));
  const hour = Math.floor(minutes / 60);
  const left = hour ? hour + ' giờ ' + minutes % 60 + ' phút' : minutes + ' phút';
  return '<p class="review-deadline">Hạn gửi ' + html(formatter.format(ends)) + ' · Còn ' + html(left) + '</p>';
}

function ratingSummary(data) {
  const scores = [
    ['Bạn đã đánh giá', data.own_stars],
    ['Bạn nhận được', data.received_stars],
  ].filter(([, score]) => Number.isInteger(score));
  return scores.length
    ? '<dl class="payment-totals">' + scores.map(([label, score]) =>
      '<div><dt>' + label + '</dt><dd>' + html(score) + ' sao</dd></div>').join('') + '</dl>'
    : '<p>Chưa có đánh giá.</p>';
}

function details(view, now) {
  const data = view.data;
  const identity = '<section class="card review-person">' + participantAvatar(data.invitation, { className: 'profile-picture' })
    + '<div><h3>' + html(data.counterparty || 'Thành viên Làm Thêm') + '</h3><p>' + html(data.activity) + '</p>'
    + (data.is_recipe ? '<p class="review-deadline">Đánh giá thử nghiệm · chỉ hai người tham gia xem được.</p>' : '')
    + '</div></section>';
  if (data.state === 'pending_resolution') {
    return identity + '<section class="card review-panel"><h3>Đánh giá đang chờ giải quyết</h3>'
      + '<p>Bạn có thể đánh giá khi kết quả công việc hoặc việc gián đoạn được xác nhận.</p>'
      + button('refresh', 'Cập nhật trạng thái', { disabled: view.busy }) + '</section>';
  }
  if (data.state === 'published') {
    return identity + '<section class="card review-panel"><h3>Đánh giá đã công bố</h3>'
      + ratingSummary(data) + '<p class="review-deadline">' + html(formatter.format(new Date(data.published_at))) + '</p></section>';
  }
  if (data.state === 'closed' || now >= Date.parse(data.deadline)) {
    return identity + '<section class="card review-panel"><h3>Đã hết thời hạn đánh giá</h3>'
      + button('refresh', 'Cập nhật trạng thái', { disabled: view.busy }) + '</section>';
  }
  if (data.state === 'submitted') {
    return identity + '<section class="card review-panel"><h3>Đã gửi đánh giá</h3>'
      + ratingSummary(data) + deadline(data, now) + '<p>' + rules + '</p>'
      + button('refresh', 'Cập nhật trạng thái', { disabled: view.busy }) + '</section>';
  }
  const control = view.confirm
    ? '<section class="card review-panel"><h3>Xác nhận gửi ' + html(view.score) + ' sao</h3>'
      + '<p>Đánh giá được lưu sau khi bạn xác nhận.</p><div class="recruitment-pair">'
      + button('cancel', 'Quay lại', { disabled: view.busy })
      + button('submit', 'Xác nhận gửi', { primary: true, disabled: view.busy }) + '</div></section>'
    : '<section class="card review-panel">' + starGroup(view.score) + deadline(data, now) + '<p>' + rules + '</p></section>'
      + button('prepare', 'Gửi đánh giá', { primary: true, disabled: !view.score || view.busy });
  return identity + control;
}

export function renderReview(view) {
  const now = Date.parse(view.data?.server_now) + Math.max(0, Date.now() - (view.loadedAt ?? Date.now()));
  return '<div class="sheet-form" data-review-view>'
    + (view.back ? button('back', 'Về công việc', { disabled: view.busy }) : '')
    + (view.error ? '<p role="alert" class="form-error" tabindex="-1">' + html(view.error) + '</p>' : '')
    + (view.busy ? '<p class="review-deadline" role="status">Đang xử lý…</p>' : '')
    + (view.data ? details(view, now) : (!view.busy ? button('refresh', 'Tải lại') : '')) + '</div>';
}

export function createReviews({ sheet, body, show, setTitle, repository, owner, connectionMessage }) {
  let active;
  const current = view => active === view && sheet.open && owner() === view.owner;

  function paint(view, focus) {
    if (!current(view)) return;
    setTitle(titles[view.data?.target_role] ?? 'Đánh giá');
    body.innerHTML = renderReview(view);
    if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
  }

  async function refresh(view, send = false) {
    if (!current(view) || view.busy) return;
    const repo = repository();
    view.error = '';
    view.busy = true;
    paint(view);
    try {
      const data = await (send ? repo.submit(view.owner, view.id, view.score) : repo.read(view.owner, view.id));
      if (!current(view)) return;
      view.data = data;
      view.loadedAt = Date.now();
      view.confirm = false;
    } catch (error) {
      if (!current(view)) return;
      view.error = errors[error?.message] ?? connectionMessage(error, 'Chưa thể kiểm tra đánh giá. Hãy thử lại.');
      if (send) {
        // Recover a committed submission after a lost response without issuing another write.
        try {
          const latest = await repo.read(view.owner, view.id);
          if (!current(view)) return;
          view.data = latest;
          view.loadedAt = Date.now();
          view.confirm = false;
          if (latest.own_stars === view.score) view.error = '';
        } catch {
          // Keep the original status and explicit retry available.
        }
      }
    } finally {
      view.busy = false;
      paint(view, view.error ? '[role="alert"]' : undefined);
    }
  }

  function open(id, back) {
    if (!owner()) return;
    const view = { id, back, owner: owner(), busy: false, score: 0, confirm: false };
    active = view;
    show('Đánh giá', renderReview({ ...view, busy: true }));
    void refresh(view);
  }

  function leave() { active = null; }

  body.addEventListener('change', event => {
    const view = active;
    if (!view || view.busy || event.target.name !== 'review-stars') return;
    view.score = Number(event.target.value);
    paint(view, 'input[value="' + view.score + '"]');
  });
  body.addEventListener('click', event => {
    const view = active;
    const action = event.target.closest('[data-review]')?.dataset.review;
    if (!view || !action || view.busy) return;
    switch (action) {
      case 'back': view.back(); break;
      case 'refresh': void refresh(view); break;
      case 'prepare':
        if (!stars.includes(view.score)) return;
        view.confirm = true;
        paint(view, '[data-review="submit"]');
        break;
      case 'cancel':
        view.confirm = false;
        paint(view, 'input:checked');
        break;
      case 'submit':
        if (view.confirm && stars.includes(view.score)) void refresh(view, true);
        break;
    }
  });
  sheet.addEventListener('close', () => { if (!sheet.open) leave(); });
  return { open, leave };
}
