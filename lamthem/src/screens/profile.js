import { meta, photo, rowButton } from '../components/cards.js';
import { icon } from '../components/icons.js';
import { ratingText } from '../utils/html.js';

export const PROFILE_SECTIONS = [
  { id: 'info', title: 'Thông tin cá nhân', glyph: 'person' },
  { id: 'rates', title: 'Công việc và mức lương', glyph: 'briefcase' },
  { id: 'radius', title: 'Phạm vi di chuyển', glyph: 'pin' },
  { id: 'income', title: 'Thu nhập', glyph: 'coins' },
  { id: 'favorites', title: 'Người yêu thích', glyph: 'heart' },
  { id: 'bank', title: 'Mã QR ngân hàng', glyph: 'qr' },
  { id: 'settings', title: 'Cài đặt', glyph: 'settings' },
];

function profileRating(label, rating) {
  return `<div class="profile-rating">
    <strong aria-label="${ratingText(rating)} sao">${icon('star')} ${ratingText(rating)}</strong>
    <span>${label}</span>
  </div>`;
}

export function renderProfile({ profile }) {
  return `<h1 class="page-title">Cá nhân</h1>
    <div class="profile-layout">
      <section class="card profile-card" aria-labelledby="profile-name">
        <div class="profile-identity">
          ${photo(profile.photo, 'profile-photo')}
          <div>
            <h2 id="profile-name">${profile.name}</h2>
            ${meta('pin', profile.city)}
          </div>
        </div>
        <div class="profile-ratings">
          ${profileRating('Đi làm', profile.workingRating)}
          ${profileRating('Thuê người', profile.hiringRating)}
        </div>
      </section>
      <div class="card profile-menu">
        ${PROFILE_SECTIONS.map(section => rowButton({
          glyph: section.glyph,
          label: section.title,
          detail: section.id === 'radius' ? `${profile.radius} km` : '',
          action: 'profile-section',
          value: section.id,
        })).join('')}
      </div>
    </div>`;
}
