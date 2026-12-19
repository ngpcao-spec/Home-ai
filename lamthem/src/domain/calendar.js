export const TIME_ZONE = 'Asia/Ho_Chi_Minh';
export const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ Nhật'];
export const SHORT_WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
});
const localClock = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function todayInVietnam(now = new Date()) {
  const parts = Object.fromEntries(localDay.formatToParts(now).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export const timeInVietnam = instant => localClock.format(instant);
export const timeRange = ({ start, end }) => `${start} – ${end}`;

function dayDate(day) {
  return new Date(`${day}T00:00:00Z`);
}

function dateKey(date) {
  return date.toISOString().slice(0, 10);
}

export function isDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = dayDate(day);
  return Number.isFinite(date.getTime()) && dateKey(date) === day;
}

export function shiftDays(day, amount) {
  const date = dayDate(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return dateKey(date);
}

export function shiftMonths(day, amount) {
  const date = dayDate(day);
  const desired = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + amount);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(desired, lastDay));
  return dateKey(date);
}

export function weekdayIndex(day) {
  return (dayDate(day).getUTCDay() + 6) % 7;
}

export function weekDays(day) {
  const monday = shiftDays(day, -weekdayIndex(day));
  return Array.from({ length: 7 }, (_, index) => shiftDays(monday, index));
}

export function monthDays(day) {
  const first = `${day.slice(0, 7)}-01`;
  const offset = weekdayIndex(first);
  const numberOfDays = dayDate(shiftDays(shiftMonths(first, 1), -1)).getUTCDate();
  const cells = Math.ceil((numberOfDays + offset) / 7) * 7;
  return Array.from({ length: cells }, (_, index) => shiftDays(first, index - offset));
}

export function monthLabel(day) {
  const [year, month] = day.split('-');
  return `Tháng ${Number(month)}, ${year}`;
}

export function shortDate(day) {
  const [, month, date] = day.split('-');
  return `${Number(date)}/${Number(month)}`;
}

export const longDate = day => `${WEEKDAYS[weekdayIndex(day)]}, ${shortDate(day)}`;

export function relativeDate(day, today) {
  if (day === today) return 'Hôm nay';
  if (day === shiftDays(today, 1)) return 'Ngày mai';
  return longDate(day);
}

export const isTime = time => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
export const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const twoDigits = number => String(number).padStart(2, '0');

export function timeAt(minutes) {
  return `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}`;
}

// Vietnam uses UTC+07:00 year-round. The ISO offset keeps parsing independent of the device zone.
export function vietnamInstant(day, time) {
  return Date.parse(`${day}T${time}:00+07:00`);
}

export function availabilityEnd(day, time, now) {
  if (!isDay(day) || !isTime(time)) return null;
  const expiry = vietnamInstant(day, time);
  return expiry > now ? expiry : null;
}

export function suggestedEnd(now) {
  const current = minutesOf(timeInVietnam(now));
  return current < 22 * 60 ? '22:00' : timeAt(Math.min(23 * 60 + 59, current + 60));
}

export function isSlot(slot) {
  return Boolean(slot && isDay(slot.day) && isTime(slot.start) && isTime(slot.end) && slot.start < slot.end);
}

export const overlaps = (left, right) => left.start < right.end && right.start < left.end;

function subtractBookings(available, booked) {
  return booked.reduce((ranges, booking) => ranges.flatMap(range => {
    if (!overlaps(range, booking)) return [range];
    const before = range.start < booking.start ? [{ start: range.start, end: booking.start }] : [];
    const after = booking.end < range.end ? [{ start: booking.end, end: range.end }] : [];
    return [...before, ...after];
  }), available);
}

function mergeRanges(ranges) {
  const merged = [];
  for (const range of ranges.sort((left, right) => left.start.localeCompare(right.start))) {
    const previous = merged.at(-1);
    if (previous && previous.end >= range.start) {
      if (range.end > previous.end) previous.end = range.end;
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return merged;
}

export function daySchedule(day, { accepted, weekly, available, exceptions }, extraSlots) {
  const booked = accepted.filter(job => job.day === day).map(job => ({ ...job, type: 'booked' }));
  const ranges = exceptions?.[day] ?? [
    ...weekly[weekdayIndex(day)],
    ...available.filter(slot => slot.day === day),
    ...extraSlots.filter(slot => slot.day === day),
  ];
  const free = mergeRanges([...ranges]);
  const open = subtractBookings(free, booked).map(slot => ({ ...slot, type: 'available' }));
  return [...booked, ...open].sort((left, right) => left.start.localeCompare(right.start));
}

export function sortedSlots(slots) {
  const ordered = slots.slice().sort((a,b) => a.start.localeCompare(b.start));
  for (const [i, slot] of ordered.entries()) {
    if (!isTime(slot.start) || !(isTime(slot.end) || slot.end === '24:00') || slot.start >= slot.end)
      throw new Error('Giờ kết thúc phải sau giờ bắt đầu. Nếu qua đêm, hãy chia lịch tại 00:00.');
    if (i && ordered[i-1].end > slot.start) throw new Error('Các khung giờ không được trùng nhau.');
  }
  return ordered;
}
