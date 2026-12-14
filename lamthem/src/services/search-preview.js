import { activities } from '../mock/demo-data.js';
import { isTime, minutesOf } from '../domain/calendar.js';

const terms = [
  ['barista', /\b(pha che|barista|ca phe)\b/],
  ['event_service', /\b(phuc vu tiec|tiec|su kien)\b/],
  ['sales', /\b(ban hang|thu ngan)\b/],
  ['kitchen_help', /\b(phu bep|nau an)\b/],
  ['home_cleaning', /\b(don dep|ve sinh nha)\b/],
  ['restaurant_service', /\b(phuc vu|nha hang)\b/],
];

function normalizeVietnamese(value) {
  return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replaceAll('đ', 'd');
}

function parseHours(value) {
  const hours = value.match(/\b(\d{1,2})(?:\s*h([0-5]\d)?|:([0-5]\d))\s*(?:den|toi|[-–—])\s*(\d{1,2})(?:\s*h([0-5]\d)?|:([0-5]\d))\b/);
  if (!hours) return null;
  const start = `${hours[1].padStart(2, '0')}:${hours[2] ?? hours[3] ?? '00'}`;
  const end = `${hours[4].padStart(2, '0')}:${hours[5] ?? hours[6] ?? '00'}`;
  return isTime(start) && isTime(end) && start < end ? { start, end } : null;
}

export function previewSearch(text, workers) {
  const query = normalizeVietnamese(text.trim());
  const activity = terms.find(([, pattern]) => pattern.test(query))?.[0];
  const headcount = Number(query.match(/\b(\d{1,2})\s*(?:ban|nguoi|nhan vien)\b/)?.[1]) || null;
  const period = /\b(ngay mai|toi mai|sang mai|chieu mai)\b/.test(query) ? 'Ngày mai'
    : /\btoi nay\b/.test(query) ? 'Tối nay'
      : /\bhom nay\b/.test(query) ? 'Hôm nay' : null;
  const hours = parseHours(query);
  const rateText = query.match(/\b(\d{1,3}(?:[., ]\d{3})+|\d+)\s*(?:d(?:ong)?|vnd)\s*(?:\/|moi\s*)\s*gio\b/)?.[1];
  const rate = Number(rateText?.replace(/\D/g, '')) || null;
  const budget = hours && headcount && rate
    ? Math.round(rate * (minutesOf(hours.end) - minutesOf(hours.start)) / 60 * headcount)
    : null;
  return {
    activity: activities[activity] ?? null,
    headcount, period, hours, rate, budget,
    workers: workers.filter(worker => worker.skills.includes(activity)),
  };
}
