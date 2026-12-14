import { relativeDate, timeRange } from '../domain/calendar.js';
import { escapeHtml, ratingText, vnd } from '../utils/html.js';
import { icon } from './icons.js';

export function photo(filename, className) {
  return `<img class="${className}" src="./assets/${filename}" alt="" decoding="async">`;
}

export function meta(glyph, text) {
  return `<span class="meta">${icon(glyph)}<span>${escapeHtml(text)}</span></span>`;
}

export function jobWhen(job, today) {
  return `${relativeDate(job.day, today)} · ${timeRange(job)}`;
}

export function rowButton({ glyph, label, action, value = '', detail = '' }) {
  return `<button class="row-button" type="button" data-action="${action}" data-value="${value}">
    <span class="row-icon">${icon(glyph)}</span>
    <span class="row-label">${escapeHtml(label)}</span>
    ${detail ? `<span class="row-detail">${escapeHtml(detail)}</span>` : ''}
    <span class="row-arrow">${icon('chevronRight')}</span>
  </button>`;
}

export function compactJob(job, today) {
  return `<button class="card compact-job" type="button" data-action="job" data-value="${job.id}">
    ${photo(job.photo, 'compact-photo')}
    <span class="compact-copy">
      <strong>${escapeHtml(job.title)}</strong>
      <span class="compact-time">${jobWhen(job, today)}</span>
      <span class="price">${vnd(job.pay)}</span>
    </span>
    ${icon('chevronRight')}
  </button>`;
}

export function workerList(workers) {
  if (!workers.length) return `<p class="muted">Chưa có hồ sơ phù hợp trong dữ liệu mẫu.</p>`;
  return `<ul class="item-list">
    ${workers.map(worker => `<li class="worker">
      ${photo(worker.photo, 'worker-photo')}
      <div>
        <strong>${escapeHtml(worker.name)}</strong>
        <div class="worker-meta">
          ${worker.rating ? `<span class="rating">${icon('star')} ${ratingText(worker.rating)} · ${worker.reviews} đánh giá</span>`
            : '<span class="badge">Mới</span>'}
          ${meta('pin', `${ratingText(worker.distance)} km`)}
        </div>
      </div>
    </li>`).join('')}
  </ul>`;
}
