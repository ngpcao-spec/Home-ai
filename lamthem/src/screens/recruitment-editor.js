import { todayInVietnam } from '../domain/calendar.js';
import {
  civilSlot, EMPTY_REQUEST_SLOT, newRecruitment, recruitmentPayload, validateRecruitment,
} from '../domain/recruitment.js';
import { canRecordRecruitmentVoice, recordRecruitmentVoice } from '../services/recruitment-voice.js';
import { recruitmentBudget, recruitmentForm, recruitmentReview, recruitmentVoice } from './recruitment.js';
import { createRecruitmentMatching } from './recruitment-matching.js';
import { invitationProgress } from './invitations.js';
import { resolutionForm, resolutionReason } from './mission-resolution.js';

const fields = [
  'description', 'activity_code', 'headcount', 'timing', 'address', 'area', 'address_alias',
  'pay_type', 'pay_vnd_per_person', 'requirements', 'notes',
];
const reviewTitle = 'Xác nhận yêu cầu';
const editorTitle = 'Yêu cầu tuyển người';
const voiceTitle = 'Nhập bằng giọng nói';

function snapshot(draft, form) {
  const fieldsNow = Object.fromEntries(fields.map(key => [key, form.elements[key].value]));
  const slots = draft.slots.map((_, index) => ({
    day: form.elements['day-' + index].value,
    start: form.elements['start-' + index].value,
    end: form.elements['end-' + index].value,
  }));
  const durationHint = fieldsNow.description === draft.description ? draft.duration_hint_minutes : null;
  return { ...draft, ...fieldsNow, slots, duration_hint_minutes: durationHint };
}

function suggestedFields(request, suggestion, metadata) {
  if (!suggestion || !Array.isArray(suggestion.slots) || !Array.isArray(suggestion.notes)) return request;
  const changed = { ...request };
  if (!changed.activity_code && metadata.catalogue.some(item => item.code === suggestion.activity_code)) {
    changed.activity_code = suggestion.activity_code;
  }
  if (!changed.headcount && suggestion.headcount) changed.headcount = String(suggestion.headcount);
  if (!changed.pay_type && suggestion.pay_type) changed.pay_type = suggestion.pay_type;
  if (!changed.pay_vnd_per_person && suggestion.pay_vnd_per_person && changed.pay_type === suggestion.pay_type) {
    changed.pay_vnd_per_person = String(suggestion.pay_vnd_per_person);
  }
  if (!changed.slots.some(slot => slot.day || slot.start || slot.end)) {
    const slots = suggestion.slots.map(item => civilSlot(item.start, item.end)).filter(Boolean);
    if (slots.length) changed.slots = slots;
    else if (suggestion.slot_hints?.length) changed.slots = suggestion.slot_hints;
    if (suggestion.duration_hint_minutes) changed.duration_hint_minutes = suggestion.duration_hint_minutes;
  }
  if (!changed.timing) {
    if (changed.slots.some(slot => slot.day > todayInVietnam()) || suggestion.timing === 'planned') changed.timing = 'planned';
    else if (suggestion.timing === 'instant' && !changed.slots.some(slot => slot.day && slot.day !== todayInVietnam())) changed.timing = 'instant';
  }
  if (!changed.address && !changed.address_alias) {
    const location = metadata.locations.find(item => item.alias === suggestion.address_alias);
    if (location) {
      changed.address = location.address;
      changed.address_alias = location.alias;
      if (!changed.area) changed.area = location.area;
    }
  }
  if (!changed.area && suggestion.area) changed.area = suggestion.area;
  if (!changed.requirements && suggestion.requirements?.length) {
    changed.requirements = suggestion.requirements.join('\n').slice(0, 1000);
  }
  if (!changed.notes) changed.notes = suggestion.notes.join('\n').slice(0, 1000);
  return changed;
}

export function createRecruitmentEditor({ sheet, body, showSheet, repository, matchingRepository, invitationRepository,
  ensureProfile, connectionMessage, onSaved, onInvitationsSent }) {
  let editor = null;
  const current = value => value === editor && sheet.open;
  const view = value => body.querySelector(`[data-recruitment-view="${value}"]`);
  const matching = createRecruitmentMatching({
    body, showSheet, repository: matchingRepository, invitationRepository, current, back: renderReview,
    sent(value, count) {
      value.progress = null;
      renderReview(value);
      onInvitationsSent(count);
    },
  });

  function reset() {
    const previous = editor;
    editor = null;
    matching.reset();
    stopDepartures(previous);
    previous?.recording?.cancel();
    if (previous && body.querySelector('[data-recruitment-view]')) body.replaceChildren();
  }

  function errorMessage(text, form = body) {
    const target = form.querySelector('[data-recruitment-message]');
    if (!target) return;
    target.textContent = text;
    target.scrollIntoView({ block: 'nearest' });
  }

  function renderForm(value, { focus, feedback = '', scroll = 0 } = {}) {
    stopDepartures(value);
    showSheet(editorTitle, recruitmentForm(value.draft, value.metadata, { feedback }));
    body.scrollTop = scroll;
    if (focus) {
      const field = view('edit').elements[focus];
      field?.focus();
    }
  }

  function renderReview(value) {
    const title = value.draft.state === 'confirmed' ? 'Chi tiết yêu cầu' : reviewTitle;
    showSheet(title, recruitmentReview(value.draft, value.metadata.catalogue, value.progress, value.departures?.estimates));
    if (value.draft.state === 'confirmed') void refreshProgress(value);
  }

  function stopDepartures(value) {
    const departures = value?.departures;
    if (!departures) return;
    value.departures = null;
    departures.estimates.clear();
    departures.unsubscribe();
  }

  function watchDepartures(value, job) {
    const upcoming = value.progress.invitations?.some(item => item.state === 'accepted'
      && ['confirmed', 'reconfirmed', 'departed'].includes(item.mission?.state));
    if (!upcoming || document.hidden) {
      stopDepartures(value);
      return;
    }
    if (value.departures) return;

    const departures = { estimates: new Map() };
    value.departures = departures;
    departures.unsubscribe = invitationRepository().subscribeDeparture(job, payload => {
      if (!current(value) || value.departures !== departures || document.hidden || !view('review')) return;
      const { invitation, departed_at, duration_seconds, distance_meters } = payload ?? {};
      if (!value.progress?.invitations?.some(item => item.id === invitation && item.state === 'accepted')
        || typeof departed_at !== 'string' || !Number.isFinite(Date.parse(departed_at))
        || !Number.isSafeInteger(duration_seconds) || duration_seconds < 0 || duration_seconds > 86400
        || !Number.isSafeInteger(distance_meters) || distance_meters < 0) return;
      departures.estimates.set(invitation, { departed_at, duration_seconds, distance_meters });
      void refreshProgress(value);
    });
  }

  function clearDepartureView() {
    if (!editor?.departures) return;
    stopDepartures(editor);
    const panel = view('review')?.querySelector('[data-recruitment-progress]');
    if (panel) panel.innerHTML = invitationProgress(editor.progress);
  }

  async function refreshProgress(value) {
    if (!invitationRepository || value.progressLoading) return;
    const job = value.draft.id;
    value.progressLoading = true;
    try {
      const progress = await invitationRepository().progress(value.owner, job);
      if (value.draft.id === job) value.progress = progress;
    } catch {
      if (value.draft.id === job) value.progress = { error: true };
    } finally {
      value.progressLoading = false;
    }
    if (!current(value) || value.draft.id !== job) return;
    const form = view('review');
    const panel = form?.querySelector('[data-recruitment-progress]');
    const matchingButton = form?.querySelector('[data-recruitment-action="matching"]');
    if (!panel || !matchingButton) return;
    watchDepartures(value, job);
    panel.innerHTML = invitationProgress(value.progress, value.departures?.estimates);
    if (value.resolutionNotice) {
      const notice = document.createElement('p');
      notice.className = 'form-error';
      notice.setAttribute('role', 'status');
      notice.textContent = value.resolutionNotice;
      panel.prepend(notice);
      value.resolutionNotice = '';
    }
    matchingButton.hidden = ['filled', 'stopped'].includes(value.progress.state)
      || ['cancelled', 'working', 'reported', 'scheduled_end', 'disputed', 'interruption_pending', 'resolved'].includes(value.progress.mission?.state);
    matchingButton.textContent = value.progress.replacement ? 'Tìm người thay thế'
      : value.progress.state === 'recruiting' ? 'Tiếp tục tuyển người' : 'Tìm người phù hợp';
  }

  function openResolution(value, button) {
    const { value: invitation, operation } = button.dataset;
    const card = value.progress?.invitations?.find(item => item.id === invitation);
    if (!card?.mission?.resolution_actions?.includes(operation)) return;
    stopDepartures(value);
    value.resolution = { invitation, operation };
    const form = resolutionForm(operation, 'requester');
    showSheet(form.title, form.body);
  }

  async function resolveMission(value, form) {
    if (!value.resolution || value.busy || !current(value)) return;
    const reason = resolutionReason(form);
    if (reason === undefined) return;
    value.busy = true;
    const { invitation, operation } = value.resolution;
    for (const control of form.elements) control.disabled = true;
    try {
      const receipt = await invitationRepository().missionResolution(value.owner, invitation, operation, reason);
      if (receipt.status === 'not_available') value.resolutionNotice = 'Trạng thái đã thay đổi. Hãy kiểm tra lại công việc.';
    } catch {
      value.resolutionNotice = 'Không nhận được phản hồi. Hãy đối chiếu trạng thái vừa tải lại.';
    } finally {
      value.busy = false;
      value.resolution = null;
      if (current(value) && body.contains(form)) {
        value.progress = null;
        renderReview(value);
      }
    }
  }

  function renderStop(value) {
    stopDepartures(value);
    showSheet('Dừng tuyển người', '<section class="sheet-form" data-recruitment-view="stop">'
      + '<p>Các lời mời còn mở sẽ đóng. Người đã nhận giữ nguyên công việc và các khung giờ.</p>'
      + '<p class="form-error" data-recruitment-message role="alert"></p><div class="recruitment-pair">'
      + '<button type="button" class="button outline" data-recruitment-action="stop-cancel">Quay lại</button>'
      + '<button type="button" class="button primary" data-recruitment-action="stop-confirm">Xác nhận dừng tuyển</button>'
      + '</div></section>');
  }

  async function stopRecruitment(value, button) {
    value.busy = true;
    button.disabled = true;
    try {
      await invitationRepository().stop(value.owner, value.draft.id);
      if (current(value) && view('stop')) renderReview(value);
    } catch (error) {
      if (current(value) && view('stop')) errorMessage(connectionMessage(error, 'Chưa thể dừng tuyển. Hãy thử lại.'));
    } finally {
      value.busy = false;
      button.disabled = false;
    }
  }

  function renderVoice(value, status, message = '') {
    value.voiceState = status;
    showSheet(voiceTitle, recruitmentVoice(status, canRecordRecruitmentVoice()));
    if (message) errorMessage(message);
  }

  async function open(owner, { id, description = '', voice = false } = {}) {
    if (!owner) return;
    reset();
    const value = { owner, id, description, voice };
    editor = value;
    showSheet(voice ? voiceTitle : editorTitle, '<p role="status">Đang tải yêu cầu…</p>');
    try {
      if (!await ensureProfile() || !current(value)) throw new Error('PROFILE_UNAVAILABLE');
      const api = repository();
      const [metadata, draft] = await Promise.all([
        api.catalogue(owner),
        id ? api.load(owner, id) : newRecruitment(description),
      ]);
      if (!current(value)) return;
      if (!Array.isArray(metadata.catalogue) || !Array.isArray(metadata.locations)) throw new Error('CATALOGUE_UNAVAILABLE');
      value.metadata = metadata;
      value.draft = draft;
      if (draft.state === 'confirmed') renderReview(value);
      else if (voice) renderVoice(value, 'idle');
      else renderForm(value);
    } catch (error) {
      if (!current(value)) return;
      showSheet(editorTitle, '<p class="form-error" data-recruitment-message role="alert"></p><button class="button outline" type="button" data-recruitment-action="retry">Thử lại</button>');
      errorMessage(connectionMessage(error, 'Không thể tải yêu cầu. Vui lòng thử lại.'));
    }
  }

  function readForm(value) {
    const form = view('edit');
    if (form) value.draft = snapshot(value.draft, form);
    const mode = view('review')?.elements.selection_mode;
    if (mode) value.draft.selection_mode = mode.value;
    return value.draft;
  }

  function showErrors(errors, form) {
    if (!Object.keys(errors).length) return false;
    form.querySelectorAll('[aria-invalid]').forEach(field => field.removeAttribute('aria-invalid'));
    for (const name of Object.keys(errors)) form.elements[name]?.setAttribute('aria-invalid', 'true');
    errorMessage(Object.values(errors)[0], form);
    form.elements[Object.keys(errors)[0]]?.focus();
    return true;
  }

  async function save(value, confirm) {
    const form = view(confirm ? 'review' : 'edit');
    if (!form || value.busy) return;
    const draft = readForm(value);
    if (showErrors(validateRecruitment(draft, { confirm }), form)) return;
    const fingerprint = JSON.stringify([draft.id, draft.revision, confirm, recruitmentPayload(draft)]);
    if (value.pending?.fingerprint !== fingerprint) value.pending = { fingerprint, key: crypto.randomUUID() };
    value.busy = true;
    const controls = [...form.querySelectorAll('button, input, textarea, select')].filter(element => !element.disabled);
    controls.forEach(element => { element.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    try {
      value.draft = await repository().save(value.owner, draft, value.pending.key, confirm);
      if (!current(value)) return;
      value.pending = null;
      if (confirm) renderReview(value);
      else renderForm(value, { feedback: 'Đã lưu bản nháp.' });
      onSaved(confirm);
    } catch (error) {
      if (!current(value)) return;
      const fallback = error?.code === '40001'
        ? 'Yêu cầu đã thay đổi ở nơi khác. Hãy mở lại trong mục Đã đăng.'
        : error?.code === '22023'
          ? 'Không thể lưu. Hãy kiểm tra lại hoạt động, ngày giờ và tiền công.'
          : 'Không thể lưu yêu cầu. Vui lòng thử lại.';
      const message = error?.message === 'LAMTHEM_RECRUITMENT_INSTANT_DATE'
        ? 'Cần người ngay yêu cầu khung giờ đầu tiên bắt đầu hôm nay theo giờ Việt Nam.'
        : fallback;
      errorMessage(connectionMessage(error, message), form);
    } finally {
      value.busy = false;
      controls.forEach(element => { element.disabled = false; });
      form.removeAttribute('aria-busy');
    }
  }

  async function analyse(value, button) {
    if (value.assistancePending) return;
    const draft = readForm(value);
    const form = view('edit');
    if (!draft.description.trim()) {
      showErrors({ description: 'Hãy nhập nội dung để nhận gợi ý.' }, form);
      return;
    }
    const note = form.querySelector('[data-recruitment-status]');
    note.textContent = 'Đang đọc nội dung…';
    value.assistancePending = true;
    button.disabled = true;
    try {
      const { suggestion } = await repository().parse(value.owner, draft.description);
      if (!current(value) || view('edit') !== form) return;
      const now = readForm(value);
      if (now.description !== draft.description) {
        note.textContent = 'Nội dung đã thay đổi. Hãy lấy gợi ý mới.';
        return;
      }
      const updated = suggestedFields(now, suggestion, value.metadata);
      const changed = JSON.stringify(updated) !== JSON.stringify(now);
      value.draft = updated;
      renderForm(value, { feedback: changed
        ? 'Đã điền gợi ý. Hãy kiểm tra và bổ sung các mục còn thiếu.'
        : 'Chưa có gợi ý mới. Bạn có thể nhập hoặc sửa các mục bên dưới.' });
    } catch (error) {
      if (current(value) && view('edit') === form) {
        note.textContent = error?.context?.status === 429
          ? 'Đã hết lượt hỗ trợ hôm nay. Bạn vẫn có thể nhập bằng tay.'
          : 'Chưa thể nhận gợi ý. Bạn vẫn có thể nhập bằng tay.';
      }
    } finally {
      value.assistancePending = false;
      button.disabled = false;
    }
  }

  function backToText(value, feedback = '') {
    value.recording?.cancel();
    value.recording = null;
    value.audio = null;
    value.voiceState = null;
    renderForm(value, { focus: 'description', feedback });
  }

  async function startVoice(value) {
    renderVoice(value, 'requesting');
    const listening = () => current(value) && ['requesting', 'recording'].includes(value.voiceState) && view('voice');
    try {
      value.recording = await recordRecruitmentVoice({
        listening,
        finished(audio) {
          value.recording = null;
          if (!audio?.size) {
            renderVoice(value, 'idle', 'Không thu được âm thanh. Vui lòng thử lại hoặc nhập bằng chữ.');
            return;
          }
          value.audio = audio;
          renderVoice(value, 'recorded');
        },
      });
      if (listening() && value.recording) renderVoice(value, 'recording');
    } catch {
      if (listening()) renderVoice(value, 'idle', 'Không thể dùng micrô. Hãy kiểm tra quyền hoặc nhập bằng chữ.');
    }
  }

  async function sendVoice(value) {
    renderVoice(value, 'sending');
    try {
      const result = await repository().transcribe(value.owner, value.audio);
      if (!current(value) || value.voiceState !== 'sending') return;
      if (typeof result.text !== 'string' || !result.text.trim()) throw new Error('INVALID_TRANSCRIPTION');
      const original = value.draft.description.trim();
      const text = [original, result.text].filter(Boolean).join('\n');
      value.draft.description = text.slice(0, 450);
      backToText(value, text.length > 450
        ? 'Văn bản vượt quá 450 ký tự. Hãy kiểm tra và rút gọn nội dung.'
        : 'Đã chép lời. Hãy kiểm tra nội dung trước khi dùng.');
    } catch (error) {
      if (current(value) && value.voiceState === 'sending') {
        const message = error?.context?.status === 429
          ? 'Đã hết lượt hỗ trợ hôm nay. Bạn vẫn có thể nhập bằng tay.'
          : 'Không thể chép lời lúc này. Bạn vẫn có thể nhập bằng chữ.';
        renderVoice(value, 'recorded', message);
      }
    }
  }

  const actions = {
    retry: value => void open(value.owner, value),
    'add-slot'(value) {
      const draft = readForm(value);
      const index = draft.slots.length;
      draft.slots.push({ ...EMPTY_REQUEST_SLOT });
      renderForm(value, { focus: 'day-' + index, scroll: body.scrollTop });
    },
    'remove-slot'(value, button) {
      const draft = readForm(value);
      if (draft.slots.length < 2) return;
      const removed = Number(button.dataset.index);
      draft.slots.splice(removed, 1);
      renderForm(value, { focus: 'day-' + Math.min(removed, draft.slots.length - 1), scroll: body.scrollTop });
    },
    edit(value, button) {
      readForm(value);
      renderForm(value, { focus: button.dataset.field });
    },
    draft: value => void save(value, false),
    analyse: (value, button) => void analyse(value, button),
    voice(value) {
      readForm(value);
      renderVoice(value, 'idle');
    },
    'back-text': value => backToText(value),
    'voice-idle': value => void startVoice(value),
    'voice-recording': value => value.recording?.stop(),
    'voice-recorded': value => void sendVoice(value),
    done: () => sheet.close(),
    matching: value => {
      stopDepartures(value);
      matching.open(value);
    },
    'refresh-progress': value => void refreshProgress(value),
    resolution: openResolution,
    'resolution-back': value => {
      value.resolution = null;
      renderReview(value);
    },
    'stop-recruiting': renderStop,
    'stop-cancel': renderReview,
    'stop-confirm': (value, button) => void stopRecruitment(value, button),
    duplicate(value) {
      const newDraft = newRecruitment(value.draft.description);
      const today = todayInVietnam();
      const slots = value.draft.slots.map(slot => ({ ...slot, day: slot.day >= today ? slot.day : '' }));
      value.draft = { ...value.draft, id: newDraft.id, state: newDraft.state, revision: newDraft.revision, slots };
      value.progress = null;
      value.draft.selection_mode = '';
      renderForm(value, { feedback: 'Yêu cầu mới chưa được lưu. Hãy kiểm tra ngày giờ.' });
    },
  };

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-recruitment-action]');
    if (button && editor && current(editor) && !editor.busy) actions[button.dataset.recruitmentAction]?.(editor, button);
  });
  body.addEventListener('submit', event => {
    const form = event.target;
    if (form.dataset.missionResolution === 'requester' && editor) {
      event.preventDefault();
      void resolveMission(editor, form);
      return;
    }
    const step = form.dataset.recruitmentView;
    if (!step || !editor) return;
    event.preventDefault();
    if (step === 'review') {
      if (editor.draft.state === 'draft') void save(editor, true);
    } else if (step === 'edit' && !editor.busy) {
      const request = readForm(editor);
      if (!showErrors(validateRecruitment(request, { confirm: true }), form)) renderReview(editor);
    }
  });
  body.addEventListener('input', event => {
    const form = view('edit');
    if (!editor || !form?.contains(event.target)) return;
    const draft = snapshot(editor.draft, form);
    form.querySelector('[data-recruitment-budget]').innerHTML = recruitmentBudget(draft, { estimate: true });
    form.querySelector('[data-recruitment-pay-label]').textContent = draft.pay_type === 'hourly'
      ? 'Mức lương (₫/giờ)' : 'Mức lương mỗi người (₫)';
    event.target.removeAttribute('aria-invalid');
  });
  body.addEventListener('change', event => {
    const field = event.target;
    if (!editor || !field.matches('[data-recruitment-location]') || field.value === '') return;
    const location = editor.metadata.locations[Number(field.value)];
    if (!location) return;
    const form = view('edit');
    form.elements.address.value = location.address;
    form.elements.address_alias.value = location.alias;
    form.elements.area.value = location.area;
  });
  sheet.addEventListener('close', () => { if (!sheet.open) reset(); });
  window.addEventListener('pagehide', () => {
    clearDepartureView();
    editor?.recording?.cancel();
    if (editor?.voiceState && sheet.open) backToText(editor);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearDepartureView();
    else if (editor && current(editor) && view('review') && editor.draft.state === 'confirmed') void refreshProgress(editor);
  });
  return { open, reset };
}
