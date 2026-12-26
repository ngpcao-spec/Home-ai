import { icon } from '../components/icons.js';
import { currentPosition } from '../services/live-availability.js';
import { RADIUS_OPTIONS } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';
import { invitationConfirmation, invitationMessages } from './invitations.js';
import { createMatchingPhotos } from './matching-photos.js';
import { renderWorkerProfile, workerDistance, workerFavorite, workerName,
  workerPhoto, workerProfileTitle, workerRating } from './matching-worker-profile.js';

const title = 'Chọn người';
const labels = { manual: 'Tự chọn', auto: 'Tự động', favorites: 'Người yêu thích' };
const radii = Object.fromEntries([...RADIUS_OPTIONS.map(radius => [String(radius), String(radius / 1000) + ' km']), ['nha_trang', 'Cả Nha Trang']]);
const statusMessages = {
  unconfirmed: 'Bạn cần xác nhận yêu cầu trước khi tìm người.',
  incomplete: 'Yêu cầu còn thiếu thông tin. Hãy kiểm tra lại nội dung và khung giờ.',
  activity_unavailable: 'Hoạt động này hiện không còn nhận yêu cầu.',
  instant_day_required: 'Khung giờ đầu tiên của yêu cầu cần người ngay phải bắt đầu hôm nay theo giờ Việt Nam.',
  started: 'Khung giờ đầu tiên đã bắt đầu. Hãy tạo yêu cầu với thời gian mới.',
  job_location_required: 'Hãy đến địa chỉ ghi trên yêu cầu rồi xác nhận vị trí nơi làm việc.',
  zone_unavailable: 'Ranh giới Nha Trang chưa được xác nhận. Hãy chọn một bán kính tính bằng kilômét.',
};
const option = (key, label, current) => '<option value="' + html(key) + '"' + (key === current ? ' selected' : '') + '>' + html(label) + '</option>';
const action = (id, label, style = 'outline', extra = '') => '<button type="button" class="button ' + style
  + '" data-match-action="' + id + '" ' + extra + '>' + label + '</button>';

function candidateCard(candidate, state, mode, activity) {
  const name = workerName(candidate);
  const invited = state.invited?.has(candidate.id);
  const selectedLabel = candidate.unavailable ? '<span class="badge">Không còn phù hợp</span>'
    : invited ? '<span class="badge">Đã gửi lời mời</span>'
      : candidate.planned_selection && !state.invited?.size ? '<span class="badge match-plan">Trong lượt dự kiến</span>' : '';
  const checkout = mode === 'auto' || invited ? '' : '<label class="match-check"><input type="checkbox" data-match-candidate value="'
    + html(candidate.id) + '" aria-label="Chọn ' + name + '"' + (state.selected.has(candidate.id) ? ' checked' : '')
    + (state.busy || candidate.unavailable || candidate.selectable === false ? ' disabled' : '') + '></label>';
  return '<article class="card match-candidate"><button type="button" class="match-profile-link" data-match-action="profile" value="'
    + html(candidate.id) + '" aria-label="Xem hồ sơ ' + name + '"' + (state.busy ? ' disabled' : '') + '>'
    + workerPhoto(candidate) + '<span class="match-profile-summary"><strong class="match-name">' + name + '</strong>'
    + '<span class="match-secondary">' + html(activity) + '</span>' + workerRating(candidate)
    + '<span class="match-distance match-secondary">' + icon('pin') + ' ' + workerDistance(candidate) + '</span>'
    + selectedLabel + '<span class="match-profile-label">Xem hồ sơ ' + icon('chevronRight') + '</span></span></button>'
    + '<div class="match-candidate-actions">' + checkout + workerFavorite(candidate, state.busy) + '</div></article>';
}

function renderResults(result, state) {
  if (!result) return '';
  if (result.status !== 'ok') {
    const locate = result.status === 'job_location_required'
      ? '<p class="match-address">' + html(state.request.address) + '</p>' + action('locate', state.busy ? 'Đang xác định vị trí…' : 'Xác nhận vị trí nơi làm việc', 'outline', state.busy ? 'disabled' : '')
      : '';
    return '<div class="card match-notice" role="status"><p>' + html(statusMessages[result.status] || 'Chưa thể tìm người lúc này.') + '</p>' + locate + '</div>';
  }
  const note = [];
  if (result.unverified.locations) note.push(result.unverified.locations + ' người chưa đủ thông tin vị trí để xác định khoảng cách.');
  if (result.unverified.requirements) note.push('Cần xác nhận yêu cầu bắt buộc với ' + result.unverified.requirements + ' người.');
  const searched = state.expand ? '<p class="recruitment-note">Đang xem cả ứng viên ngoài danh sách yêu thích.</p>' : '';
  const notices = note.length ? '<div class="card match-notice" role="status"><p>' + note.join('</p><p>') + '</p></div>' : '';
  const candidates = state.mode === 'favorites' && !state.expand
    ? result.candidates.filter(candidate => !candidate.removedFavorite) : result.candidates;
  const unavailable = result.candidates.length - candidates.filter(candidate => !candidate.unavailable).length;
  const eligibleCount = Math.max(0, result.eligible_count - unavailable);
  const count = '<strong role="status">' + eligibleCount + ' người phù hợp</strong>';
  const emptyMessage = note.length ? 'Chưa xác nhận được người phù hợp với yêu cầu này.' : 'Chưa tìm được người phù hợp với yêu cầu này.';
  const empty = !eligibleCount && !candidates.length ? '<p class="card match-notice">' + emptyMessage + '</p>' : '';
  const rated = candidates.filter(candidate => candidate.rating !== null);
  const newcomers = candidates.filter(candidate => candidate.rating === null);
  const group = candidates => candidates.map(candidate => candidateCard(candidate, state, result.mode, result.activity)).join('');
  const plan = result.mode === 'auto'
    ? '<p class="recruitment-note">' + (state.invited?.size
      ? 'Lượt tiếp theo chọn trong số người phù hợp chưa được mời.'
      : 'Dự kiến chọn ' + result.planned_count + ' người cho lượt đầu. Chưa gửi lời mời.') + '</p>'
    : '<p class="recruitment-note" data-match-selected role="status">Đã chọn ' + state.selected.size + ' người. Chưa gửi lời mời.</p>';
  const paging = result.pages > 1 ? '<nav class="match-pagination" aria-label="Trang kết quả">'
    + action('previous', 'Trước', 'outline', result.page === 1 ? 'disabled' : '')
    + '<span>Trang ' + result.page + ' / ' + result.pages + '</span>'
    + action('next', 'Tiếp', 'outline', result.page === result.pages ? 'disabled' : '') + '</nav>' : '';
  const expand = result.needs_expansion
    ? '<div class="card match-notice"><p>Danh sách yêu thích chưa đủ người phù hợp.</p>' + action('expand', 'Tìm ngoài danh sách yêu thích') + '</div>' : '';
  const distanceNote = eligibleCount ? '<p class="recruitment-note">Khoảng cách đường chim bay chỉ để tham khảo. Giờ đến tùy hành trình thực tế.</p>' : '';
  const preview = eligibleCount && result.remaining > 0 && state.canInvite
    ? action('preview-wave', 'Xem và gửi lời mời', 'primary', state.busy || (state.mode !== 'auto' && !state.selected.size) ? 'disabled' : '') : '';
  return count + searched + notices + empty + distanceNote + plan
    + (rated.length ? '<h3>Đã có đánh giá</h3>' + group(rated) : '')
    + (newcomers.length ? '<h3>Người mới</h3>' + group(newcomers) : '')
    + paging + expand + preview;
}

export function renderMatching(state) {
  if (state.profile) return renderWorkerProfile(state);
  if (state.confirmation) return invitationConfirmation(state);
  const result = state.result;
  const modeOptions = Object.entries(labels).map(([key, name]) => option(key, name, state.mode)).join('');
  const radiusOptions = Object.entries(radii).map(([key, name]) => option(key, name, state.radius)).join('');
  const activity = result?.activity || state.activity;
  const first = state.request.slots[0];
  const hours = first ? first.day.split('-').reverse().join('/') + ' · ' + first.start + '–' + first.end : '';
  return '<section class="sheet-form match-view" data-recruitment-view="matching">'
    + '<div class="sheet-callout match-brief"><div><strong>' + html(activity) + '</strong><span>' + html(hours)
    + (state.request.slots.length > 1 ? ' · ' + state.request.slots.length + ' khung giờ' : '') + '</span></div><strong>Cần '
    + html(result?.remaining ?? state.request.headcount) + ' người</strong></div>'
    + '<div class="card match-controls"><div class="recruitment-pair">'
    + '<label class="field">Cách chọn người<select data-match-mode ' + (state.busy ? 'disabled' : '') + '>' + modeOptions + '</select></label>'
    + '<label class="field">Bán kính tìm kiếm<select data-match-radius ' + (state.busy ? 'disabled' : '') + '>' + radiusOptions + '</select></label></div>'
    + action('search', state.busy ? 'Đang kiểm tra…' : 'Tìm người phù hợp', 'primary', state.busy ? 'disabled' : '')
    + '</div><p class="form-error" role="alert">' + html(state.error || '') + '</p>'
    + renderResults(result, state) + action('back', 'Quay lại yêu cầu') + '</section>';
}

export function createRecruitmentMatching({ body, showSheet, repository, invitationRepository, current, back, sent }) {
  let active;
  const photos = createMatchingPhotos(body, ({ owner, job, ...criteria }, ids, signal) =>
    repository().photos(owner, job, criteria, ids, signal));
  const valid = () => active && current(active.editor) && body.querySelector('[data-recruitment-view="matching"]');
  const reset = () => {
    photos.reset();
    active = null;
  };
  const paint = (scroll = 0) => {
    const heading = active.profile ? workerProfileTitle : active.confirmation ? 'Xác nhận gửi lời mời' : title;
    showSheet(heading, renderMatching(active));
    body.scrollTop = scroll;
    photos.show(active);
  };
  const focusAction = (name, value) => {
    [...body.querySelectorAll('[data-match-action="' + name + '"]:not([disabled])')]
      .find(button => value === undefined || button.value === value)?.focus({ preventScroll: true });
  };
  const findCandidate = (state, id) => state.result?.candidates.find(item => item.id === id);

  function closeProfile(state) {
    const { candidate, scroll } = state.profile;
    state.profile = null;
    state.error = '';
    paint(scroll);
    focusAction('profile', candidate.id);
  }

  async function loadProfile(state, profile, select = false) {
    const { candidate } = profile;
    profile.status = select ? 'checking' : 'loading';
    state.busy = select;
    state.error = '';
    const scroll = select ? body.scrollTop : 0;
    paint(scroll);
    const showing = () => active === state && valid() && state.profile === profile;
    let choose = false;
    try {
      const info = await repository().profile(state.editor.owner, state.request.id, candidate.id, state);
      if (!showing()) return;
      profile.info = info;
      profile.status = info ? 'ready' : 'unavailable';
      candidate.unavailable = !info;
      candidate.selectable = info?.selectable === true;
      if (info) candidate.favorite = info.favorite;
      if (!candidate.selectable) state.selected.delete(candidate.id);
      if (select && candidate.selectable) {
        state.selected.add(candidate.id);
        choose = true;
      }
    } catch {
      profile.status = select ? 'ready' : 'error';
      if (select) state.error = 'Chưa thể kiểm tra người này. Vui lòng thử lại.';
    } finally {
      if (showing()) {
        state.busy = false;
        if (choose) closeProfile(state);
        else {
          paint(scroll);
          focusAction(select && candidate.selectable ? 'select-profile' : 'back-profile');
        }
      }
    }
  }

  function openProfile(state, id) {
    const candidate = findCandidate(state, id);
    if (!candidate) return;
    state.profile = { candidate, scroll: body.scrollTop };
    void loadProfile(state, state.profile);
  }

  function selectProfile(state) {
    const { candidate, info } = state.profile;
    if (state.selected.delete(candidate.id)) closeProfile(state);
    else if (info?.selectable && (state.mode !== 'favorites' || state.expand || candidate.favorite)) {
      void loadProfile(state, state.profile, true);
    }
  }

  function open(editor, { search = false } = {}) {
    if (editor.draft.state !== 'confirmed') return;
    const request = editor.draft;
    const replacement = editor.progress?.replacement;
    const mode = replacement?.mode ?? request.selection_mode;
    active = { editor, request, activity: editor.metadata.catalogue.find(item => item.code === request.activity_code)?.label || 'Yêu cầu tuyển người',
      mode: Object.hasOwn(labels, mode) ? mode : 'manual', radius: replacement?.radius ?? editor.radius ?? String(editor.metadata.default_radius_m ?? 5000), page: 1,
      expand: false, error: '', selected: new Set(), result: null, busy: false, canInvite: Boolean(invitationRepository),
      invited: new Set(editor.progress?.invitations?.map(item => item.candidate)) };
    paint();
    if (search) void run(active, { position: editor.position });
  }
  async function run(state, { page = 1, expand = state.expand, locate = false, position } = {}) {
    if (state.busy) return;
    state.busy = true;
    state.error = '';
    state.expand = expand;
    paint(locate ? body.scrollTop : 0);
    try {
      const coordinates = locate ? await currentPosition(navigator.geolocation) : position;
      if (active !== state || !valid()) return;
      if (coordinates) await repository().setJobLocation(state.editor.owner, state.request.id, state.request.revision, coordinates);
      if (active !== state || !valid()) return;
      state.result = await repository().search(state.editor.owner, state.request.id, { mode: state.mode, radius: state.radius, expand, page });
      state.page = state.result.page || page;
    } catch (error) {
      if (error?.message === 'LAMTHEM_MATCH_LOCATION_FIXED') {
        state.error = 'Vị trí đã được xác nhận. Hãy dùng yêu cầu mới nếu bạn muốn đổi địa điểm.';
      } else {
        state.error = locate ? 'Không thể xác nhận vị trí. Hãy cho phép truy cập vị trí và thử lại.'
          : 'Chưa thể tìm người. Vui lòng kiểm tra kết nối và thử lại.';
      }
    } finally {
      state.busy = false;
      if (active === state && valid()) paint();
    }
  }

  async function changeFavorite(state, id) {
    const candidate = findCandidate(state, id);
    if (!candidate) return;
    const scroll = body.scrollTop;
    state.busy = true;
    state.error = '';
    paint(scroll);
    let refresh = false;
    try {
      const saved = await repository().setFavorite(state.editor.owner, state.request.id, id, !candidate.favorite);
      candidate.favorite = saved.favorite;
      refresh = !saved.favorite && state.mode === 'favorites' && !state.expand;
      candidate.removedFavorite = refresh;
      if (refresh) state.selected.delete(id);
    } catch {
      state.error = 'Chưa thể cập nhật danh sách yêu thích. Vui lòng thử lại.';
    } finally {
      state.busy = false;
      if (active === state && valid()) {
        if (refresh && !state.profile) {
          state.result = null;
          void run(state, { page: state.page });
        } else {
          paint(scroll);
          focusAction('favorite', id);
        }
      }
    }
  }

  async function updateWave(state, confirm) {
    const criteria = { mode: state.mode, radius: state.radius, expand: state.expand, selected: [...state.selected] };
    state.busy = true;
    state.error = '';
    paint(confirm ? 0 : body.scrollTop);
    try {
      const result = await invitationRepository().wave(state.editor.owner, state.request.id, criteria,
        confirm ? state.confirmation : null);
      if (active !== state || !valid()) return;
      if (result.status === 'ready') {
        state.confirmation = { ...result, key: crypto.randomUUID() };
      } else if (result.status === 'sent') {
        reset();
        sent(state.editor, result.count);
        return;
      } else {
        state.confirmation = null;
        if (result.status === 'selection_changed') {
          state.selected = new Set(result.candidates);
        }
        state.error = invitationMessages[result.status] || statusMessages[result.status] || 'Chưa thể chuẩn bị lời mời.';
      }
    } catch {
      state.error = confirm
        ? 'Chưa xác nhận được kết quả gửi. Bạn có thể gửi lại cùng lượt hoặc kiểm tra tiến độ.'
        : 'Không thể kiểm tra người được chọn. Hãy kiểm tra kết nối và thử lại.';
    } finally {
      state.busy = false;
      if (active === state && valid()) paint();
    }
  }

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-match-action]');
    if (!button || !valid()) return;
    const actionName = button.dataset.matchAction;
    if (active.profile) {
      if (active.busy) return;
      if (actionName === 'back-profile') closeProfile(active);
      if (actionName === 'retry-profile') void loadProfile(active, active.profile);
      if (actionName === 'select-profile') selectProfile(active);
      if (actionName === 'favorite') void changeFavorite(active, button.value);
    } else if (actionName === 'back' && !active.busy) {
      const { editor } = active;
      reset();
      back(editor);
    } else if (!active.busy) {
      if (actionName === 'search' || actionName === 'expand') {
        active.selected.clear();
        active.result = null;
        void run(active, { expand: actionName === 'expand' });
      }
      if (actionName === 'locate') void run(active, { locate: true });
      if (actionName === 'previous') void run(active, { page: active.page - 1 });
      if (actionName === 'next') void run(active, { page: active.page + 1 });
      if (actionName === 'profile') openProfile(active, button.value);
      if (actionName === 'favorite') void changeFavorite(active, button.value);
      if (actionName === 'preview-wave') void updateWave(active, false);
      if (actionName === 'send-wave') void updateWave(active, true);
      if (actionName === 'back-confirmation') {
        active.confirmation = null;
        active.error = '';
        paint();
      }
    }
  });
  body.addEventListener('error', event => {
    if (event.target.matches('.match-photo img')) event.target.hidden = true;
  }, true);
  body.addEventListener('change', event => {
    const field = event.target;
    if (!valid() || active.busy) return;
    if (field.matches('[data-match-candidate]')) {
      if (field.checked) active.selected.add(field.value);
      else active.selected.delete(field.value);
      body.querySelector('[data-match-selected]').textContent = 'Đã chọn ' + active.selected.size + ' người. Chưa gửi lời mời.';
      const preview = body.querySelector('[data-match-action="preview-wave"]');
      if (preview) preview.disabled = !active.selected.size;
    } else if (field.matches('[data-match-mode], [data-match-radius]')) {
      active.mode = body.querySelector('[data-match-mode]').value;
      active.radius = body.querySelector('[data-match-radius]').value;
      active.expand = false;
      active.result = null;
      active.error = '';
      active.selected.clear();
      paint();
      body.querySelector(field.matches('[data-match-mode]') ? '[data-match-mode]' : '[data-match-radius]').focus();
    }
  });

  return { open, reset };
}
