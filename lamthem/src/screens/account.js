import { icon } from '../components/icons.js';
import { participantIdentity } from '../components/participant-avatar.js';
import { meta, rowButton } from '../components/cards.js';
import { escapeHtml } from '../utils/html.js';
import { googleAvatar, RADIUS_OPTIONS } from '../services/profile-repository.js';
import { PROFILE_SECTIONS } from './profile.js';

const googleMark = `<svg class="icon" aria-hidden="true" focusable="false" viewBox="0 0 48 48">
  <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.8-3.5 6.1-8.7 6.1-15z"/>
  <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.5l-6.6-5.1A12.1 12.1 0 0 1 13 28.7H6.2v5.3A20 20 0 0 0 24 44z"/>
  <path fill="#FBBC05" d="M13 28.7a12 12 0 0 1 0-9.4V14H6.2a20 20 0 0 0 0 20z"/>
  <path fill="#EA4335" d="M24 12c3 0 5.6 1 7.7 3l5.7-5.7A19 19 0 0 0 24 4 20 20 0 0 0 6.2 14L13 19.3A12 12 0 0 1 24 12z"/>
</svg>`;

export function renderLogin({ status, message, sandbox }) {
  const loading = status === 'checking';
  const connecting = status === 'connecting' || status === 'oauth-window';
  return `<section class="card login-card" aria-labelledby="login-title">
    <div class="login-landscape">
      <img class="city-art" src="./assets/studio-jade/calendar-mobile.webp" alt="" width="780" height="434" fetchpriority="high">
    </div>
    <div class="login-content">
      ${meta('pin', 'Nha Trang')}
      <h1 id="login-title">Chào mừng bạn đến với Làm Thêm</h1>
      ${sandbox ? '<p class="sandbox-note">Bản thử nghiệm · dùng tài khoản mẫu</p>' : ''}
      ${message ? `<p class="account-message" role="alert">${escapeHtml(message)}</p>` : ''}
      ${loading ? '<p class="account-message" role="status">Đang kiểm tra phiên đăng nhập…</p>'
        : status === 'oauth-returned' ? '<p class="account-message" role="status">Hãy đóng cửa sổ này và quay lại Làm Thêm từ biểu tượng trên màn hình chính.</p>'
        : status === 'retry' ? '<button class="button primary" type="button" data-action="retry-auth">Thử lại</button>'
          : `<button class="button google-button" type="button" data-action="sign-in" ${connecting ? 'disabled aria-busy="true"' : ''}>
            ${googleMark} <span>${connecting ? 'Đang kết nối…' : 'Đăng nhập bằng Google'}</span>
          </button>`}
      ${status === 'oauth-window' ? `<p class="account-message" role="status">Hãy hoàn tất đăng nhập trong cửa sổ Google rồi quay lại Làm Thêm.</p>
        <button class="button outline" type="button" data-action="sign-in-here">Thử đăng nhập trong cửa sổ này</button>` : ''}
    </div>
  </section>`;
}

export function renderProfileIdentity(profile, photo = {}, signingOut = false) {
  const avatar = photo.url || googleAvatar(profile.avatar_url);
  const busy = photo.busy || signingOut;
  return `<div class="profile-identity" data-profile-identity>
    <button class="profile-photo-pick" type="button" data-action="profile-photo-pick"
      aria-label="Đổi ảnh đại diện" aria-describedby="profile-photo-visibility" aria-disabled="${Boolean(busy)}">
      <span class="profile-picture">
        ${icon('person')}
        ${avatar ? `<img class="profile-photo account-avatar" src="${escapeHtml(avatar)}" referrerpolicy="no-referrer"
          alt="" decoding="async">` : ''}
      </span>
      <span class="profile-photo-caption">${icon('photo')} Đổi ảnh</span>
    </button>
    <div>
      <h2 id="profile-name">${escapeHtml(profile.display_name || 'Chưa cập nhật họ và tên')}</h2>
      ${meta('pin', [profile.area, profile.city].filter(Boolean).join(', ') || 'Chưa cập nhật khu vực')}
      ${photo.url ? `<button class="text-button profile-photo-remove" type="button" data-action="profile-photo-remove"
        aria-disabled="${Boolean(busy)}">Xóa ảnh đã tải</button>` : ''}
    </div>
  </div>`;
}

const reviewAverage = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function accountRating(label, rating) {
  return '<div class="profile-rating"><span>' + label + '</span>'
    + (rating?.count > 0 && Number.isFinite(rating.average)
      ? '<strong>' + icon('star') + ' ' + escapeHtml(reviewAverage.format(rating.average)) + '</strong><span>'
        + escapeHtml(rating.count) + ' đánh giá</span>'
      : '<strong>Mới</strong><span>0 đánh giá</span>')
    + '</div>';
}

export function renderAccountProfile(profile, { error, loading, sandbox, signingOut, signOutError, photo = {} }) {
  const heading = '<h1 class="page-title">Cá nhân</h1>';
  const signOut = `<button class="button outline account-sign-out" type="button"
    data-action="sign-out" ${signingOut ? 'disabled aria-busy="true"' : ''}>
    ${signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
  </button>${signOutError ? `<p class="form-error" role="alert">${escapeHtml(signOutError)}</p>` : ''}`;

  if (!profile) {
    return `${heading}<section class="card account-state">
      <p role="${error ? 'alert' : 'status'}">${escapeHtml(error || (loading ? 'Đang tải hồ sơ…' : 'Hồ sơ đang được chuẩn bị.'))}</p>
      ${error ? '<button class="button primary" type="button" data-action="retry-profile">Tải lại hồ sơ</button>' : ''}
    </section>${signOut}`;
  }

  const menu = PROFILE_SECTIONS.map(section => rowButton({
    glyph: section.glyph,
    label: section.title,
    detail: section.id === 'radius' ? `${profile.radius_m / 1000} km` : '',
    action: 'profile-section',
    value: section.id,
  }) + (section.id === 'radius' ? rowButton({ glyph: 'pin', label: 'Địa chỉ tham chiếu', action: 'match-reference' }) : '')).join('');

  return `${heading}
    <div class="profile-layout">
      <section class="card profile-card" aria-labelledby="profile-name">
        <div>
          ${renderProfileIdentity(profile, photo, signingOut)}
          <p class="profile-photo-visibility" id="profile-photo-visibility">Ảnh đại diện hiển thị với người cùng công việc và người tuyển phù hợp, kể cả trong danh sách yêu thích của họ.</p>
          <p class="profile-photo-message${photo.error ? ' form-error' : ''}" data-profile-photo-message
            role="status" aria-atomic="true">${escapeHtml(photo.message || '')}</p>
        </div>
        <div class="profile-ratings account-ratings">
          ${accountRating('Đánh giá khi làm việc', profile.ratings?.worker)}
          ${accountRating('Đánh giá khi thuê người', profile.ratings?.requester)}
        </div>
        ${sandbox ? '<p class="sandbox-note">Bản thử nghiệm · dữ liệu độc lập</p>' : ''}
      </section>
      <div class="account-menu">
        <a class="jade-schedule-link" href="#/calendar"><span class="jade-schedule-icon">${icon('calendar')}</span>
          <span><strong>Lịch rảnh của bạn</strong><small>Lịch làm việc và các khung giờ rảnh</small></span>${icon('chevronRight')}</a>
        <div class="card profile-menu">${menu}</div>
        ${signOut}
      </div>
    </div>`;
}

export function profileEditForm(profile, focus) {
  const optionMarkup = RADIUS_OPTIONS.map(radius =>
    `<option value="${radius}"${profile.radius_m === radius ? ' selected' : ''}>${radius / 1000} km</option>`).join('');
  const from = value => escapeHtml(value ?? '');
  return `<form class="sheet-form account-edit" data-form="profile" data-focus="${focus}" novalidate>
    <label class="field">Họ và tên<input name="name" autocomplete="name" maxlength="120" value="${from(profile.display_name)}"></label>
    <div class="phone-field">
      <label class="field">Số điện thoại<input name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="25"
        value="${from(profile.phone)}" aria-describedby="phone-note"></label>
      <span id="phone-note" class="muted">Chỉ bạn xem được số điện thoại này.</span>
    </div>
    <div class="location-fields">
      <label class="field">Thành phố<input name="city" autocomplete="address-level2" maxlength="100" value="${from(profile.city)}"></label>
      <label class="field">Khu vực<input name="area" autocomplete="address-level3" maxlength="100" value="${from(profile.area)}"></label>
    </div>
    <div class="field"><label for="profile-radius">Phạm vi di chuyển</label><select id="profile-radius" name="radius">${optionMarkup}</select></div>
    <button class="button outline" type="button" data-action="match-reference">Địa chỉ tham chiếu</button>
    <p class="form-error" role="alert"></p>
    <button class="button outline reload-profile" type="button" data-action="reload-profile" hidden>Tải lại hồ sơ</button>
    <button class="button primary" type="submit">Lưu thay đổi</button>
  </form>`;
}

export function accountSection(section) {
  const messages = {
    income: 'Chưa có khoản thu nhập nào.',
    bank: 'Chưa có mã QR ngân hàng.',
    settings: 'Ngôn ngữ · Tiếng Việt',
  };
  return `<p class="account-message">${messages[section]}</p>`;
}

export function accountFavorites(items) {
  if (!items.length) return '<p class="account-message">Chưa có người yêu thích.</p>';
  const rows = items.map(item => {
    const name = item.name || 'Ứng viên Làm Thêm';
    return `<li class="card match-favorite-row"><strong>${participantIdentity(item.id, name, { kind: 'favorite' })}</strong>
      <button class="icon-button match-heart" type="button" data-action="remove-match-favorite"
        data-value="${escapeHtml(item.id)}" aria-label="Bỏ yêu thích ${escapeHtml(name)}">${icon('heart')}</button></li>`;
  }).join('');
  return `<section data-account-favorites><ul class="sheet-form match-favorites-list">${rows}</ul>
    <p class="form-error" role="status"></p></section>`;
}
