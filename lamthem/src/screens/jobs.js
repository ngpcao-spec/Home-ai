import { jobWhen, meta, photo, rowButton } from '../components/cards.js';
import { vnd, ratingText } from '../utils/html.js';

export const JOB_TABS = [
  { id: 'invitations', name: 'Lời mời' },
  { id: 'accepted', name: 'Đã nhận' },
  { id: 'posted', name: 'Đã đăng' },
];

function jobCard(job, today, type, index) {
  const invitation = type === 'invitations';
  const posted = type === 'posted';
  const accepted = type === 'accepted';
  const distance = invitation ? ` · ${ratingText(job.distance)} km` : '';
  const label = invitation ? 'Xem lời mời' : 'Xem chi tiết';
  return `<article class="card job-card${index > 0 ? ' job-card-secondary' : ''}">
    ${photo(job.photo, 'job-photo')}
    <div class="job-copy">
      <h2>${job.title}</h2>
      ${meta('calendar', jobWhen(job, today))}
      ${meta('pin', `${job.area}${distance}`)}
      ${posted ? `<div class="staffing">
        <span>Cần <strong>${job.needed} người</strong></span>
        <span>Đã xác nhận <strong>${job.confirmed.length}/${job.needed}</strong></span>
        <progress value="${job.confirmed.length}" max="${job.needed}" aria-label="Số người đã xác nhận"></progress>
      </div>` : `<div class="job-pay"><strong class="price">${vnd(job.pay)}</strong>
        ${accepted ? '<span class="badge">Đã nhận</span>' : ''}
      </div>`}
    </div>
    <button class="button ${invitation && index === 0 ? 'primary' : 'outline'}" type="button" data-action="job" data-value="${job.id}"
      aria-label="${label}: ${job.title}">${label}</button>
  </article>`;
}

const emptyJobs = {
  invitations: 'Bạn chưa có lời mời nào.',
  accepted: 'Bạn chưa nhận công việc nào.',
  posted: 'Bạn chưa đăng nhu cầu tuyển người.',
};

export function renderJobs(data, active, postedContent) {
  return `<h1 class="page-title">Công việc</h1>
    <div class="segmented" role="tablist" aria-label="Nhóm công việc">
      ${JOB_TABS.map(tab => `<button id="job-tab-${tab.id}" type="button" role="tab" aria-selected="${active === tab.id}"
        aria-controls="job-results" tabindex="${active === tab.id ? 0 : -1}" data-action="jobs-tab" data-value="${tab.id}">
        ${tab.name}${tab.id === 'invitations' ? ` (${data.invitations.length})` : ''}
      </button>`).join('')}
    </div>
    <div id="job-results" role="tabpanel" aria-labelledby="job-tab-${active}">
      ${active === 'posted' && postedContent ? postedContent : data[active].length ? `<div class="jobs-grid">${data[active].map((job, index) => jobCard(job, data.today, active, index)).join('')}</div>`
        : `<p class="card account-empty">${emptyJobs[active]}</p>`}
    </div>
    <div class="card history-link">
      ${rowButton({ glyph: 'clock', label: 'Lịch sử công việc', action: 'history' })}
    </div>`;
}
