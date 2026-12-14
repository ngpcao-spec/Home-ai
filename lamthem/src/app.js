import { icon } from './components/icons.js';
import { availabilityEnd, daySchedule, isSlot, overlaps, shiftDays, shiftMonths, todayInVietnam, vietnamInstant } from './domain/calendar.js';
import { getDemoData } from './mock/demo-data.js';
import { renderCalendar } from './screens/calendar.js';
import { availabilityLabel, renderHome } from './screens/home.js';
import { JOB_TABS, renderJobs } from './screens/jobs.js';
import { PROFILE_SECTIONS, renderProfile } from './screens/profile.js';
import {
  availabilitySheet, historySheet, jobSheet, locationSheet, notificationsSheet, profileSheet, searchSheet, slotSheet, weeklySheet,
} from './screens/sheets.js';
import { createDemoStore, SCREENS, STORAGE_KEY } from './services/demo-store.js';
import { previewSearch } from './services/search-preview.js';

const tabs = [
  { id: 'home', label: 'Trang chủ', glyph: 'home' },
  { id: 'jobs', label: 'Công việc', glyph: 'briefcase' },
  { id: 'calendar', label: 'Lịch làm việc', glyph: 'calendar' },
  { id: 'profile', label: 'Cá nhân', glyph: 'person' },
];

const store = createDemoStore();
const main = document.querySelector('#screen');
const navigation = document.querySelector('#navigation');
const sheet = document.querySelector('#sheet');
const sheetTitle = document.querySelector('#sheet-title');
const sheetBody = document.querySelector('#sheet-body');
const closeSheetButton = document.querySelector('#sheet-close');
const toast = document.querySelector('#toast');
let data = getDemoData();
const calendar = { day: shiftDays(data.today, 1), mode: 'week' };
let screen;
let jobsTab = 'invitations';
let request = '';
let clockTimer;
let toastTimer;

navigation.innerHTML = `<div class="nav-inner">
  ${tabs.map(({ id, label, glyph }) => `<a href="#/${id}" data-screen="${id}">
    <span class="nav-icon">${icon(glyph)}</span><span>${label}</span>
  </a>`).join('')}
</div>`;
document.querySelector('#header-actions').innerHTML = `<button class="icon-button notification-button" type="button"
  data-action="notifications" aria-label="Thông báo">${icon('bell')}<span class="notification-dot" aria-hidden="true"></span></button>`;
closeSheetButton.innerHTML = icon('close');
const notificationsButton = document.querySelector('[data-action="notifications"]');

function renderScreen() {
  const state = store.read();
  if (screen === 'home') main.innerHTML = renderHome(data, state, request);
  if (screen === 'jobs') main.innerHTML = renderJobs(data, jobsTab);
  if (screen === 'calendar') main.innerHTML = renderCalendar(data, calendar, state.slots);
  if (screen === 'profile') main.innerHTML = renderProfile(data);
}

function showRoute(initial = false) {
  const candidate = location.hash.slice(2);
  const next = location.hash.startsWith('#/') && SCREENS.includes(candidate) ? candidate : store.read().screen;
  if (location.hash !== `#/${next}`) history.replaceState(null, '', `#/${next}`);
  if (next === screen) return;

  if (sheet.open) sheet.close();
  screen = next;
  store.update({ screen });
  document.title = `${tabs.find(tab => tab.id === screen).label} · Làm Thêm`;
  renderScreen();
  for (const link of navigation.querySelectorAll('[data-screen]')) {
    if (link.dataset.screen === screen) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (!initial) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  }
}

function refreshClock() {
  clearTimeout(clockTimer);
  const now = Date.now();
  if (todayInVietnam(new Date(now)) !== data.today) {
    const wasTomorrow = calendar.day === shiftDays(data.today, 1);
    data = getDemoData(new Date(now));
    if (wasTomorrow) calendar.day = shiftDays(data.today, 1);
    renderScreen();
  }
  let until = store.read().availabilityUntil;
  if (until && until <= now) {
    store.update({ availabilityUntil: null });
    until = null;
  }
  const control = document.querySelector('#availability-switch');
  if (control) {
    const caption = document.querySelector('#availability-caption');
    control.setAttribute('aria-checked', String(Boolean(until)));
    caption.dataset.active = String(Boolean(until));
    caption.textContent = availabilityLabel(until, new Date(now));
  }
  const midnight = vietnamInstant(shiftDays(data.today, 1), '00:00');
  clockTimer = setTimeout(refreshClock, Math.max(1, Math.min(until ?? midnight, midnight) - now));
}

function refreshNotifications() {
  const unread = !store.read().notificationsRead;
  notificationsButton.dataset.unread = String(unread);
  notificationsButton.setAttribute('aria-label', unread ? 'Thông báo, có thông báo mới' : 'Thông báo');
}

function showSheet(title, content) {
  sheetTitle.textContent = title;
  sheetBody.innerHTML = content;
  sheetBody.scrollTop = 0;
  if (!sheet.open) sheet.showModal();
  closeSheetButton.focus({ preventScroll: true });
}

function announce(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 4300);
}

function openJob(id) {
  for (const [type, title] of [
    ['invitations', 'Lời mời làm việc'],
    ['accepted', 'Chi tiết công việc'],
    ['posted', 'Chi tiết nhu cầu tuyển'],
  ]) {
    const job = data[type].find(item => item.id === id);
    if (job) {
      showSheet(title, jobSheet(job, type, data.today));
      return;
    }
  }
}

function changeJobsTab(next) {
  jobsTab = next;
  renderScreen();
  document.querySelector(`#job-tab-${next}`).focus({ preventScroll: true });
}

function updateCalendar(control, day = calendar.day) {
  calendar.day = day;
  renderScreen();
  const replacement = control.dataset.action === 'calendar-day'
    ? main.querySelector('[data-action="calendar-day"][aria-pressed="true"]')
    : [...main.querySelectorAll(`[data-action="${control.dataset.action}"]`)]
      .find(button => button.dataset.value === control.dataset.value);
  if (replacement && !replacement.disabled) replacement.focus({ preventScroll: true });
  else if (replacement) main.querySelector('.month-toggle').focus({ preventScroll: true });
}

const actions = {
  skip: () => main.focus(),
  close: () => sheet.close(),
  location: () => showSheet('Khu vực làm việc', locationSheet(data.profile)),
  notifications() {
    store.update({ notificationsRead: true });
    refreshNotifications();
    showSheet('Thông báo', notificationsSheet(data));
  },
  microphone() {
    showSheet('Nhập bằng giọng nói', `<p>Bản dùng thử hỗ trợ nhập bằng bàn phím.</p>
      <button class="button primary" type="button" data-action="type-request">Nhập yêu cầu</button>`);
  },
  'type-request'() {
    sheet.close();
    main.querySelector('#request').focus();
  },
  availability() {
    if (store.read().availabilityUntil > Date.now()) {
      store.update({ availabilityUntil: null });
      refreshClock();
      announce('Đã tắt chế độ nhận việc ngay.');
      return;
    }
    showSheet('Sẵn sàng làm việc', availabilitySheet(new Date(), data.profile));
  },
  job: control => openJob(control.dataset.value),
  'jobs-tab': control => changeJobsTab(control.dataset.value),
  history: () => showSheet('Lịch sử công việc', historySheet(data.completed)),
  'calendar-mode'(control) {
    calendar.mode = calendar.mode === 'week' ? 'month' : 'week';
    updateCalendar(control);
  },
  'calendar-step'(control) {
    const direction = Number(control.dataset.value);
    const next = calendar.mode === 'week' ? shiftDays(calendar.day, direction * 7) : shiftMonths(calendar.day, direction);
    updateCalendar(control, next);
  },
  'calendar-day': control => updateCalendar(control, control.dataset.value),
  'calendar-today': control => updateCalendar(control, data.today),
  'add-slot': () => showSheet('Thêm giờ rảnh', slotSheet(calendar.day, data.today)),
  weekly: () => showSheet('Lịch rảnh hằng tuần', weeklySheet(data.weekly)),
  'profile-section'(control) {
    const section = PROFILE_SECTIONS.find(item => item.id === control.dataset.value);
    showSheet(section.title, profileSheet(section.id, data));
  },
};

function setFormError(form, message) {
  form.querySelector('.form-error').textContent = message;
}

const forms = {
  search(form, values) {
    const text = String(values.get('request')).trim();
    if (!text) {
      setFormError(form, 'Hãy mô tả công việc bạn cần người làm.');
      form.elements.request.setAttribute('aria-invalid', 'true');
      form.elements.request.focus();
      return;
    }
    form.elements.request.blur();
    showSheet('Xem trước yêu cầu', searchSheet(text, previewSearch(text, data.workers)));
  },
  availability(form, values) {
    const now = Date.now();
    const time = `${values.get('hour')}:${values.get('minute')}`;
    const expiry = availabilityEnd(todayInVietnam(new Date(now)), time, now);
    if (!expiry) {
      setFormError(form, 'Hãy chọn giờ kết thúc muộn hơn hiện tại trong hôm nay.');
      return;
    }
    store.update({ availabilityUntil: expiry });
    sheet.close();
    refreshClock();
    announce('Đã bật chế độ nhận việc ngay.');
  },
  slot(form, values) {
    const slot = { day: values.get('date'), start: values.get('start'), end: values.get('end') };
    const today = todayInVietnam();
    if (!isSlot(slot) || slot.day < today) {
      setFormError(form, 'Hãy chọn ngày từ hôm nay và giờ kết thúc sau giờ bắt đầu.');
      return;
    }
    const { slots } = store.read();
    if (daySchedule(slot.day, data, slots).some(existing => overlaps(slot, existing))) {
      setFormError(form, 'Khung giờ này trùng với công việc hoặc giờ rảnh đã có.');
      return;
    }
    store.update({ slots: [...slots, slot] });
    calendar.day = slot.day;
    sheet.close();
    renderScreen();
    main.querySelector('[data-action="add-slot"]').focus({ preventScroll: true });
    announce('Đã lưu giờ rảnh.');
  },
};

document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) actions[control.dataset.action]?.(control);
});
document.addEventListener('submit', event => {
  const form = event.target;
  if (!forms[form.dataset.form]) return;
  event.preventDefault();
  forms[form.dataset.form](form, new FormData(form));
});
document.addEventListener('input', event => {
  const input = event.target;
  if (!input.form?.dataset.form) return;
  setFormError(input.form, '');
  if (input.id === 'request') {
    request = input.value;
    input.removeAttribute('aria-invalid');
  }
});
document.addEventListener('change', event => {
  const form = event.target.form;
  if (form?.dataset.form !== 'availability') return;
  const { hour, minute } = form.elements;
  document.querySelector('#availability-end-text').textContent = `Hôm nay, đến ${hour.value}:${minute.value}`;
});
main.addEventListener('keydown', event => {
  if (event.target.dataset.action !== 'jobs-tab') return;
  const index = JOB_TABS.findIndex(tab => tab.id === jobsTab);
  const indices = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: JOB_TABS.length - 1 };
  if (!Object.hasOwn(indices, event.key)) return;
  event.preventDefault();
  const next = (indices[event.key] + JOB_TABS.length) % JOB_TABS.length;
  changeJobsTab(JOB_TABS[next].id);
});
sheet.addEventListener('click', event => {
  if (event.target === sheet) sheet.close();
});
window.addEventListener('hashchange', () => showRoute());
window.addEventListener('pageshow', refreshClock);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshClock();
});
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY) return;
  refreshClock();
  refreshNotifications();
  if (screen === 'calendar') renderScreen();
});

const viewport = window.visualViewport;
const viewportStyles = document.querySelector('#lamthem-styles')?.sheet?.cssRules[0]?.style;
function syncViewport() {
  const height = viewport?.height ?? window.innerHeight;
  const clippedBottom = viewport?.scale === 1 ? Math.max(0, window.innerHeight - height - viewport.offsetTop) : 0;
  viewportStyles?.setProperty('--viewport-height', `${height}px`);
  viewportStyles?.setProperty('--viewport-bottom', `${clippedBottom}px`);
}
viewport?.addEventListener('resize', syncViewport);
viewport?.addEventListener('scroll', syncViewport);
window.addEventListener('resize', syncViewport);
syncViewport();

showRoute(true);
refreshClock();
refreshNotifications();
