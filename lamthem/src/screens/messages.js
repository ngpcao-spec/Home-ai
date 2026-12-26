import { icon } from '../components/icons.js';
import { participantAvatar } from '../components/participant-avatar.js';
import { escapeHtml } from '../utils/html.js';

export function renderMessageCenter(threads = [], accepted = {}) {
  const unread = new Set(threads.map(item => item.conversation));
  const conversations = [
    ...threads.map(item => ({ id: item.conversation, title: item.activity, unread: true })),
    ...(accepted.items ?? []).filter(item => item.state === 'accepted' && !unread.has(item.id))
      .map(item => ({ id: item.id, title: item.activity, subtitle: item.requester })),
  ];
  const rows = conversations.map(item => `<li>
    <button class="jade-conversation${item.unread ? ' jade-conversation-unread' : ''}" type="button" data-action="chat-open" data-value="${escapeHtml(item.id)}">
      ${participantAvatar(item.id, { className: 'jade-thread-icon', fallback: 'chat' })}
      <span><strong>${escapeHtml(item.title || 'Công việc')}</strong>
      <small>${item.unread ? 'Tin nhắn mới' : escapeHtml(item.subtitle || 'Cuộc trò chuyện của công việc')}</small></span>
      ${icon('chevronRight')}
    </button></li>`).join('');
  return `<section class="jade-message-center">
    <h1 class="page-title">Tin nhắn</h1>
    ${rows ? '<ul class="jade-conversations">' + rows + '</ul>' : !accepted.loading && !accepted.error
      ? '<p class="card account-empty">Chưa có cuộc trò chuyện. Bạn có thể nhắn tin khi công việc được xác nhận.</p>' : ''}
    ${accepted.loading ? '<p role="status">Đang tải các cuộc trò chuyện…</p>' : ''}
    ${accepted.error ? `<p role="alert">Chưa tải được các công việc đã nhận.
      <button class="text-button" type="button" data-action="messages-refresh">Thử lại</button></p>` : ''}
    ${accepted.next ? '<button class="button outline" type="button" data-action="messages-more">Xem thêm</button>' : ''}
    <button class="button jade-action-secondary" type="button" data-action="recruitment-posted">${icon('briefcase')} Tin nhắn theo công việc đã đăng</button>
  </section>`;
}
