import { WEEKDAYS, sortedSlots } from './calendar.js';
import { parseHourlyMinimum } from './worker-activities.js';
import { RADIUS_OPTIONS } from '../services/profile-repository.js';

export const registrationSteps = ['activities', 'rates', 'travel', 'availability', 'summary'];
export const registrationDraftPrefix = 'lamthem.worker-registration.v1.';

const slotsOnly = slots => sortedSlots(slots.map(({ start, end }) => ({ start, end })));
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const byId = rows => new Map(rows.map(item => [item.id, item]));
const on = rows => rows.filter(row => row.active);

export function registrationPreferences(snapshot) {
  return {
    activities: snapshot.activities.map(item => ({
      id: item.activity_id, active: item.active, rate: item.min_hourly_vnd ?? '',
    })),
    radius: snapshot.radius,
    address: snapshot.address,
    weekly: snapshot.weekly.map(slotsOnly),
  };
}

export const selectedActivities = draft => on(draft.activities);

function readPreferences(value, snapshot) {
  if (!Array.isArray(value?.activities) || !Array.isArray(value.weekly) || value.weekly.length !== WEEKDAYS.length
    || !RADIUS_OPTIONS.includes(value.radius) || typeof value.address !== 'string' || value.address.length > 240) {
    throw new Error('Invalid registration draft');
  }
  const allowed = new Set(snapshot.catalogue.map(item => item.id));
  const activities = value.activities.filter(row => allowed.has(row?.id)).map(row => {
    if (typeof row.active !== 'boolean' || typeof row.rate !== 'string' || row.rate.length > 26) {
      throw new Error('Invalid registration rate');
    }
    return { id: row.id, active: row.active, rate: row.rate };
  });
  if (byId(activities).size !== activities.length) throw new Error('Duplicate registration activity');
  return { activities, radius: value.radius, address: value.address, weekly: value.weekly.map(slotsOnly) };
}

function rebasePreferences(before, draft, latest) {
  const activities = byId(latest.activities);
  const old = byId(before.activities);
  let changedElsewhere = false;
  const keepDraft = (original, local, saved) => {
    if (same(original, local)) return saved;
    if (!same(original, saved) && !same(local, saved)) changedElsewhere = true;
    return local;
  };
  for (const row of draft.activities) {
    const value = keepDraft(old.get(row.id), row, activities.get(row.id));
    if (value) activities.set(row.id, value);
  }
  const updated = {
    activities: [...activities.values()],
    radius: keepDraft(before.radius, draft.radius, latest.radius),
    address: keepDraft(before.address, draft.address, latest.address),
    weekly: latest.weekly.map((slots, index) => keepDraft(before.weekly[index], draft.weekly[index], slots)),
  };
  return { draft: updated, changedElsewhere };
}

export function restoreRegistration(snapshot, saved, owner) {
  if (saved?.owner !== owner || !registrationSteps.includes(saved.step)) return null;
  try {
    const original = readPreferences(saved.before, snapshot);
    const draft = readPreferences(saved.draft, snapshot);
    return {
      ...rebasePreferences(original, draft, registrationPreferences(snapshot)),
      step: saved.step,
      editing: saved.editing === true,
    };
  } catch {
    return null;
  }
}

export function registrationChanges(snapshot, draft, position) {
  if (!RADIUS_OPTIONS.includes(draft.radius)) throw new Error('Hãy chọn phạm vi di chuyển.');
  const before = registrationPreferences(snapshot);
  const changes = {};
  const existing = byId(before.activities);
  const sorted = rows => rows.slice().sort((a, b) => a.activity_id.localeCompare(b.activity_id));
  const activities = draft.activities.filter(row => row.active || existing.has(row.id)).map(({ id, active, rate }) => {
    const minimum = parseHourlyMinimum(rate);
    if (minimum.error) throw new Error(minimum.error);
    return { activity_id: id, active, min_hourly_vnd: minimum.value };
  });
  const current = before.activities.map(({ id, active, rate }) => ({
    activity_id: id, active, min_hourly_vnd: parseHourlyMinimum(rate).value,
  }));
  if (!same(sorted(current), sorted(activities))) changes.activities = { revision: snapshot.revision, values: activities };
  if (draft.radius !== before.radius) changes.radius = { before: before.radius, value: draft.radius };

  const address = draft.address.trim();
  if (address && position) {
    changes.reference = { before: before.address || null, label: address, latitude: position.latitude, longitude: position.longitude };
  } else if (address && address !== before.address) {
    throw new Error('Hãy xác nhận vị trí tại địa chỉ này hoặc chọn bổ sung sau.');
  }

  const week = {};
  draft.weekly.forEach((slots, index) => {
    const valid = slotsOnly(slots);
    if (!same(before.weekly[index], valid)) week[index + 1] = { before: before.weekly[index], slots: valid };
  });
  if (Object.keys(week).length) changes.week = week;
  return changes;
}

export function changeRegistrationSlot(week, days, slot, toggle = true) {
  const equal = ({ start, end }) => start === slot.start && end === slot.end;
  const remove = toggle && days.every(day => week[day].some(equal));
  return week.map((slots, day) => {
    if (!days.includes(day)) return slots;
    if (remove) return slots.filter(current => !equal(current));
    return slots.some(equal) ? slots : slotsOnly([...slots, slot]);
  });
}
