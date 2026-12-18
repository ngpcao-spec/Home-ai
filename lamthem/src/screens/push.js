import { escapeHtml } from '../utils/html.js';

const labels = {
  loading: 'Đang kiểm tra thông báo…',
  install: 'Hãy đóng cửa sổ trình duyệt và mở lại Làm Thêm từ biểu tượng trên màn hình chính. Nếu chưa có biểu tượng, dùng Safari → Chia sẻ → Thêm vào màn hình chính và bật Mở dưới dạng ứng dụng web nếu có.',
  starting: 'Ứng dụng đang chuẩn bị nhận thông báo. Hãy kiểm tra lại sau vài giây.',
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

export function pushSettings({ status = 'loading', devices = [], binding, diagnostics } = {}, sound = {}) {
  let controls = '';
  if (status === 'off') controls = '<button class="button primary" type="button" data-action="push-enable">Bật thông báo</button>';
  else if (status === 'on' || status === 'paused') controls = '<button class="button outline" type="button" data-action="push-disable">Tắt thông báo trên thiết bị này</button>';
  else if (['error', 'denied', 'starting', 'install'].includes(status)) controls = '<button class="button outline" type="button" data-action="push-retry">Kiểm tra lại</button>';
  const other = devices.filter(item => item.binding !== binding);
  const alternatives = other.length ? '<h3>Thiết bị khác</h3><ul class="push-devices">' + other.map(item =>
    '<li><span>' + escapeHtml(item.label) + ' · ' + vietnamTime.format(new Date(item.enrolled_at)) + '</span>' +
    '<button class="button outline" type="button" data-action="push-remove" data-value="' +
      escapeHtml(item.binding) + '">Tắt</button></li>').join('') + '</ul>' : '';
  const flag = value => value == null ? '–' : value ? 'Có' : 'Không';
  const check = diagnostics ? `<details class="push-diagnostics"><summary>Kiểm tra kỹ thuật</summary>
    <ul><li>Chế độ độc lập (navigator) · ${flag(diagnostics.navigatorStandalone)}</li>
    <li>Chế độ độc lập (display-mode) · ${flag(diagnostics.mediaStandalone)}</li>
    <li>Kết nối an toàn · ${flag(diagnostics.secure)}</li>
    <li>Notification · ${flag(diagnostics.notification)}</li>
    <li>Quyền thông báo · ${escapeHtml(diagnostics.permission ?? '–')}</li>
    <li>PushManager · ${flag(diagnostics.pushManager)}</li>
    <li>Service Worker · ${flag(diagnostics.serviceWorker)}</li>
    <li>Service Worker Làm Thêm đang chạy · ${flag(diagnostics.workerActive)}</li>
    <li>Phiên bản · ${escapeHtml(diagnostics.release ?? '–')}</li></ul></details>` : '';
  const soundControls = '<div class="offer-sound-settings"><h3>Âm thanh lời mời làm việc</h3>' +
    (sound.supported ? '<p>Ứng dụng phát nhạc chuông khi mở. Khi đóng, thiết bị dùng âm báo hệ thống.</p><div><button class="button outline" type="button" ' +
      'data-action="offer-sound-toggle" aria-pressed="' + Boolean(sound.enabled) + '">' +
      (sound.enabled ? 'Tắt âm thanh' : 'Bật âm thanh') + '</button>' +
      '<button class="button outline" type="button" data-action="offer-sound-preview">Nghe thử</button></div>'
      : '<p>Thiết bị này chưa hỗ trợ âm thanh trong ứng dụng.</p>') + '</div>';
  return '<section class="card profile-card push-settings" aria-labelledby="push-title"><h2 id="push-title">Thông báo</h2>' +
    '<p role="status">' + labels[status] + '</p>' + controls + alternatives + soundControls + check + '</section>';
}
