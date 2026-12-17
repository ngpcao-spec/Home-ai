import { escapeHtml } from '../utils/html.js';

const labels = {
  loading: 'Đang kiểm tra thông báo…',
  install: 'Trên iPhone hoặc iPad, mở Làm Thêm bằng Safari, chọn Chia sẻ → Thêm vào MH chính. Sau đó mở ứng dụng từ biểu tượng để bật thông báo.',
  unsupported: 'Trình duyệt này chưa hỗ trợ thông báo. Bạn vẫn có thể xem thông báo trong Làm Thêm.',
  denied: 'Bạn đã chặn thông báo. Hãy mở cài đặt thông báo của thiết bị hoặc trình duyệt để cho phép Làm Thêm.',
  unavailable: 'Thông báo trên thiết bị chưa được mở. Bạn vẫn có thể xem thông báo trong Làm Thêm.',
  off: 'Bật để nhận thông báo trên thiết bị này.',
  paused: 'Thông báo trên thiết bị đang tạm dừng. Bạn vẫn có thể xem thông báo trong Làm Thêm.',
  on: 'Thông báo đã bật trên thiết bị này.',
  working: 'Đang đăng ký thiết bị…',
  error: 'Không thể cập nhật thông báo. Vui lòng thử lại.',
};

const vietnamTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

export function pushSettings({ status = 'loading', devices = [], binding } = {}) {
  let controls = '';
  if (status === 'off') controls = '<button class="button primary" type="button" data-action="push-enable">Bật thông báo</button>';
  else if (status === 'on' || status === 'paused') controls = '<button class="button outline" type="button" data-action="push-disable">Tắt thông báo trên thiết bị này</button>';
  else if (status === 'error' || status === 'denied') controls = '<button class="button outline" type="button" data-action="push-retry">Kiểm tra lại</button>';
  const other = devices.filter(item => item.binding !== binding);
  const alternatives = other.length ? '<h3>Thiết bị khác</h3><ul class="push-devices">' + other.map(item =>
    '<li><span>' + escapeHtml(item.label) + ' · ' + vietnamTime.format(new Date(item.enrolled_at)) + '</span>' +
    '<button class="button outline" type="button" data-action="push-remove" data-value="' +
      escapeHtml(item.binding) + '">Tắt</button></li>').join('') + '</ul>' : '';
  return '<section class="card profile-card push-settings" aria-labelledby="push-title"><h2 id="push-title">Thông báo</h2>' +
    '<p role="status">' + labels[status] + '</p>' + controls + alternatives + '</section>';
}
