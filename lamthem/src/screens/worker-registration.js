import { sortedSlots } from '../domain/calendar.js';
import { standardHourBlocks } from '../domain/recruitment-assistant.js';
import { parseHourlyMinimum } from '../domain/worker-activities.js';
import { changeRegistrationSlot, registrationChanges, registrationDraftPrefix, registrationPreferences,
  registrationSteps, restoreRegistration, selectedActivities } from '../domain/worker-registration.js';
import { currentPosition } from '../services/live-availability.js';
import { RADIUS_OPTIONS } from '../services/profile-repository.js';
import { registrationTitle, renderWorkerRegistration, workerCatalogueResults } from './worker-registration-view.js';

const weekdays = [0, 1, 2, 3, 4, 5, 6];
const dayGroups = { all: weekdays, weekdays: weekdays.slice(0, 5), weekend: weekdays.slice(5) };
const emptyCustom = () => ({ start: '', end: '' });
const continuedDraft = 'Bạn đang tiếp tục bản nháp.';
const defaultDays = weekly => weekdays.filter(day => weekly[day].length);
const otherRadius = radius => ![3000, 5000, 10000].includes(radius);

export function createWorkerRegistration({
  sheet, body, showSheet, repository, owner, ensureProfile, onSaved,
  storage = () => window.localStorage, geolocation = () => navigator.geolocation,
}) {
  let state;
  const key = actor => registrationDraftPrefix + actor;
  const current = value => value === state && value.actor === owner() && sheet.open
    && !!body.querySelector('[data-worker-registration]');

  function stored(actor) {
    try { return JSON.parse(storage().getItem(key(actor))); } catch { return null; }
  }

  function persist(value) {
    const before = registrationPreferences(value.snapshot);
    try {
      storage().setItem(key(value.actor), JSON.stringify({
        owner: value.actor, before, draft: value.draft, step: value.step, editing: value.editing,
      }));
    } catch { /* The open editor still retains the draft. */ }
    value.resume = null;
  }

  function paint(value, newStep = false) {
    const scroll = newStep ? 0 : body.scrollTop;
    const focused = newStep ? null : body.ownerDocument.activeElement?.closest('[data-worker-action]');
    showSheet(registrationTitle, renderWorkerRegistration(value), 'recruitment-assistant');
    body.scrollTop = scroll;
    const replacement = focused && Array.from(body.querySelectorAll('[data-worker-action]')).find(control =>
      control.dataset.workerAction === focused.dataset.workerAction && control.dataset.workerValue === focused.dataset.workerValue);
    (replacement ?? body.querySelector('[data-worker-question]'))?.focus({ preventScroll: true });
  }

  function setFeedback(value, message) {
    value.feedback = message;
    const note = body.querySelector('[data-worker-feedback]');
    if (note) {
      note.textContent = message;
      if (message) note.scrollIntoView({ block: 'nearest' });
    }
  }

  function resume(value, saved) {
    Object.assign(value, { ...saved, resume: null, viewing: false, saved: false, stale: false, position: null,
      days: defaultDays(saved.draft.weekly), addressOpen: !value.snapshot.address || saved.draft.address !== value.snapshot.address,
      otherRadius: otherRadius(saved.draft.radius), feedback: '',
      notice: saved.changedElsewhere
        ? 'Thông tin đã thay đổi. Hãy kiểm tra bản nháp trước khi xác nhận.'
        : continuedDraft,
    });
    paint(value, true);
  }

  async function open({ resumeDraft = false, edit = '' } = {}) {
    const actor = owner();
    if (!actor) return;
    const token = { actor };
    state = token;
    showSheet(registrationTitle, '<p data-worker-registration role="status">Đang tải thông tin nghề nghiệp…</p>', 'recruitment-assistant');
    try {
      const profile = await ensureProfile();
      if (!current(token)) return;
      if (!profile) throw new Error('Profile unavailable');
      const snapshot = await repository().load(actor);
      if (!current(token)) return;
      const draft = registrationPreferences(snapshot);
      const resumed = restoreRegistration(snapshot, stored(actor), actor);
      const viewing = snapshot.activities.length > 0;
      const value = Object.assign(token, {
        snapshot, draft, viewing, isFirstRegistration: !viewing, resume: resumed,
        step: viewing ? 'summary' : 'activities', editing: false, days: defaultDays(draft.weekly),
        position: null, addressOpen: !snapshot.address, otherRadius: otherRadius(draft.radius),
        query: '', searching: false, custom: emptyCustom(), bulkRate: '', feedback: '', notice: '',
      });
      if (resumed && (resumeDraft || !viewing) && !edit) resume(value, resumed);
      else if (edit) editSection(value, edit);
      else paint(value, true);
    } catch {
      if (current(token)) showSheet(registrationTitle,
        '<div class="sheet-form" data-worker-registration><p role="alert">Không thể tải thông tin. Vui lòng thử lại.</p>'
        + '<button class="button outline" type="button" data-worker-action="retry">Thử lại</button></div>', 'recruitment-assistant');
    }
  }

  function navigate(value, step) {
    value.step = step;
    value.feedback = '';
    if (value.notice === continuedDraft) value.notice = '';
    value.searching = false;
    value.query = '';
    value.customOpen = false;
    value.custom = emptyCustom();
    if (step === 'availability') value.days = defaultDays(value.draft.weekly);
    paint(value, true);
  }

  function editSection(value, step) {
    if (!registrationSteps.includes(step) || step === 'summary') return;
    if (value.saved) {
      void open({ edit: step });
      return;
    }
    value.editing = true;
    value.viewing = false;
    navigate(value, step);
  }

  function validateStep(value) {
    const { draft } = value;
    if (value.step === 'activities' && value.isFirstRegistration && !selectedActivities(draft).length) {
      throw new Error('Hãy chọn ít nhất một công việc.');
    }
    if (value.step === 'rates') {
      const invalid = selectedActivities(draft).find(row => parseHourlyMinimum(row.rate).error);
      if (invalid) {
        const field = [...body.querySelectorAll('[data-worker-rate]')].find(input => input.dataset.workerRate === invalid.id);
        field?.focus();
        throw new Error(parseHourlyMinimum(invalid.rate).error);
      }
    }
    if (value.step === 'travel' && draft.address && draft.address !== value.snapshot.address && !value.position) {
      throw new Error('Hãy xác nhận vị trí hoặc chọn bổ sung địa chỉ sau.');
    }
    if (value.step === 'availability' && value.customOpen && (value.custom.start || value.custom.end)) {
      throw new Error('Hãy áp dụng khung giờ vừa nhập trước khi tiếp tục.');
    }
  }

  async function save(value) {
    const { actor, draft } = value;
    if (value.stale) return;
    if (value.isFirstRegistration && !selectedActivities(draft).length) {
      navigate(value, 'activities');
      setFeedback(value, 'Hãy chọn ít nhất một công việc.');
      return;
    }
    if (draft.address.trim() && draft.address.trim() !== value.snapshot.address && !value.position) {
      value.editing = true;
      value.addressOpen = true;
      navigate(value, 'travel');
      persist(value);
      setFeedback(value, 'Hãy xác nhận vị trí hoặc chọn bổ sung địa chỉ sau.');
      return;
    }
    let changes;
    try {
      changes = registrationChanges(value.snapshot, draft, value.position);
    } catch (error) {
      setFeedback(value, error.message);
      return;
    }
    value.busy = true;
    value.feedback = 'Đang lưu thông tin…';
    persist(value);
    paint(value);
    try {
      if (Object.keys(changes).length) await repository().save(actor, changes);
      if (!current(value)) return;
      try { storage().removeItem(key(actor)); } catch { /* Local storage is optional. */ }
      Object.assign(value, { saved: true, editing: false, feedback: '', notice: '' });
      onSaved(actor);
    } catch (error) {
      if (!current(value)) return;
      value.stale = error?.code === '40001';
      value.feedback = value.stale
        ? 'Hồ sơ đã thay đổi. Hãy tải lại để xem và xác nhận các mục bạn đã chỉnh.'
        : 'Không thể lưu thông tin. Vui lòng thử lại.';
    } finally {
      value.busy = false;
      if (current(value)) paint(value);
    }
  }

  async function locate(value) {
    if (!value.draft.address.trim()) {
      setFeedback(value, 'Hãy nhập địa chỉ tham chiếu.');
      body.querySelector('[name=worker-address]')?.focus();
      return;
    }
    value.busy = true;
    value.feedback = 'Đang xác nhận vị trí…';
    paint(value);
    try {
      const position = await currentPosition(geolocation());
      if (!current(value)) return;
      value.position = position;
      value.feedback = '';
      persist(value);
    } catch {
      if (current(value)) value.feedback = 'Không thể xác nhận vị trí. Hãy kiểm tra quyền truy cập hoặc bổ sung địa chỉ sau.';
    } finally {
      value.busy = false;
      if (current(value)) paint(value);
    }
  }

  function toggleActivity(value, id) {
    const item = value.snapshot.catalogue.find(row => row.id === id);
    const existing = value.draft.activities.find(row => row.id === id);
    if (!item || !item.available && !existing?.active) return;
    if (existing) existing.active = !existing.active;
    else value.draft.activities.push({ id, active: true, rate: '' });
  }

  function setRate(value, id, rate) {
    const row = value.draft.activities.find(item => item.id === id);
    if (row) row.rate = rate;
  }

  const actions = {
    retry: () => void open(),
    reload: value => { persist(value); void open({ resumeDraft: true }); },
    resume: value => resume(value, value.resume),
    close: () => sheet.close(),
    edit: (value, step) => editSection(value, step),
    next(value) {
      validateStep(value);
      const next = value.editing ? 'summary' : registrationSteps[registrationSteps.indexOf(value.step) + 1];
      value.editing = false;
      navigate(value, next);
      persist(value);
    },
    back(value) {
      const previous = value.editing ? 'summary' : registrationSteps[registrationSteps.indexOf(value.step) - 1];
      value.editing = false;
      navigate(value, previous);
      persist(value);
    },
    save: value => void save(value),
    'toggle-search'(value) {
      value.searching = !value.searching;
      value.query = '';
      paint(value);
      body.querySelector('[name=worker-query]')?.focus({ preventScroll: true });
    },
    'other-radius'(value) { value.otherRadius = !value.otherRadius; paint(value); },
    'edit-address'(value) {
      value.addressOpen = true;
      paint(value);
      body.querySelector('[name=worker-address]')?.focus({ preventScroll: true });
    },
    locate: value => void locate(value),
    'toggle-custom'(value) {
      value.customOpen = !value.customOpen;
      value.custom = emptyCustom();
      paint(value);
      if (value.customOpen) body.querySelector('[name=worker-start]')?.focus({ preventScroll: true });
    },
  };

  const draftActions = {
    activity: toggleActivity,
    'clear-rate': (value, id) => setRate(value, id, ''),
    'saved-rate': (value, id) => setRate(value, id, value.snapshot.activities.find(row => row.activity_id === id)?.min_hourly_vnd ?? ''),
    'apply-rate'(value) {
      const minimum = parseHourlyMinimum(value.bulkRate);
      if (minimum.error) throw new Error(minimum.error);
      for (const row of selectedActivities(value.draft)) row.rate = minimum.value ?? '';
      value.bulkOpen = true;
    },
    radius(value, choice) {
      const radius = Number(choice);
      if (RADIUS_OPTIONS.includes(radius)) value.draft.radius = radius;
      if (!otherRadius(radius)) value.otherRadius = false;
    },
    'skip-address'(value) {
      value.draft.address = value.snapshot.address;
      value.position = null;
      value.addressOpen = false;
    },
    day(value, day) {
      const index = Number(day);
      if (!weekdays.includes(index)) return;
      value.days = value.days.includes(index) ? value.days.filter(entry => entry !== index)
        : [...value.days, index].sort((a, b) => a - b);
    },
    days(value, group) { value.days = dayGroups[group] ?? []; },
    slot(value, period) {
      const slot = standardHourBlocks.find(block => block.period === period);
      if (slot && value.days.length) {
        const { start, end } = slot;
        value.draft.weekly = changeRegistrationSlot(value.draft.weekly, value.days, { start, end });
      }
    },
    'add-slot'(value) {
      if (!value.days.length) return;
      const { start, end } = value.custom;
      const [slot] = sortedSlots([{ start, end: end === '00:00' ? '24:00' : end }]);
      value.draft.weekly = changeRegistrationSlot(value.draft.weekly, value.days, slot, false);
      value.custom = emptyCustom();
      value.customOpen = false;
    },
    'remove-slot'(value, keyValue) {
      const [day, slot] = keyValue.split(':').map(Number);
      if (weekdays.includes(day)) value.draft.weekly[day] = value.draft.weekly[day].filter((_, index) => index !== slot);
    },
  };

  body.addEventListener('click', event => {
    const control = event.target.closest('[data-worker-action]');
    if (!control || !state || !current(state) || state.busy) return;
    const { workerAction: action, workerValue: value } = control.dataset;
    try {
      if (actions[action]) actions[action](state, value);
      else if (draftActions[action]) {
        draftActions[action](state, value);
        state.feedback = '';
        persist(state);
        paint(state);
      }
    } catch (error) { setFeedback(state, error.message); }
  });

  body.addEventListener('input', event => {
    const value = state;
    if (!value || !current(value) || value.busy) return;
    const input = event.target;
    if (input.name === 'worker-query') {
      value.query = input.value;
      body.querySelector('[data-worker-catalogue]').innerHTML = workerCatalogueResults(value);
      return;
    }
    if (input.dataset.workerRate) setRate(value, input.dataset.workerRate, input.value);
    else if (input.name === 'worker-address') {
      value.draft.address = input.value;
      value.position = null;
      body.querySelector('[data-worker-position]')?.remove();
    } else if (input.name === 'worker-bulk-rate') value.bulkRate = input.value;
    else if (input.name === 'worker-start') value.custom.start = input.value;
    else if (input.name === 'worker-end') value.custom.end = input.value;
    else return;
    setFeedback(value, '');
    persist(value);
  });

  function reset() { state = null; }
  sheet.addEventListener('close', () => { if (!sheet.open) reset(); });
  return { open, reset };
}
