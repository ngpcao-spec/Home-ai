import { isDay, shiftDays, todayInVietnam } from '../domain/calendar.js';
import { EMPTY_REQUEST_SLOT, newRecruitment, recruitmentAmount, recruitmentPayload, validateRecruitment } from '../domain/recruitment.js';
import { assistantStep, copyRecruitment, datesForPattern, draftFromNeed, hourAnswerTarget, mergeRecruitmentSuggestion,
  needFromDraft, recruitmentPattern, standardHoursForDay, templateDay } from '../domain/recruitment-assistant.js';
import { currentPosition } from '../services/live-availability.js';
import { canRecordRecruitmentVoice, recordRecruitmentVoice } from '../services/recruitment-voice.js';
import { escapeHtml } from '../utils/html.js';
import { recruitmentBudget, recruitmentReview, recruitmentVoice } from './recruitment.js';
import { assistantActivityResults, renderAssistant, renderAssistantSummary, renderNeedName, renderSavedNeeds,
  shouldInterpretActivity } from './recruitment-assistant.js';
import { createRecruitmentMatching } from './recruitment-matching.js';
import { invitationProgress } from './invitations.js';
import { resolutionForm, resolutionReason } from './mission-resolution.js';

const assistantTitle = 'Trợ lý tuyển dụng';
const voiceTitle = 'Nhập bằng giọng nói';

export function createRecruitmentEditor({ sheet, body, showSheet, repository, matchingRepository, invitationRepository,
  needsRepository, ensureProfile, connectionMessage, announce, onSaved, onInvitationsSent, onNeedsChanged }) {
  let editor = null;
  let needs = { items: [] };
  let quickAnswers = {};
  let hourRefresh;
  const current = value => value === editor && sheet.open && body.querySelector('[data-recruitment-view], [data-mission-resolution]');
  const view = value => body.querySelector('[data-recruitment-view="' + value + '"]');
  const matching = createRecruitmentMatching({
    body, showSheet, repository: matchingRepository, invitationRepository, current, back: renderReview,
    sent(value, count) {
      value.progress = null;
      renderReview(value);
      onInvitationsSent(count);
    },
  });

  function reset() {
    clearTimeout(hourRefresh);
    const previous = editor;
    editor = null;
    matching.reset();
    previous?.recording?.cancel();
    if (previous && body.querySelector('[data-recruitment-view]')) body.replaceChildren();
  }

  function errorMessage(text, form = body) {
    const target = form?.querySelector('[data-recruitment-message]');
    if (!target) return;
    target.textContent = text;
    target.scrollIntoView({ block: 'nearest' });
  }

  function renderReview(value) {
    showSheet('Chi tiết yêu cầu', recruitmentReview(value.draft, value.metadata.catalogue, value.progress));
    void refreshProgress(value);
  }


  async function refreshProgress(value) {
    if (!invitationRepository) return;
    if (value.progressLoading) {
      value.progressRefreshPending = true;
      return;
    }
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
    const refreshPending = value.progressRefreshPending;
    value.progressRefreshPending = false;
    if (!panel || !matchingButton) return;
    if (refreshPending) {
      void refreshProgress(value);
      return;
    }
    panel.innerHTML = invitationProgress(value.progress, job);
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

  function renderFlow(value) {
    clearTimeout(hourRefresh);
    if (value.step === 'summary') {
      showSheet(assistantTitle, renderAssistantSummary(value), 'recruitment-assistant');
    } else {
      showSheet(assistantTitle, renderAssistant(value), 'recruitment-assistant');
    }
    body.querySelector('[data-assistant-question]')?.focus({ preventScroll: true });
    const hourCards = view('assistant')?.querySelector('[data-hour-refresh]');
    if (hourCards) {
      const remaining = Number(hourCards.dataset.hourRefresh) - Date.now();
      hourRefresh = setTimeout(() => {
        if (current(value) && hourCards.isConnected && !value.busy) renderFlow(value);
      }, Math.min(2_147_483_647, Math.max(0, remaining)));
    }
  }

  function setStep(value, step, remember = false) {
    if (value.step !== step) {
      if (remember) value.back.push(value.step);
      value.detail = false;
      value.activityQuery = '';
      value.suggestedActivity = null;
      value.activityPages = 1;
      value.payChoosingMode = false;
    }
    value.step = step;
    renderFlow(value);
  }

  function advance(value, remember = true) {
    const step = assistantStep(value.draft, value.metadata.catalogue, {
      template: value.templateOnly, requirementsAnswered: value.requirementsAnswered,
    });
    if (step === 'summary' || value.editing && step !== value.step) value.editing = false;
    setStep(value, step, remember);
  }

  async function interpret(value, text, activityOnly = false) {
    const query = text.trim();
    if (!query || value.busy) return;
    const ticket = Symbol();
    value.analysis = ticket;
    value.activityAnalysis = activityOnly;
    value.busy = true;
    value.notice = '';
    renderFlow(value);
    try {
      const { suggestion } = await repository().parse(value.owner, query, value.transcribed && !activityOnly ? 'voice' : 'text');
      if (!current(value) || value.analysis !== ticket) return;
      if (activityOnly) {
        const activity = value.metadata.catalogue.find(item => item.code === suggestion?.activity_code);
        value.suggestedActivity = activity;
        value.notice = activity ? '' : 'Hãy chọn một hoạt động trong danh mục.';
      } else {
        value.draft = mergeRecruitmentSuggestion(value.draft, suggestion, value.metadata);
      }
    } catch (error) {
      if (current(value) && value.analysis === ticket) {
        value.notice = error?.context?.status === 429 ? 'Đã hết lượt hỗ trợ hôm nay. Bạn vẫn có thể tiếp tục.'
          : 'Chưa thể đọc mô tả. Bạn có thể trả lời từng câu hỏi.';
      }
    } finally {
      if (current(value) && value.analysis === ticket) {
        value.busy = false;
        value.analysis = null;
        value.activityAnalysis = false;
        if (activityOnly) renderFlow(value);
        else advance(value, false);
      }
    }
  }

  function loadQuickAnswers(api, owner) {
    if (quickAnswers.owner !== owner) quickAnswers = { owner };
    const state = quickAnswers;
    if (state.expiresAt > Date.now()) return state.data;
    state.pending ??= api.suggestions(owner).then(data => {
      state.data = data;
      state.expiresAt = Date.now() + 5 * 60_000;
      return data;
    }).catch(() => ({})).finally(() => { state.pending = null; });
    return state.pending;
  }

  async function open(owner, options = {}) {
    if (!owner) return;
    reset();
    const { id, description = '', voice = false, need, templateOnly = false, reuse = false } = options;
    const value = { owner, options, back: [], step: 'intro', template: need, templateOnly };
    editor = value;
    showSheet(assistantTitle, '<p data-recruitment-view="load" role="status">Đang tải yêu cầu…</p>', 'recruitment-assistant');
    try {
      if (!await ensureProfile() || !current(value)) throw new Error('PROFILE_UNAVAILABLE');
      const api = repository();
      const originalRequest = id ? api.load(owner, id) : Promise.resolve(null);
      const [metadata, original, suggestions] = await Promise.all([
        api.catalogue(owner), originalRequest,
        originalRequest.then(request => request?.state === 'confirmed' && !reuse ? {} : loadQuickAnswers(api, owner)),
        loadNeeds(owner),
      ]);
      if (!current(value)) return;
      if (!Array.isArray(metadata.catalogue) || !Array.isArray(metadata.locations)) throw new Error('CATALOGUE_UNAVAILABLE');
      value.suggestions = suggestions;
      const knownLocations = [...(suggestions.locations ?? metadata.locations)];
      for (const item of needs.items) {
        const { address, address_alias: alias, area, position } = item.template;
        if (!knownLocations.some(location => location.address === address && location.position)) {
          const equivalent = knownLocations.findIndex(location => location.address === address);
          if (equivalent < 0) knownLocations.push({ address, alias: alias || item.name, area, position });
          else if (position) knownLocations[equivalent] = { ...knownLocations[equivalent], position };
        }
      }
      value.metadata = { ...metadata, locations: knownLocations };
      value.radius = String(need?.template.radius_m ?? metadata.default_radius_m ?? 5000);
      if (need) {
        const proposed = need.template;
        const label = metadata.catalogue.find(item => item.code === proposed.activity_code)?.label;
        value.draft = draftFromNeed(proposed, { edit: templateOnly, description: label || '' });
        value.position = proposed.position ?? null;
        value.positionAddress = proposed.address;
        value.pattern = proposed.pattern;
        value.requirementsAnswered = true;
      } else if (reuse && original) {
        const copy = copyRecruitment(original);
        value.draft = copy.draft;
        value.pattern = copy.pattern;
        value.requirementsAnswered = true;
      } else {
        value.draft = original || newRecruitment(description);
        if (original?.state === 'draft') value.savedDraft = JSON.stringify(recruitmentPayload(original));
        value.original = description.trim();
      }
      if (value.draft.state === 'confirmed') renderReview(value);
      else if (voice) {
        value.voiceReturn = 'intro';
        renderVoice(value, 'idle');
      } else if (!original && !need && description.trim()) {
        void interpret(value, description);
      } else if (options.startWithDescription && !original && !need) renderFlow(value);
      else advance(value, false);
    } catch (error) {
      if (!current(value)) return;
      showSheet(assistantTitle, '<p class="form-error" data-recruitment-view="load" data-recruitment-message role="alert"></p>'
        + '<button class="button outline" type="button" data-recruitment-action="retry">Thử lại</button>', 'recruitment-assistant');
      errorMessage(connectionMessage(error, 'Không thể tải yêu cầu. Vui lòng thử lại.'));
    }
  }

  const field = (form, name) => form.elements.namedItem(name)?.value ?? '';
  const assignedFields = {
    intro: ['description'], activity: ['activity_code'], people: ['headcount'], pay: ['pay_type', 'pay_vnd_per_person'],
    place: ['address', 'area', 'address_alias'], requirements: ['requirements', 'notes'], preferences: ['selection_mode'],
  };

  function applyFirstDay(value, proposedDay) {
    const { draft } = value;
    const awaitingAnchor = value.pattern?.length && !value.anchor;
    const pattern = awaitingAnchor ? value.pattern : recruitmentPattern(draft);
    draft.slots = pattern.length ? datesForPattern(pattern, proposedDay)
      : draft.slots.map((slot, index) => index === 0 ? { ...slot, day: proposedDay } : slot);
    value.anchor = proposedDay;
    if (!draft.timing || (awaitingAnchor && proposedDay !== todayInVietnam())) draft.timing = 'planned';
  }

  function readAnswer(value, form) {
    if (!form) return;
    const { step, draft } = value;
    for (const name of assignedFields[step] ?? []) {
      if (form.elements.namedItem(name)) draft[name] = field(form, name).trim();
    }
    if (step === 'place') {
      if (value.positionAddress && draft.address !== value.positionAddress) value.position = null;
      value.positionAddress = draft.address;
    }
    if (step === 'preferences') {
      value.radius = field(form, 'radius_m');
      if (value.templateOnly) draft.timing = field(form, 'timing');
    }
    if (step === 'dates') {
      const proposedDay = field(form, 'first_day');
      if (isDay(proposedDay)) applyFirstDay(value, proposedDay);
      else if (form.elements['day-0']) {
        draft.slots = draft.slots.map((slot, index) => ({ ...slot, day: field(form, 'day-' + index) }));
        draft.timing = field(form, 'timing');
      }
    }
    if (step === 'hours' && form.elements['start-0']) draft.slots = draft.slots.map((slot, index) => {
      const day = field(form, 'day-' + index);
      const offset = Number(day) - 1;
      return {
        day: value.templateOnly ? day && Number.isInteger(offset) && offset >= 0 && offset < 2921940
          ? shiftDays(templateDay, offset) : '' : day,
        start: field(form, 'start-' + index), end: field(form, 'end-' + index),
      };
    });
  }

  function answerError(value) {
    const { draft, step, templateOnly } = value;
    const now = templateOnly ? Date.parse(templateDay) - 86400000 : Date.now();
    const errors = validateRecruitment(draft, { confirm: true, now });
    if (step === 'activity') return value.metadata.catalogue.some(item => item.code === draft.activity_code)
      ? '' : 'Hãy chọn hoạt động.';
    if (step === 'people') return errors.headcount;
    if (step === 'dates') {
      if (draft.slots.some(slot => !isDay(slot.day) || slot.day < todayInVietnam())) return 'Hãy chọn ngày làm hợp lệ.';
      return errors.timing;
    }
    if (step === 'hours') return errors.slots || (!templateOnly && errors.timing);
    if (step === 'pay') return errors.pay_type || errors.pay_vnd_per_person;
    if (step === 'place') return errors.address;
    return '';
  }

  function acceptAnswer(value, form, read = true) {
    if (read) readAnswer(value, form);
    const error = answerError(value);
    if (error) return errorMessage(error, form);
    value.notice = '';
    if (value.step === 'intro' && value.draft.description) {
      value.original = value.draft.description;
      return void interpret(value, value.draft.description);
    }
    if (value.step === 'hours') value.draft.duration_hint_minutes = null;
    if (value.step === 'requirements') value.requirementsAnswered = true;
    advance(value);
  }

  function editAnswer(value, fieldName) {
    const form = view('assistant');
    readAnswer(value, form);
    value.notice = '';
    value.editing = true;
    setStep(value, fieldName, true);
  }

  async function saveRequest(value, confirm) {
    const form = view(confirm ? 'assistant-summary' : 'assistant');
    if (!form || value.busy) return;
    readAnswer(value, confirm ? null : form);
    const draft = value.draft;
    if (!draft.description.trim()) {
      draft.description = value.metadata.catalogue.find(item => item.code === draft.activity_code)?.label || '';
    }
    if (confirm) draft.selection_mode ||= 'manual';
    const errors = validateRecruitment(draft, { confirm });
    if (Object.keys(errors).length) {
      if (confirm) advance(value, false);
      return errorMessage(Object.values(errors)[0]);
    }
    const payload = recruitmentPayload(draft);
    if (!confirm && value.savedDraft === JSON.stringify(payload)) return showDraftSaved(value);
    const fingerprint = JSON.stringify([draft.id, draft.revision, confirm, payload]);
    if (value.pending?.fingerprint !== fingerprint) value.pending = { fingerprint, key: crypto.randomUUID() };
    await operation(value, form, async () => {
      value.draft = await repository().save(value.owner, draft, value.pending.key, confirm);
      if (!current(value)) return;
      value.pending = null;
      onSaved(confirm);
      if (confirm) {
        quickAnswers = {};
        matching.open(value, { search: true });
      }
      else {
        value.savedDraft = JSON.stringify(recruitmentPayload(value.draft));
        showDraftSaved(value);
      }
    }, 'Không thể lưu yêu cầu. Vui lòng thử lại.');
  }

  function showDraftSaved(value) {
    value.notice = 'Đã lưu bản nháp.';
    renderFlow(value);
  }

  async function operation(value, form, run, fallback) {
    if (value.busy || !current(value)) return;
    value.busy = true;
    const controls = [...form.querySelectorAll('button, input, textarea, select')].filter(control => !control.disabled);
    controls.forEach(control => { control.disabled = true; });
    form.setAttribute('aria-busy', 'true');
    try {
      await run();
    } catch (error) {
      if (!current(value)) return;
      const message = error?.code === '40001' ? 'Dữ liệu đã thay đổi ở nơi khác. Hãy đóng và mở lại.'
        : error?.code === '23505' ? 'Tên nhu cầu này đã được dùng.' : fallback;
      errorMessage(connectionMessage(error, message), form);
    } finally {
      value.busy = false;
      controls.forEach(control => { control.disabled = false; });
      form.removeAttribute('aria-busy');
    }
  }

  async function loadNeeds(owner, { more = false, force = false } = {}) {
    if (!owner) return;
    if (needs.owner !== owner) needs = { owner, items: [] };
    const state = needs;
    if (state.loading) return state.loading;
    if (state.ready && !force && !more) return;
    state.loading = (async () => {
      try {
        const { items } = await needsRepository().list(owner, more ? state.items.at(-1) : null);
        if (!Array.isArray(items) || needs !== state) return;
        const known = new Set(more ? state.items.map(item => item.id) : []);
        state.items = more ? [...state.items, ...items.filter(item => !known.has(item.id))] : items;
        state.more = items.length === 20;
        state.ready = true;
        state.error = false;
      } catch {
        state.error = true;
      } finally {
        state.loading = null;
        if (needs === state) onNeedsChanged();
      }
    })();
    return state.loading;
  }

  function renderNeeds(value) {
    if (!current(value)) return;
    showSheet('Nhu cầu đã lưu', renderSavedNeeds(needs.items, { more: needs.more, error: needs.error }), 'recruitment-assistant');
    if (needs.error) {
      errorMessage('Không thể tải nhu cầu đã lưu.');
      const retry = document.createElement('button');
      retry.className = 'button outline';
      retry.type = 'button';
      retry.dataset.recruitmentAction = 'need-retry';
      retry.textContent = 'Thử lại';
      view('needs').append(retry);
    }
  }

  async function openNeeds(owner) {
    if (!owner) return;
    reset();
    const value = { owner };
    editor = value;
    showSheet('Nhu cầu đã lưu', '<p data-recruitment-view="load" role="status">Đang tải nhu cầu…</p>', 'recruitment-assistant');
    await loadNeeds(owner, { force: true });
    renderNeeds(value);
  }

  function openNeed(owner, id, templateOnly = false) {
    const need = needs.owner === owner && needs.items.find(item => item.id === id);
    if (need) void open(owner, { need, templateOnly });
  }

  function updateNeeds(value, item, deletedId) {
    // Invalidate an in-flight home refresh before replacing the local snapshot.
    needs = { ...needs, owner: value.owner, loading: false, items: needs.items.filter(row => row.id !== (item?.id ?? deletedId)) };
    if (item) needs.items.unshift(item);
    onNeedsChanged();
  }

  function nameNeed(value, action, item) {
    value.named = { action, item, id: item?.id ?? value.named?.id ?? crypto.randomUUID() };
    showSheet(action === 'rename' ? 'Đổi tên nhu cầu' : 'Lưu nhu cầu', renderNeedName(item?.name || '', action === 'rename'), 'recruitment-assistant');
    view('need-name').elements.name.focus();
  }

  async function persistNeed(value, form, action) {
    const target = action === 'update' ? value.template : value.named?.item;
    const name = action === 'update' ? target?.name : field(form, 'name').trim();
    if (!name) return errorMessage('Hãy đặt tên cho nhu cầu.', form);
    const template = action === 'rename' ? target.template
      : needFromDraft(value.draft, value.radius, value.position);
    const id = target?.id ?? value.named?.id;
    if (!id) return;
    await operation(value, form, async () => {
      const reply = await needsRepository().save(value.owner, { id, revision: target?.revision ?? 0, name, template });
      if (!current(value)) return;
      updateNeeds(value, reply.item);
      if (action === 'rename') renderNeeds(value);
      else {
        value.named = null;
        if (action === 'update') value.template = reply.item;
        if (value.draft.state === 'confirmed') renderReview(value);
        else renderFlow(value);
      }
      announce(action === 'rename' ? 'Đã đổi tên nhu cầu.' : 'Đã lưu nhu cầu.');
    }, 'Không thể lưu nhu cầu. Hãy kiểm tra dữ liệu và thử lại.');
  }

  function confirmRemove(value, item) {
    value.removing = item;
    showSheet('Xóa nhu cầu đã lưu', '<section class="sheet-form assistant-flow" data-recruitment-view="need-remove"><p>Xóa « '
      + escapeHtml(item.name) + ' »? Các công việc đã tạo vẫn có trong lịch sử.</p>'
      + '<p class="form-error" data-recruitment-message role="alert"></p><div class="assistant-actions">'
      + '<button class="button outline" type="button" data-recruitment-action="need-back">Quay lại</button>'
      + '<button class="button primary" type="button" data-recruitment-action="need-delete">Xóa nhu cầu</button></div></section>', 'recruitment-assistant');
  }

  async function removeNeed(value) {
    const item = value.removing;
    await operation(value, view('need-remove'), async () => {
      await needsRepository().remove(value.owner, item);
      if (!current(value)) return;
      updateNeeds(value, null, item.id);
      renderNeeds(value);
      announce('Đã xóa nhu cầu.');
    }, 'Không thể xóa nhu cầu. Vui lòng thử lại.');
  }

  function backToText(value) {
    value.recording?.cancel();
    value.recording = null;
    value.audio = null;
    value.voiceState = null;
    setStep(value, value.voiceReturn);
  }

  async function startVoice(value) {
    renderVoice(value, 'requesting');
    const listening = () => current(value) && ['requesting', 'recording'].includes(value.voiceState) && view('voice');
    try {
      value.recording = await recordRecruitmentVoice({
        listening,
        finished(audio) {
          value.recording = null;
          if (!audio?.size) return renderVoice(value, 'idle', 'Không thu được âm thanh. Hãy thử lại hoặc nhập bằng chữ.');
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
      const target = value.voiceReturn === 'requirements' ? 'requirements' : 'description';
      const text = [value.draft[target].trim(), result.text.trim()].filter(Boolean).join('\n');
      const limit = target === 'description' ? 450 : 1000;
      value.draft[target] = text.slice(0, limit);
      if (target === 'description') value.transcribed = true;
      value.notice = text.length > limit ? 'Bản chép lời đã được rút gọn. Hãy kiểm tra trước khi tiếp tục.'
        : 'Hãy kiểm tra bản chép lời trước khi tiếp tục.';
      backToText(value);
    } catch (error) {
      if (current(value) && value.voiceState === 'sending') {
        renderVoice(value, 'recorded', error?.context?.status === 429 ? 'Đã hết lượt hỗ trợ hôm nay.'
          : 'Không thể chép lời lúc này. Bạn vẫn có thể nhập bằng chữ.');
      }
    }
  }

  function showAnswerDetails(value, detail, focus = true) {
    readAnswer(value, view('assistant'));
    value.detail = detail;
    value.notice = '';
    renderFlow(value);
    if (detail && focus) view('assistant').querySelector('input:not([type="hidden"]), textarea, select')?.focus({ preventScroll: true });
  }

  function updateActivityResults(value, form) {
    form.querySelector('[data-assistant-activity-results]').innerHTML = assistantActivityResults(value);
    form.querySelector('[data-assistant-interpret]').hidden = !shouldInterpretActivity(value);
  }

  async function locate(value) {
    if (value.locating) return;
    if (!value.detail) showAnswerDetails(value, true, false);
    const form = view('assistant');
    const feedback = form.querySelector('[data-assistant-gps-feedback]');
    const button = form.querySelector('[data-recruitment-action="assistant-gps"]');
    value.locating = true;
    button.disabled = true;
    feedback.textContent = 'Đang lấy vị trí…';
    try {
      const position = await currentPosition(navigator.geolocation);
      if (!current(value) || view('assistant') !== form) return;
      value.position = position;
      value.positionAddress = field(form, 'address').trim();
      if (value.positionAddress) acceptAnswer(value, form);
      else {
        feedback.textContent = 'Đã lấy vị trí. Hãy nhập địa chỉ để người làm dễ tìm.';
        form.elements.address.focus();
      }
    } catch {
      if (form.isConnected) feedback.textContent = 'Không lấy được vị trí. Bạn vẫn có thể nhập địa chỉ.';
    } finally {
      value.locating = false;
      button.disabled = false;
    }
  }

  function selectQuickHours(value, button, form) {
    const { draft, templateOnly } = value;
    const index = Number(button.dataset.hourIndex);
    const slot = draft.slots[index];
    if (!slot) return;
    const [start, end] = button.dataset.value.split('/');
    const { now } = hourAnswerTarget(draft, { template: templateOnly });
    if (button.dataset.field === 'standard-hours') {
      const stillAvailable = standardHoursForDay(slot.day, now).some(item =>
        item.start === start && item.end === end && item.state === 'available');
      if (!stillAvailable) {
        renderFlow(value);
        return;
      }
    }

    const chosen = { ...slot, start, end };
    const slotError = validateRecruitment({ ...draft, slots: [chosen] }, { confirm: true, now }).slots;
    if (slotError) return errorMessage(slotError, form);
    const slots = draft.slots.map((item, i) => i === index ? chosen : item);
    const error = validateRecruitment({ ...draft, slots }, { now }).slots;
    if (error) return errorMessage(error, form);

    draft.slots = slots;
    draft.duration_hint_minutes = null;
    if (validateRecruitment(draft, { confirm: true, now }).slots) {
      renderFlow(value);
      return;
    }
    acceptAnswer(value, form, false);
  }

  function selectQuickAnswer(value, button) {
    const form = view('assistant');
    const { field: name, value: selected } = button.dataset;
    const { draft } = value;
    readAnswer(value, form);
    switch (name) {
      case 'first_day':
        applyFirstDay(value, selected);
        if (answerError(value)) {
          value.detail = true;
          renderFlow(value);
          return errorMessage(answerError(value));
        }
        break;
      case 'pay_type':
        if (draft.pay_type && draft.pay_type !== selected) draft.pay_vnd_per_person = '';
        draft.pay_type = selected;
        value.payChoosingMode = false;
        if (!recruitmentAmount(draft.pay_vnd_per_person)) {
          renderFlow(value);
          view('assistant').elements.pay_vnd_per_person?.focus({ preventScroll: true });
          return;
        }
        break;
      case 'rate':
        [draft.pay_type, draft.pay_vnd_per_person] = selected.split('/');
        break;
      case 'standard-hours':
      case 'hours':
        return selectQuickHours(value, button, form);
      case 'location': {
        const location = value.metadata.locations[Number(selected)];
        if (!location) return;
        draft.address = location.address;
        draft.area = location.area;
        draft.address_alias = location.alias;
        if (location.position || value.positionAddress !== location.address) value.position = location.position ?? null;
        value.positionAddress = location.address;
        break;
      }
      case 'no-requirements':
        draft.requirements = '';
        draft.notes = '';
        break;
      case 'criteria': {
        const item = value.suggestions?.criteria?.[Number(selected)];
        if (!item) return;
        draft.requirements = item.requirements;
        draft.notes = item.notes;
        break;
      }
      case 'activity_code':
      case 'headcount':
        draft[name] = selected;
        break;
      default:
        return;
    }
    acceptAnswer(value, form, false);
  }

  const actions = {
    retry: value => void open(value.owner, value.options),
    'assistant-skip'(value) {
      const activityAnalysis = value.activityAnalysis;
      value.analysis = null;
      value.activityAnalysis = false;
      value.busy = false;
      value.notice = '';
      if (activityAnalysis) renderFlow(value);
      else {
        value.draft = mergeRecruitmentSuggestion(value.draft, null, value.metadata);
        advance(value, false);
      }
    },
    'assistant-back'(value) {
      readAnswer(value, view('assistant'));
      value.editing = false;
      value.notice = '';
      setStep(value, value.back.pop() ?? 'summary');
    },
    'assistant-edit': (value, button) => editAnswer(value, button.dataset.field),
    'assistant-detail': value => showAnswerDetails(value, true),
    'assistant-main': value => showAnswerDetails(value, false),
    'assistant-pick': selectQuickAnswer,
    'assistant-pay-options'(value) {
      readAnswer(value, view('assistant'));
      value.payChoosingMode = true;
      renderFlow(value);
    },
    'assistant-more-activities'(value) {
      const form = view('assistant');
      const results = form.querySelector('[data-assistant-activity-results]');
      const count = results.querySelectorAll('[data-field="activity_code"]').length;
      value.activityPages = (value.activityPages ?? 1) + 1;
      updateActivityResults(value, form);
      results.querySelectorAll('[data-field="activity_code"]')[count]?.focus();
    },
    'assistant-add-slot'(value) {
      readAnswer(value, view('assistant'));
      value.detail = true;
      value.draft.slots.push({ ...EMPTY_REQUEST_SLOT, day: value.draft.slots.at(-1).day });
      renderFlow(value);
      view('assistant').elements['day-' + (value.draft.slots.length - 1)]?.focus();
    },
    'assistant-remove-slot'(value, button) {
      readAnswer(value, view('assistant'));
      if (value.draft.slots.length > 1) value.draft.slots.splice(Number(button.dataset.index), 1);
      renderFlow(value);
    },
    'assistant-interpret'(value) {
      if (shouldInterpretActivity(value)) void interpret(value, value.activityQuery, true);
    },
    'assistant-gps': value => void locate(value),
    'assistant-draft': value => void saveRequest(value, false),
    voice(value) {
      readAnswer(value, view('assistant'));
      value.voiceReturn = value.step;
      renderVoice(value, 'idle');
    },
    'back-text': backToText,
    'voice-idle': value => void startVoice(value),
    'voice-recording': value => value.recording?.stop(),
    'voice-recorded': value => void sendVoice(value),
    done: () => sheet.close(),
    matching: value => matching.open(value),
    'refresh-progress': value => void refreshProgress(value),
    resolution: openResolution,
    'resolution-back'(value) {
      value.resolution = null;
      renderReview(value);
    },
    'stop-recruiting': renderStop,
    'stop-cancel': renderReview,
    'stop-confirm': (value, button) => void stopRecruitment(value, button),
    duplicate: value => void open(value.owner, { id: value.draft.id, reuse: true }),
    'need-name': value => nameNeed(value, 'new'),
    'need-update': value => void persistNeed(value, view('assistant-summary'), 'update'),
    'need-back'(value) {
      if (value.named?.action === 'rename' || value.removing) {
        value.named = null;
        value.removing = null;
        renderNeeds(value);
      } else if (value.draft.state === 'confirmed') renderReview(value);
      else renderFlow(value);
    },
    'need-more': async value => { await loadNeeds(value.owner, { more: true }); renderNeeds(value); },
    'need-retry': async value => { await loadNeeds(value.owner, { force: true }); renderNeeds(value); },
    'need-reuse': (value, button) => openNeed(value.owner, button.dataset.value),
    'need-edit': (value, button) => openNeed(value.owner, button.dataset.value, true),
    'need-rename'(value, button) {
      const item = needs.items.find(row => row.id === button.dataset.value);
      if (item) nameNeed(value, 'rename', item);
    },
    'need-remove'(value, button) {
      const item = needs.items.find(row => row.id === button.dataset.value);
      if (item) confirmRemove(value, item);
    },
    'need-delete': value => void removeNeed(value),
  };

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-recruitment-action]');
    if (button && editor && current(editor) && (!editor.busy || button.dataset.recruitmentAction === 'assistant-skip')) {
      actions[button.dataset.recruitmentAction]?.(editor, button);
    }
  });
  body.addEventListener('submit', event => {
    const form = event.target;
    if (!editor || !current(editor)) return;
    if (form.dataset.missionResolution === 'requester') {
      event.preventDefault();
      void resolveMission(editor, form);
      return;
    }
    const step = form.dataset.recruitmentView;
    if (!step) return;
    event.preventDefault();
    if (editor.busy) return;
    if (step === 'assistant' && form.querySelector('button[type="submit"]')) acceptAnswer(editor, form);
    if (step === 'assistant-summary' && !editor.templateOnly) void saveRequest(editor, true);
    if (step === 'need-name') void persistNeed(editor, form, editor.named.action);
  });
  body.addEventListener('input', event => {
    const form = view('assistant');
    if (!editor || !form?.contains(event.target)) return;
    const budget = form.querySelector('[data-recruitment-budget]');
    if (budget) {
      const draft = { ...editor.draft, pay_type: field(form, 'pay_type'), pay_vnd_per_person: field(form, 'pay_vnd_per_person') };
      budget.innerHTML = recruitmentBudget(draft, { estimate: true });
    }
    if (event.target.matches('[data-assistant-filter]')) {
      editor.activityQuery = event.target.value;
      editor.activityPages = 1;
      if (editor.suggestedActivity) {
        editor.suggestedActivity = null;
        form.querySelector('[data-suggested-activity]')?.remove();
      }
      updateActivityResults(editor, form);
    }
  });
  sheet.addEventListener('close', () => { if (!sheet.open) reset(); });
  window.addEventListener('pagehide', () => {
    editor?.recording?.cancel();
    if (editor?.voiceState && current(editor)) backToText(editor);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && editor && current(editor) && view('review') && editor.draft.state === 'confirmed') void refreshProgress(editor);
    const hourCards = view('assistant')?.querySelector('[data-hour-refresh]');
    if (!document.hidden && hourCards && editor && current(editor) && !editor.busy
        && Number(hourCards.dataset.hourRefresh) <= Date.now()) renderFlow(editor);
  });
  return { open, openNeeds, openNeed, loadNeeds, needs: () => needs.items, reset,
    refreshVisibleProgress(job) {
      if (editor?.draft?.state === 'confirmed' && (!job || editor.draft.id === job) && sheet.open && view('review')) {
        void refreshProgress(editor);
      }
    },
    clearNeeds() {
      needs = { items: [] };
      quickAnswers = {};
    } };
}
