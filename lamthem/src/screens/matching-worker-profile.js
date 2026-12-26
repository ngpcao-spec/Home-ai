import { icon } from '../components/icons.js';
import { googleAvatar } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';

const candidateKey = /^[0-9a-f]{64}$/;
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const activityIcons = { food: 'utensils', hotel: 'briefcase', home: 'home', event: 'people',
  shop: 'bag', handling: 'box', delivery: 'box', education: 'list', media: 'photo', office: 'list' };

export const workerName = worker => html(worker.name || 'Ứng viên Làm Thêm');

export function workerPhoto(worker, eager = false) {
  const url = googleAvatar(worker.avatar);
  const avatar = url ? '<img src="' + html(url)
    + '" alt="" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" referrerpolicy="no-referrer">' : '';
  const target = !worker.unavailable && candidateKey.test(worker.id ?? '') ? ' data-match-photo="' + html(worker.id) + '"' : '';
  return '<span class="match-photo"' + target + '>' + icon('person') + avatar + '</span>';
}

export function workerRating(worker) {
  if (worker.rating === null || !worker.review_count) return '<span class="badge">Mới</span>';
  return '<span class="match-rating">' + icon('star') + ' <strong>' + number.format(worker.rating) + '</strong> · '
    + html(worker.review_count) + ' đánh giá</span>';
}

export function workerDistance(worker) {
  return worker.distance_m === 0 ? 'Đường chim bay dưới 0,5 km'
    : 'Đường chim bay khoảng ' + number.format(worker.distance_m / 1000) + ' km';
}

export function workerFavorite(worker, busy) {
  const name = workerName(worker);
  return '<button class="icon-button match-heart" type="button" data-match-action="favorite" value="'
    + html(worker.id) + '" aria-pressed="' + Boolean(worker.favorite) + '" aria-label="'
    + (worker.favorite ? 'Bỏ yêu thích ' : 'Thêm vào yêu thích ') + name + '"' + (busy ? ' disabled' : '')
    + '>' + icon('heart') + '</button>';
}

export const workerProfileTitle = 'Hồ sơ người làm';

function declaredActivities(activities) {
  if (!activities.length) return '';
  const rows = activities.map(item => '<li>' + icon(Object.hasOwn(activityIcons, item.category) ? activityIcons[item.category] : 'briefcase')
    + '<div><strong>' + html(item.label) + '</strong>'
    + (item.experience ? '<span class="worker-profile-experience">Kinh nghiệm: ' + html(item.experience) + '</span>' : '')
    + '</div></li>').join('');
  return '<section class="worker-profile-activities"><h3>Hoạt động đã khai báo</h3><ul>' + rows + '</ul></section>';
}

export function renderWorkerProfile(state) {
  const { info, status, candidate } = state.profile;
  const selected = state.selected.has(candidate.id);
  const filtered = state.mode === 'favorites' && !state.expand && !candidate.favorite;
  const back = '<button class="button outline" type="button" data-match-action="back-profile"'
    + (state.busy ? ' disabled' : '') + '>' + icon('chevronLeft') + ' Quay lại danh sách</button>';
  let content;
  let select = '';
  if (status === 'loading') {
    content = '<div class="worker-profile-loading" role="status"><span></span>Đang tải hồ sơ…</div>';
  } else if (status === 'unavailable') {
    content = '<p class="worker-profile-note" role="status">' + icon('info')
      + ' Người này không còn phù hợp với yêu cầu hiện tại.</p>';
  } else if (status === 'error') {
    content = '<p class="form-error" role="alert">Chưa thể tải hồ sơ. Vui lòng kiểm tra kết nối.</p>'
      + '<button type="button" class="button outline" data-match-action="retry-profile">Thử lại</button>';
  } else {
    const completed = Number.isSafeInteger(info.completed_count) ? '<div><dt>Công việc đã hoàn thành</dt><dd>'
      + number.format(info.completed_count) + '</dd></div>' : '';
    const eligibilityNote = filtered ? 'Người này đã được bỏ khỏi danh sách yêu thích.'
      : !info.selectable && state.mode !== 'auto' ? 'Hiện không thể chọn người này cho yêu cầu.' : '';
    content = '<div class="worker-profile-identity">' + workerPhoto(info, true)
      + '<h3>' + workerName(info) + '</h3>' + workerFavorite(candidate, state.busy) + '</div>'
      + '<div class="worker-profile-fit"><strong>' + icon('check') + ' Phù hợp với yêu cầu này</strong>'
      + '<span>' + icon('pin') + ' ' + workerDistance(info) + '</span></div>'
      + '<dl class="worker-profile-reputation"><div><dt>Đánh giá người làm</dt><dd>'
      + workerRating(info) + '</dd></div>' + completed + '</dl>' + declaredActivities(info.activities)
      + (eligibilityNote ? '<p class="worker-profile-note" role="status">' + icon('info') + ' ' + eligibilityNote + '</p>' : '');
    if (info.selectable || selected) {
      const label = status === 'checking' ? 'Đang kiểm tra…' : selected ? 'Bỏ chọn người này' : 'Chọn người này';
      const symbol = selected ? 'close' : 'check';
      select = '<button class="button ' + (selected ? 'outline' : 'primary')
        + '" type="button" data-match-action="select-profile"' + (state.busy || (filtered && !selected) ? ' disabled' : '')
        + '>' + icon(symbol) + ' ' + label + '</button>';
    }
  }
  return '<section class="sheet-form match-view worker-profile" data-recruitment-view="matching" data-worker-profile>'
    + content + (state.error ? '<p class="form-error" role="alert">' + html(state.error) + '</p>' : '')
    + '<div class="worker-profile-actions">' + select + back + '</div></section>';
}
