import { isDay, isTime, minutesOf, shiftDays, timeInVietnam, todayInVietnam, vietnamInstant } from './calendar.js';

const maxHeadcount = 2_147_483_647;
export const EMPTY_REQUEST_SLOT = { day: '', start: '', end: '' };
const moneyFormat = new Intl.NumberFormat('vi-VN');

export function newRecruitment(description = '') {
  return {
    id: crypto.randomUUID(), revision: 0, state: 'draft',
    description, activity_code: '', headcount: '', timing: '', slots: [{ ...EMPTY_REQUEST_SLOT }],
    address: '', area: '', address_alias: '', pay_type: '', pay_vnd_per_person: '',
    requirements: '', notes: '', selection_mode: '', duration_hint_minutes: null,
  };
}

export function recruitmentAmount(value) {
  const raw = String(value).trim();
  if (!/^(?:\d{1,19}|\d{1,3}(?:\.\d{3}){1,6})$/.test(raw)) return null;
  const valueVnd = BigInt(raw.replaceAll('.', ''));
  return valueVnd > 0n && valueVnd <= 9223372036854775807n ? valueVnd : null;
}

export const recruitmentVnd = value => `${moneyFormat.format(value)} ₫`;

function slotInstants(slot) {
  if (!isDay(slot.day) || !isTime(slot.start) || !isTime(slot.end)) return null;
  const endsNextDay = slot.end === '00:00' && slot.start !== '00:00';
  const start = vietnamInstant(slot.day, slot.start);
  const end = vietnamInstant(endsNextDay ? shiftDays(slot.day, 1) : slot.day, slot.end);
  return end > start ? { start, end } : null;
}

function rangesOf(slots) {
  return slots.map(slotInstants).filter(Boolean).sort((a, b) => a.start - b.start);
}

function roundRatio(numerator, denominator) {
  return (numerator + denominator / 2n) / denominator;
}

function estimatedMinutes(request) {
  const minutes = request.slots.map(({ start, end }) => {
    if (!isTime(start) || !isTime(end) || start === end) return 0;
    const finish = end === '00:00' ? 24 * 60 : minutesOf(end);
    return Math.max(0, finish - minutesOf(start));
  });
  if (minutes.length && minutes.every(Boolean)) return minutes.reduce((sum, part) => sum + part, 0);

  const hint = request.duration_hint_minutes;
  if (request.slots.length === 1 && !request.slots[0].start && !request.slots[0].end
    && Number.isSafeInteger(hint) && hint > 0) return hint;
  return 0;
}

export function recruitmentTotals(request, { estimate = false } = {}) {
  const ranges = rangesOf(request.slots);
  const amount = recruitmentAmount(request.pay_vnd_per_person);
  const people = Number(request.headcount);
  if (!amount
    || !Number.isSafeInteger(people) || people < 1 || people > maxHeadcount
    || !['hourly', 'fixed'].includes(request.pay_type)) return null;

  const complete = ranges.length > 0 && ranges.length === request.slots.length;
  const minutes = complete
    ? ranges.reduce((total, range) => total + (range.end - range.start) / 60_000, 0)
    : estimate ? estimatedMinutes(request) : 0;
  if (!minutes) return null;
  const hourly = request.pay_type === 'hourly';
  const perPerson = hourly ? roundRatio(BigInt(minutes) * amount, 60n) : amount;
  return {
    minutes, perPerson, total: perPerson * BigInt(people),
    hourlyEquivalent: hourly ? amount : roundRatio(amount * 60n, BigInt(minutes)),
    ...(!complete && { estimated: true }),
  };
}

export function validateRecruitment(request, { confirm = false, now = Date.now() } = {}) {
  const { description, activity_code, headcount, timing, address, pay_type, pay_vnd_per_person, slots } = request;
  const errors = {};

  if (confirm && !description.trim()) errors.description = 'Hãy mô tả công việc cần người.';
  if (confirm && !activity_code) errors.activity_code = 'Hãy chọn hoạt động.';
  if ((confirm || headcount) && (!/^[1-9]\d{0,9}$/.test(String(headcount)) || Number(headcount) > maxHeadcount)) {
    errors.headcount = 'Hãy nhập số người nguyên lớn hơn 0.';
  }
  if ((confirm || timing) && !['instant', 'planned'].includes(timing)) errors.timing = 'Hãy chọn thời điểm làm việc.';
  const today = todayInVietnam(new Date(now));
  const firstDay = slots.map(slot => slot.day).filter(isDay).sort()[0];
  if (timing === 'instant' && firstDay && firstDay !== today) {
    errors.timing = 'Cần người ngay yêu cầu khung giờ đầu tiên bắt đầu hôm nay theo giờ Việt Nam. Hãy chọn Lên lịch trước nếu bắt đầu vào ngày khác.';
  }
  if (!slots.length) errors.slots = 'Hãy thêm ít nhất một khung giờ.';
  for (const [index, slot] of slots.entries()) {
    const range = slotInstants(slot);
    const completed = slot.day && slot.start && slot.end;
    if ((slot.day && !isDay(slot.day)) || (slot.start && !isTime(slot.start)) || (slot.end && !isTime(slot.end))
      || (completed && !range) || (confirm && !range)) {
      errors.slots = `Khung giờ ${index + 1} cần ngày và giờ hợp lệ, với giờ kết thúc sau giờ bắt đầu.`;
      break;
    }
    if (confirm && range.start < Math.floor(now / 60_000) * 60_000) {
      errors.slots = `Giờ bắt đầu của khung giờ ${index + 1} đã qua.`;
      break;
    }
  }
  const ranges = rangesOf(slots);
  if (ranges.some((range, index) => index > 0 && range.start < ranges[index - 1].end)) {
    errors.slots = 'Các khung giờ không được trùng nhau.';
  }
  if (confirm && !address.trim()) errors.address = 'Hãy nhập địa chỉ làm việc.';
  if ((confirm || pay_type) && !['hourly', 'fixed'].includes(pay_type)) errors.pay_type = 'Hãy chọn cách tính lương.';
  if ((confirm || pay_vnd_per_person) && !recruitmentAmount(pay_vnd_per_person)) {
    errors.pay_vnd_per_person = 'Hãy nhập số tiền nguyên lớn hơn 0 ₫.';
  }
  return errors;
}

export function recruitmentPayload(request) {
  const { description, activity_code, timing, slots, address, area, address_alias, pay_type,
    requirements, notes, selection_mode } = request;
  return {
    description, activity_code, timing, slots, address, area, address_alias, pay_type, requirements, notes, selection_mode,
    headcount: request.headcount ? Number(request.headcount) : null,
    duration_hint_minutes: request.duration_hint_minutes ?? null,
    pay_vnd_per_person: recruitmentAmount(request.pay_vnd_per_person)?.toString() ?? null,
  };
}

export function displayDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return [hours && `${hours} giờ`, remainder && `${remainder} phút`].filter(Boolean).join(' ');
}

export function civilSlot(start, end) {
  const from = new Date(start);
  const until = new Date(end);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(until.getTime())) return null;
  return { day: todayInVietnam(from), start: timeInVietnam(from), end: timeInVietnam(until) };
}
