import { icon } from '../components/icons.js';
import { TIME_ZONE, timeInVietnam } from '../domain/calendar.js';
import { googleAvatar } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';

const day = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, dateStyle: 'short' });
const dateTime = value => day.format(new Date(value)) + ' · ' + timeInVietnam(new Date(value));
const visualStatus = {
  cancelled: 'Công việc đã hủy. Bạn vẫn có thể xem tin nhắn trước đó.',
  expired: 'Cuộc trò chuyện đã đóng. Bạn vẫn có thể xem tin nhắn trước đó.',
  paused: 'Tạm dừng gửi tin nhắn. Bạn vẫn có thể xem tin nhắn trước đó.',
};

export function chatClosure(thread) {
  if (thread.reason !== 'open') return visualStatus[thread.reason] ?? visualStatus.paused;
  return thread.closes_at ? 'Trò chuyện sẽ đóng lúc ' + dateTime(thread.closes_at) + '.'
    : 'Trò chuyện sẽ đóng 48 giờ sau khi ca cuối cùng kết thúc.';
}

export function chatThread(thread) {
  const avatar = googleAvatar(thread.avatar);
  const partner = avatar ? '<img alt="" class="chat-avatar" src="' + html(avatar) + '" referrerpolicy="no-referrer">'
    : '<span class="chat-avatar chat-avatar-placeholder">' + icon('person') + '</span>';
  const slot = thread.next_slot;
  const time = slot ? dateTime(slot.start) + ' – ' + timeInVietnam(new Date(slot.end)) : '';
  return '<section class="chat-thread" data-chat-thread><div class="chat-context">'
    + '<button class="icon-button chat-back" type="button" data-chat-command="back" aria-label="Quay lại công việc">'
    + icon('chevronLeft') + '</button>' + partner + '<div><strong>' + html(thread.name || 'Thành viên Làm Thêm')
    + '</strong><p data-chat-connection role="status">Đang kết nối…</p></div></div>'
    + '<div class="chat-mission">' + icon('briefcase') + '<div><strong>' + html(thread.activity || 'Công việc')
    + '</strong>' + (time ? '<p>' + html(time) + '</p>' : '') + '</div></div>'
    + '<div class="chat-scroll" data-chat-scroll><button class="button outline chat-older" type="button" data-chat-command="older" hidden>'
    + 'Xem tin nhắn cũ hơn</button><p data-chat-empty>Chưa có tin nhắn.</p><ol data-chat-messages role="log" aria-label="Tin nhắn"></ol></div>'
    + '<div class="chat-footer"><p class="chat-closure" data-chat-closure>' + html(chatClosure(thread)) + '</p>'
    + '<p class="form-error" data-chat-error role="alert" hidden></p><p class="chat-transfer" role="status" data-chat-transfer hidden></p>'
    + '<form data-chat-form class="chat-form" novalidate><div class="chat-preview" data-chat-preview hidden></div>'
    + '<div class="chat-composer"><input type="file" data-chat-file accept="image/jpeg,image/png,image/webp,image/heic,image/heif" hidden>'
    + '<button class="icon-button chat-pick" type="button" data-chat-command="pick" aria-label="Thêm ảnh">'
    + icon('photo') + '</button><textarea aria-label="Tin nhắn" name="message" rows="1" maxlength="2000" placeholder="Nhập tin nhắn"></textarea>'
    + '<button class="icon-button chat-send" type="submit" aria-label="Gửi tin nhắn">' + icon('send') + '</button></div></form></div></section>';
}

export function chatRow(message, partner) {
  const who = message.mine ? 'Bạn' : partner || 'Thành viên Làm Thêm';
  const photo = '<button type="button" class="chat-photo" data-chat-photo="' + html(message.id)
    + '" aria-label="Tải ảnh công việc">Tải ảnh</button>';
  return '<li class="chat-message' + (message.mine ? ' own' : '') + '" data-chat-id="' + html(message.id) + '">'
    + '<div class="chat-bubble"><span class="sr-only">' + html(who) + '</span>'
    + (message.collective ? '<strong class="chat-broadcast-label">Dặn dò chung</strong>' : '')
    + (message.photo ? photo : '<p>' + html(message.text || '') + '</p>')
    + '<time datetime="' + html(message.at) + '">' + html(dateTime(message.at)) + '</time></div></li>';
}

export function chatBroadcast(value, confirmation = false) {
  const count = '<p class="sheet-callout"><strong>' + html(value.count)
    + ' người sẽ nhận</strong><span>Gửi vào từng cuộc trò chuyện riêng.</span></p>';
  return '<section class="sheet-form" data-chat-broadcast>' + count
    + '<p class="form-error" data-chat-error role="alert">' + html(value.error || '') + '</p>'
    + (confirmation
      ? '<p class="chat-review-message">' + html(value.text) + '</p>'
        + '<div class="recruitment-pair"><button class="button outline" type="button" data-chat-command="edit-broadcast">Chỉnh sửa</button>'
        + '<button class="button primary" type="button" data-chat-command="send-broadcast">Xác nhận gửi</button></div>'
      : '<form data-chat-broadcast-form class="sheet-form" novalidate><label class="field"><span>Lời dặn</span>'
        + '<textarea name="message" rows="4" maxlength="2000">' + html(value.text || '') + '</textarea></label>'
        + '<button class="button primary" type="submit"' + (value.count > 0 ? '' : ' disabled')
        + '>Xem lại trước khi gửi</button></form>')
    + '<button type="button" class="button outline" data-chat-command="back-broadcast">Quay lại công việc</button></section>';
}
