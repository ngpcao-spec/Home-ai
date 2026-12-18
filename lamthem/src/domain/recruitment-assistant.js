import { isDay, isTime, minutesOf, shiftDays, todayInVietnam, vietnamInstant } from './calendar.js';
import { civilSlot, EMPTY_REQUEST_SLOT, newRecruitment, recruitmentAmount, validateRecruitment } from './recruitment.js';

export const templateDay = '2000-01-01';
const dayMilliseconds = 86_400_000;
const spacing = value => String(value ?? '').trim();
const daysApart = (from, to) => (Date.parse(to) - Date.parse(from)) / dayMilliseconds;

export function activitySuggestions(catalogue, query) {
  const words = simplify(query).split(/\s+/).filter(Boolean);
  return catalogue.filter(item => {
    const description = simplify([item.label, item.category, ...(item.synonyms ?? [])].join(' '));
    return words.every(word => description.includes(word));
  });
}

const simplify = text => spacing(text).toLocaleLowerCase('vi-VN').normalize('NFD')
  .replace(/\p{M}/gu, '').replaceAll('đ', 'd');

const initialActivities = ['restaurant_service', 'barista', 'kitchen_help', 'home_cleaning', 'loading', 'sales'];

export function quickActivities(catalogue, suggestions = {}) {
  const seen = new Set();
  const available = new Map(catalogue.map(activity => [activity.code, activity]));
  const habits = (suggestions.habits ?? []).filter(code => available.has(code)).slice(0, 2);
  const groups = [
    [habits, 'habit'],
    [suggestions.popular ?? [], 'popular'],
    [[...(suggestions.defaults ?? initialActivities), ...available.keys()], 'initial'],
  ];
  const choices = [];
  for (const [codes, source] of groups) {
    for (const code of codes) {
      if (!available.has(code) || seen.has(code)) continue;
      seen.add(code);
      choices.push({ ...available.get(code), source });
      if (choices.length === 6) return choices;
    }
  }
  return choices;
}

const standardHourBlocks = [
  { period: 'morning', start: '07:00', end: '12:00' },
  { period: 'afternoon', start: '12:00', end: '17:00' },
  { period: 'evening', start: '17:00', end: '22:00' },
];

export function standardHoursForDay(day, now = Date.now()) {
  return standardHourBlocks.map(block => {
    if (!isDay(day)) return { ...block, state: 'undated', refreshAt: null };
    const startsAt = vietnamInstant(day, block.start);
    const endsAt = vietnamInstant(day, block.end);
    if (endsAt <= now) return { ...block, state: 'past', refreshAt: null };
    if (startsAt <= now) return { ...block, state: 'started', refreshAt: endsAt };
    return { ...block, state: 'available', refreshAt: startsAt };
  });
}

export function hourAnswerTarget(draft, { template = false, now = Date.now() } = {}) {
  const at = template ? Date.parse(templateDay) - dayMilliseconds : now;
  const pending = draft.slots.findIndex(slot =>
    validateRecruitment({ ...draft, slots: [slot] }, { confirm: true, now: at }).slots);
  return { index: Math.max(0, pending), now: at };
}

export function quickHours(draft, suggestions = {}, options = {}) {
  if (draft.slots.length !== 1) return [];
  const [slot] = draft.slots;
  const { editing = false, now = Date.now() } = options;
  const seen = new Set();
  const groups = [
    [suggestions.usual_hours?.[draft.activity_code] ?? [], 'habit'],
    [suggestions.hours?.[draft.activity_code] ?? [], 'popular'],
  ];
  const choices = [];
  for (const [slots, source] of groups) {
    for (const { start, end } of slots) {
      if (!editing && ((slot.start && slot.start !== start) || (slot.end && slot.end !== end))) continue;
      const candidate = { ...draft, slots: [{ ...slot, start, end }] };
      if (validateRecruitment(candidate, { confirm: true, now }).slots) continue;
      const duration = (minutesOf(end) - minutesOf(start) + 1440) % 1440;
      if (!editing && draft.duration_hint_minutes && duration !== draft.duration_hint_minutes) continue;
      const key = start + '–' + end;
      if (seen.has(key)) continue;
      seen.add(key);
      choices.push({ start, end, source });
      if (choices.length === 3) return choices;
    }
  }
  return choices;
}

function statedAddress(text) {
  const match = /(?<!\p{L})địa chỉ\s*[:：]\s*([^\n;,]+)|(?:^|\s)tại\s+((?:số\s+)?\d+[a-z]?(?:\/\d+)*\s+\p{L}[^\n;,]*)/iu.exec(text);
  const address = (match?.[1] || match?.[2] || '').split(/\s+(?:trả|lương|yêu cầu|không yêu cầu|cần)\s+/iu)[0].trim();
  return address.length <= 240 ? address : '';
}

export function mergeRecruitmentSuggestion(draft, suggestion, metadata, today = todayInVietnam()) {
  const next = { ...draft };
  const activity = metadata.catalogue.find(item => item.code === suggestion?.activity_code);
  if (!next.activity_code && activity) next.activity_code = activity.code;
  const choiceOfCounts = /\d+\s*(?:hay|hoặc|[-–])\s*\d+\s*(?:người|bạn|nhân viên)/iu.test(draft.description);
  if (!next.headcount && !choiceOfCounts && Number.isInteger(suggestion?.headcount) && suggestion.headcount > 0) {
    next.headcount = String(suggestion.headcount);
  }
  if (!next.pay_type && ['hourly', 'fixed'].includes(suggestion?.pay_type)) next.pay_type = suggestion.pay_type;
  if (!next.pay_vnd_per_person && next.pay_type === suggestion?.pay_type && recruitmentAmount(suggestion?.pay_vnd_per_person)) {
    next.pay_vnd_per_person = String(suggestion.pay_vnd_per_person);
  }
  const complete = (suggestion?.slots ?? []).map(({ start, end }) => civilSlot(start, end)).filter(Boolean);
  const hints = suggestion?.slot_hints ?? [];
  if (!next.slots.some(slot => slot.day || slot.start || slot.end)) {
    const supplied = hints.length > complete.length ? hints : complete.length ? complete : hints;
    if (supplied.length) next.slots = supplied.map(({ day, start, end }) => ({
      day: isDay(day) && day >= today ? day : '', start: isTime(start) ? start : '', end: isTime(end) ? end : '',
    }));
    if (suggestion?.duration_hint_minutes) next.duration_hint_minutes = suggestion.duration_hint_minutes;
  }
  if (!next.timing) {
    if (next.slots.some(slot => slot.day > today)) next.timing = 'planned';
    else if (suggestion?.timing === 'instant') {
      next.timing = 'instant';
      if (next.slots.length === 1) next.slots = next.slots.map(slot => ({ ...slot, day: slot.day || today }));
    } else if (suggestion?.timing === 'planned' || next.slots[0].day) next.timing = 'planned';
  }
  if (!next.address) {
    const known = metadata.locations.find(location => location.alias === suggestion?.address_alias);
    next.address = known?.address || statedAddress(next.description);
    if (known) {
      next.address_alias = known.alias;
      next.area ||= known.area;
    }
  }
  next.area ||= suggestion?.area ?? '';
  next.requirements ||= (suggestion?.requirements ?? []).join('\n').slice(0, 1000);
  next.notes ||= (suggestion?.notes ?? []).join('\n').slice(0, 1000);
  return next;
}

export function requirementsSupplied(request) {
  return Boolean(request.requirements || request.notes ||
    /không\s+(?:(?:có|cần)\s+)?yêu cầu(?:\s+(?:đặc biệt|gì thêm))?/iu.test(request.description));
}

export function assistantStep(draft, catalogue, options = {}) {
  const { now = Date.now(), requirementsAnswered = false, template = false } = options;
  const checkAt = template ? Date.parse(templateDay) - dayMilliseconds : now;
  const errors = validateRecruitment(draft, { confirm: true, now: checkAt });
  if (!catalogue.some(item => item.code === draft.activity_code)) return 'activity';
  if (errors.headcount) return 'people';
  if (!template && (errors.timing || draft.slots.some(slot => !isDay(slot.day)))) return 'dates';
  if (errors.slots) return 'hours';
  if (errors.pay_type || errors.pay_vnd_per_person) return 'pay';
  if (errors.address) return 'place';
  if (!requirementsAnswered && !requirementsSupplied(draft)) return 'requirements';
  return 'summary';
}

export function recruitmentPattern(draft) {
  const slots = [...draft.slots].sort((a, b) => a.day.localeCompare(b.day) || a.start.localeCompare(b.start));
  const first = slots[0]?.day;
  if (!isDay(first) || slots.some(slot => !isDay(slot.day))) return [];
  return slots.map(slot => ({ day_offset: daysApart(first, slot.day), start: slot.start, end: slot.end }));
}

export function datesForPattern(pattern, firstDay) {
  return pattern.map(({ day_offset, start, end }) => ({ day: shiftDays(firstDay, day_offset), start, end }));
}

export function draftFromNeed(need, { edit = false, description = '' } = {}) {
  const { pattern, activity_code, headcount, timing, address, area, address_alias, pay_type,
    pay_vnd_per_person, requirements, notes, selection_mode } = need;
  const slots = edit ? datesForPattern(pattern, templateDay)
    : pattern.map(({ start, end }) => ({ day: '', start, end }));
  return { ...newRecruitment(description), activity_code, headcount: String(headcount), timing, slots,
    address, area, address_alias, pay_type, pay_vnd_per_person, requirements, notes, selection_mode };
}

export function needFromDraft(draft, radius, position) {
  const { activity_code, timing, address, area, address_alias, pay_type, requirements, notes, selection_mode } = draft;
  return {
    activity_code, headcount: Number(draft.headcount), timing, pattern: recruitmentPattern(draft),
    address: spacing(address), area: spacing(area), address_alias: spacing(address_alias), pay_type,
    pay_vnd_per_person: recruitmentAmount(draft.pay_vnd_per_person)?.toString() ?? '',
    requirements: spacing(requirements), notes: spacing(notes), selection_mode: selection_mode || 'manual',
    radius_m: Number(radius),
    position: position ? { latitude: position.latitude, longitude: position.longitude } : null,
  };
}

export function copyRecruitment(draft) {
  const copy = newRecruitment();
  const pattern = recruitmentPattern(draft);
  return {
    draft: { ...copy, activity_code: draft.activity_code, activity: draft.activity, headcount: draft.headcount,
      timing: draft.timing, slots: pattern.length ? pattern.map(({ start, end }) => ({ day: '', start, end }))
        : [{ ...EMPTY_REQUEST_SLOT }], address: draft.address, area: draft.area, address_alias: draft.address_alias,
      pay_type: draft.pay_type, pay_vnd_per_person: draft.pay_vnd_per_person, requirements: draft.requirements,
      notes: draft.notes, selection_mode: draft.selection_mode },
    pattern,
  };
}
