import { availabilityEnd, shiftDays, suggestedEnd, timeInVietnam, todayInVietnam } from '../domain/calendar.js';

export function liveAvailabilityEnd(day, time, now = new Date()) {
  if (day !== todayInVietnam(now)) return null;
  return time === '00:00'
    ? availabilityEnd(shiftDays(day, 1), time, now)
    : availabilityEnd(day, time, now);
}

export function liveAvailabilityForm(now = new Date()) {
  const time = timeInVietnam(now) === '23:59' ? '00:00' : suggestedEnd(now);
  return `<form class="sheet-form" data-form="live-availability" data-day="${todayInVietnam(now)}" novalidate>
    <label class="field">Bạn rảnh đến mấy giờ?
      <input type="time" name="until" value="${time}" required>
    </label>
    <p class="sheet-note">Giờ Việt Nam. Chọn 00:00 để kết thúc lúc nửa đêm.</p>
    <p class="sheet-note">Ứng dụng sẽ xin vị trí hiện tại một lần để tìm việc gần bạn. Chế độ này tự tắt khi hết giờ và không thay đổi lịch làm việc.</p>
    <p class="form-error" role="alert"></p>
    <button class="button primary" type="submit">Bật và dùng vị trí hiện tại</button>
  </form>`;
}
