import { readRules, showWeek, editDay } from './screens/schedule.js';
import config from './auth-config.js';
import { icon } from './components/icons.js';
import { focusScreen, highlightNavigation, renderHeaderLocation, renderNavigation, screenLabel, tabFromHash, watchViewport } from './components/shell.js';
import { monthDays, shiftDays, shiftMonths, todayInVietnam, weekDays } from './domain/calendar.js';
import { notificationLink, notificationRoute } from './domain/notification-links.js';
import { accountFavorites, accountSection, profileEditForm, renderAccountProfile, renderLogin, renderProfileIdentity } from './screens/account.js';
import { createAccountPhoto } from './screens/account-photo.js';
import { renderCalendar } from './screens/calendar.js';
import { createChat } from './screens/chat.js';
import { collectHomeMissions, homeCount, needsMoreHomeRequests, renderHeroHours, renderHome, renderHomeRequests, renderReadyCard,
  renderUpcoming } from './screens/home.js';
import { createInvitationInbox } from './screens/invitation-inbox.js';
import { JOB_TABS, renderJobs } from './screens/jobs.js';
import { liveAvailabilityEnd, liveAvailabilityForm } from './screens/live-availability.js';
import { renderMessageCenter } from './screens/messages.js';
import { createParticipantPhotos } from './screens/participant-photos.js';
import { createReferenceLocationEditor } from './screens/match-reference.js';
import { createRecruitmentEditor } from './screens/recruitment-editor.js';
import { renderRecruitmentList } from './screens/recruitment.js';
import { createSettlement } from './screens/settlement.js';
import { createReviewRepository, createReviews } from './screens/reviews.js';
import { PROFILE_SECTIONS } from './screens/profile.js';
import { createWorkerActivitiesEditor } from './screens/worker-activities.js';
import { createWorkerRegistration } from './screens/worker-registration.js';
import { makeAuthReturnStore, openLamThemAccount, readOAuthReturn } from './services/account-auth.js';
import { createInvitationRepository } from './services/invitation-repository.js';
import { createChatRepository } from './services/chat-repository.js';
import { createLiveAvailabilityRepository, currentPosition } from './services/live-availability.js';
import { createMatchingRepository } from './services/matching-repository.js';
import { createProfilePhotoRepository, createProfileRepository, normalizeProfileInput } from './services/profile-repository.js';
import { openGoogleWindow, returnGoogleToOpener, takeGoogleReturnWindow, takeGoogleWindowReturn } from './services/pwa-oauth.js';
import { createRecruitmentRepository } from './services/recruitment-repository.js';
import { createSavedNeedsRepository } from './services/saved-needs-repository.js';
import { createSettlementRepository } from './services/settlement-repository.js';
import { createWorkerActivitiesRepository } from './services/worker-activities-repository.js';
import { createWorkerRegistrationRepository } from './services/worker-registration-repository.js';
import { escapeHtml } from './utils/html.js';
import { createLamThemPush } from './services/web-push.js';
import { pushSettings } from './screens/push.js';
import { createIncomingOffers } from './screens/incoming-offer.js';

const main = document.querySelector('#screen');
const navigation = document.querySelector('#navigation');
const headerActions = document.querySelector('#header-actions');
const sheet = document.querySelector('#sheet');
const sheetTitle = document.querySelector('#sheet-title');
const sheetBody = document.querySelector('#sheet-body');
const closeButton = document.querySelector('#sheet-close');
const toast = document.querySelector('#toast');

const sandbox = config.mode === 'sandbox';
const returnStore = makeAuthReturnStore(() => window.sessionStorage, sandbox);
const calendar = { day: todayInVietnam(), mode: 'week' };
const emptyData = {
  mode: 'account', invitations: [], accepted: [], posted: [], completed: [], available: [],
  weekly: Array.from({ length: 7 }, () => []),
};
let pendingNotification = notificationRoute(location.hash);
let screen = pendingNotification ? 'jobs' : tabFromHash(location.hash) ?? 'home';
let jobsTab = pendingNotification?.kind === 'recruitment' ? 'posted' : 'invitations';
let loginState = 'checking';
let loginMessage = '';
let userId = null;
let profile = null;
let profileError = '';
let profileLoad = null;
let epoch = 0;
let sessionTransition = 0;
let signingOut = false;
let signOutError = '';
let request = '';
let suspendedDraft = null;
let toastTimer;
let auth;
let googleWindow = null;
let profiles;
let profilePhotos;
let workerActivities;
let registrationRepository;
let scheduleClient;
let schedule;
let scheduleRequest = 0;
let liveAvailability;
let availabilityStatus = 'loading';
let availabilityUntil = null;
let availabilityTimer;
let availabilityRequest = 0;
let recruitment;
let savedNeeds;
let matching;
const participantPhotos = createParticipantPhotos(document.body, (owner, refs, signal) =>
  matching.participantPhotos(owner, refs, signal));
let invitations;
let chatRepository;
let settlementRepository;
let reviewRepository;
let webPush;
let unreadThreads = [];
let upcoming = {};
const emptyBookings = () => ({ range: '', items: [], error: false, ready: false });
let calendarBookings = emptyBookings();
let calendarBookingRequest = 0;
const newRequestsList = () => ({ items: [], more: false, loading: false, ready: false, error: false });
let requestsList = newRequestsList();
const accountPhoto = createAccountPhoto({
  picker: document.querySelector('#profile-photo-file'),
  getOwner: () => profile?.user_id === userId ? userId : null,
  getRepository: () => profilePhotos,
  changed: refreshProfilePhoto,
});

function updateAvailability(status, until = null) {
  clearTimeout(availabilityTimer);
  availabilityStatus = status;
  availabilityUntil = until > Date.now() ? until : null;
  if (availabilityUntil && status === 'ready') {
    availabilityTimer = setTimeout(() => updateAvailability('ready'), availabilityUntil - Date.now());
  }
  if (screen === 'home') {
    const card = main.querySelector('#availability-switch');
    if (card) {
      const focused = document.activeElement === card;
      card.outerHTML = renderReadyCard({ availabilityUntil, availabilityStatus });
      if (focused) main.querySelector('#availability-switch').focus({ preventScroll: true });
    } else renderAccount();
  }
}

async function loadAvailability() {
  const owner = userId;
  const requestEpoch = epoch;
  if (!owner || availabilityStatus === 'saving') return;
  const token = ++availabilityRequest;
  updateAvailability('loading');
  try {
    if (!await loadProfile()) throw new Error('Profile unavailable');
    if (requestEpoch !== epoch || token !== availabilityRequest) return;
    const until = await liveAvailability.load(owner);
    if (requestEpoch === epoch && token === availabilityRequest) updateAvailability('ready', until);
  } catch {
    if (requestEpoch === epoch && token === availabilityRequest) updateAvailability('error');
  }
}

function refreshVisibleAvailability() {
  if (screen === 'home' && document.visibilityState === 'visible' && !sheet.open
    && availabilityStatus !== 'loading') void loadAvailability();
}

async function changeAvailability(until, position) {
  const requestEpoch = epoch;
  const owner = userId;
  if (!owner || availabilityStatus !== 'ready') return;
  availabilityRequest++;
  updateAvailability('saving', availabilityUntil);
  try {
    const confirmed = await liveAvailability.save(owner, until, position);
    if (requestEpoch !== epoch) return;
    updateAvailability('ready', confirmed);
    announce(confirmed > Date.now() ? 'Đã bật chế độ nhận việc ngay.' : 'Đã tắt chế độ nhận việc ngay.');
  } catch {
    if (requestEpoch === epoch) {
      updateAvailability('error');
      announce('Không thể xác nhận thay đổi. Hãy kiểm tra lại trạng thái.');
    }
  }
}

async function enableAvailability(form) {
  const button = form.querySelector('[type=submit]');
  const note = form.querySelector('[role=alert]');
  const requestEpoch = epoch;
  if (button.disabled || !userId || availabilityStatus !== 'ready') return;
  const limit = () => liveAvailabilityEnd(form.dataset.day, form.elements.until.value);
  if (!limit()) {
    note.textContent = 'Hãy chọn giờ kết thúc muộn hơn hiện tại hoặc chọn 00:00.';
    return;
  }
  button.disabled = true;
  form.elements.until.disabled = true;
  note.textContent = 'Đang lấy vị trí…';
  try {
    const position = await currentPosition(navigator.geolocation);
    if (requestEpoch !== epoch || !sheet.open || !sheetBody.contains(form)) return;
    const until = limit();
    if (!until) {
      note.textContent = 'Giờ kết thúc đã qua. Hãy mở lại và chọn giờ mới.';
      return;
    }
    sheet.close();
    await changeAvailability(until, position);
  } catch (error) {
    if (requestEpoch !== epoch) return;
    note.textContent = error?.code === 1
      ? 'Bạn chưa cho phép vị trí. Lịch làm việc của bạn vẫn giữ nguyên.'
      : 'Không lấy được vị trí. Hãy thử lại. Lịch làm việc của bạn vẫn giữ nguyên.';
  } finally {
    button.disabled = false;
    form.elements.until.disabled = false;
  }
}

async function loadSchedule(background = false) {
  const owner = userId;
  const token = ++scheduleRequest;
  schedule = null;
  if (!background) renderAccount();
  try {
    if (!await loadProfile()) throw new Error('Profile unavailable');
    if (token !== scheduleRequest) return;
    const {data,error} = await scheduleClient.rpc('lamthem_get_schedule',{p_owner:owner});
    if (token !== scheduleRequest) return;
    if (error) throw error;
    schedule = readRules(data,owner);
  } catch {
    if (token !== scheduleRequest) return;
    schedule = false;
  }
  if (screen === 'calendar') renderAccount();
  else if (screen === 'home') {
    const data = { ...schedule, today: todayInVietnam() };
    const hours = main.querySelector('.jade-hero-hours');
    if (hours) hours.outerHTML = renderHeroHours(data);
  }
}

async function loadCalendarBookings() {
  const owner = userId;
  if (!owner) return;
  const dates = calendar.mode === 'month' ? monthDays(calendar.day) : weekDays(calendar.day);
  const range = dates[0] + ':' + dates.at(-1);
  if (calendarBookings.range === range) return;
  calendarBookings = { ...emptyBookings(), range };
  const token = ++calendarBookingRequest;
  try {
    const data = await invitations.calendar(owner, dates[0], dates.at(-1));
    if (token !== calendarBookingRequest || userId !== owner) return;
    calendarBookings.items = data.bookings;
    calendarBookings.ready = true;
  } catch {
    if (token !== calendarBookingRequest || userId !== owner) return;
    calendarBookings.error = true;
  }
  if (screen === 'calendar') renderAccount();
}

function homeActivity() {
  return {
    upcoming,
    pendingInvitations: invitationInbox.homePending(),
    homeMissions: upcoming.bookings ? collectHomeMissions(upcoming.bookings, invitationInbox.chatState().items) : null,
  };
}

function paintHomeActivity() {
  if (screen !== 'home') return;
  const panel = main.querySelector('[data-home-upcoming]');
  if (!panel) return;
  const data = homeActivity();
  main.querySelector('[data-home-invitation-count]').textContent = homeCount(data.pendingInvitations);
  main.querySelector('[data-home-mission-count]').textContent = homeCount(data.homeMissions?.length);
  const markup = renderUpcoming(data);
  if (panel.innerHTML === markup) return;
  const focused = panel.contains(document.activeElement) ? document.activeElement.dataset.value : null;
  panel.innerHTML = markup;
  if (focused) [...panel.querySelectorAll('[data-value]')].find(card => card.dataset.value === focused)?.focus({ preventScroll: true });
}

async function loadUpcoming() {
  const owner = userId;
  if (!owner || screen !== 'home' || upcoming.loading) return;
  const load = { ...upcoming, loading: true, error: false };
  upcoming = load;
  paintHomeActivity();
  const first = todayInVietnam();
  const [calendar, next] = await Promise.allSettled([
    invitations.calendar(owner, first, shiftDays(first, 29)),
    invitations.upcoming(owner),
  ]);
  if (userId !== owner || upcoming !== load) return;
  if (calendar.status === 'fulfilled' && Array.isArray(calendar.value.bookings)) load.bookings = calendar.value.bookings;
  else load.error = true;
  if (next.status === 'fulfilled') load.item = next.value.upcoming;
  load.loading = false;
  paintHomeActivity();
}

function refreshHomeActivity() {
  if (!userId || screen !== 'home') return;
  void loadUpcoming();
  void invitationInbox.load('accepted');
}

function refreshCalendarBookings() {
  calendarBookingRequest++;
  calendarBookings = emptyBookings();
  if (screen === 'calendar') void loadCalendarBookings();
}

function openSchedule(key) {
  if (!schedule) return;
  const owner = userId;
  const token = scheduleRequest;
  editDay({
    key, schedule, showSheet, body:sheetBody,
    reload() { sheet.close(); void loadSchedule(); },
    async save(day, before, slots, form) {
      if (token !== scheduleRequest) throw {code:'40001'};
      const {data,error} = await scheduleClient.rpc('lamthem_set_schedule',{
        p_owner:owner,p_day:day,p_before:before,p_slots:slots,
      });
      if (token !== scheduleRequest) return;
      if (error) throw error;
      schedule = readRules(data,owner);
      if (screen === 'calendar') renderAccount();
      if (sheet.open && sheetBody.contains(form)) {
        if (day.length === 1) showWeek(showSheet,schedule.weekly);
        else sheet.close();
      }
      announce('Đã lưu lịch.');
    }
  });
}

const workerEditor = createWorkerActivitiesEditor({
  sheet, body: sheetBody, showSheet, connectionMessage,
  load: owner => workerActivities.load(owner),
  save: (owner, revision, entries) => workerActivities.save(owner, revision, entries),
});

const workerRegistration = createWorkerRegistration({
  sheet, body: sheetBody, showSheet, owner: () => userId,
  repository: () => registrationRepository, ensureProfile: loadProfile,
  onSaved() {
    void loadProfile(true);
    void loadSchedule(true);
  },
});

function updatePostedPanel() {
  if (screen === 'home') {
    const panel = main.querySelector('[data-home-posted]');
    if (panel) panel.innerHTML = renderHomeRequests(requestsList);
  } else if (screen === 'jobs' && jobsTab === 'posted') {
    const panel = main.querySelector('#job-results');
    if (panel) panel.innerHTML = renderRecruitmentList(requestsList);
  }
}

function loadHomeRequests() {
  if (!requestsList.ready || needsMoreHomeRequests(requestsList)) void loadRequests(requestsList.ready);
}

async function loadRequests(more = false) {
  const owner = userId;
  const list = requestsList;
  if (!owner || list.loading) return;
  list.loading = true;
  list.error = false;
  updatePostedPanel();
  try {
    let before = more ? list.items.at(-1) : null;
    do {
      const data = await recruitment.list(owner, before);
      if (list !== requestsList || owner !== userId) return;
      if (!Array.isArray(data.items)) throw new Error('Invalid Làm Thêm request list');
      list.items = before ? [...list.items, ...data.items] : data.items;
      list.more = data.items.length === 20;
      list.ready = true;
      before = data.items.at(-1);
    } while (screen === 'home' && needsMoreHomeRequests(list));
  } catch {
    list.error = true;
  } finally {
    list.loading = false;
    if (list === requestsList) updatePostedPanel();
  }
}

const recruitmentEditor = createRecruitmentEditor({
  sheet, body: sheetBody, showSheet, connectionMessage,
  repository: () => recruitment,
  needsRepository: () => savedNeeds,
  announce,
  matchingRepository: () => matching,
  invitationRepository: () => invitations,
  onInvitationsSent: count => announce('Đã gửi ' + count + ' lời mời riêng.'),
  ensureProfile: loadProfile,
  onSaved(confirmed) {
    request = '';
    requestsList = newRequestsList();
    if (screen === 'home' || (screen === 'jobs' && jobsTab === 'posted')) void loadRequests();
    announce(confirmed ? 'Đã xác nhận yêu cầu.' : 'Đã lưu bản nháp.');
  },
});

const invitationInbox = createInvitationInbox({
  sheet, body: sheetBody, showSheet, announce, repository: () => invitations, owner: () => userId,
  update() {
    if (screen === 'home') paintHomeActivity();
    if (screen === 'messages') updateMessageCenter();
    if (screen === 'jobs' && jobsTab !== 'posted') {
      const tab = main.querySelector('#job-tab-' + jobsTab);
      const focused = document.activeElement === tab;
      renderAccount();
      if (focused) main.querySelector('#job-tab-' + jobsTab)?.focus({ preventScroll: true });
    }
  },
  unreadChats: async owner => (await chatRepository.unread(owner)).threads,
  inspected: id => incomingOffers.inspect(id),
  presentIncomingOffer: (owner, result) => incomingOffers.openFromNotification(owner, result),
  accepted() {
    refreshCalendarBookings();
    void loadUpcoming();
  },
  reconfirmed: () => void loadUpcoming(),
  missionChanged: () => {
    refreshCalendarBookings();
    void loadUpcoming();
  },
});
const incomingOffers = createIncomingOffers({
  repository: () => invitations,
  openDetail: invitationInbox.open,
  detailIsOpen: () => sheet.open,
  changed: refreshPushSettings,
  announce,
  onRecruitmentResponse(event, job) {
    if (!document.hidden) {
      announce(event === 'worker_accepted' ? 'Đã có người nhận việc.' : 'Có người từ chối lời mời.');
    }
    invitationInbox.refreshVisibleNotifications();
    recruitmentEditor.refreshVisibleProgress(job);
  },
  onInvitationChanged() {
    if (screen === 'home') void invitationInbox.load('accepted');
  },
  onConnected() {
    if (screen === 'home') void invitationInbox.load('accepted');
    invitationInbox.refreshVisibleNotifications();
    recruitmentEditor.refreshVisibleProgress();
  },
});
sheet.addEventListener('close', () => {
  if (!sheet.open) {
    invitationInbox.close();
    incomingOffers.resume();
  }
});

const privateChat = createChat({
  sheet, body: sheetBody, show: (title, content) => showSheet(title, content, 'chat'), repository: () => chatRepository, announce,
  updateUnread(count, threads) {
    const button = headerActions.querySelector('[data-action="notifications"]');
    const unreadLabel = count ? count + ' tin nhắn chưa đọc' : '';
    button.dataset.unread = threads.length > 0;
    const status = button.querySelector('[data-chat-unread]');
    const description = unreadLabel || (threads.length ? 'Có tin nhắn chưa đọc' : '');
    if (status.textContent !== description) status.textContent = description;

    const tab = navigation.querySelector('[data-screen="messages"]');
    const badge = tab.querySelector('.jade-nav-unread');
    badge.hidden = !count;
    badge.textContent = count ? (count > 99 ? '99+' : String(count)) : '';
    if (count) tab.setAttribute('aria-label', screenLabel('messages') + ', ' + unreadLabel);
    else tab.removeAttribute('aria-label');

    unreadThreads = threads;
    if (screen === 'messages') updateMessageCenter();
    if (sheetBody.querySelector('[data-notification-center]')) invitationInbox.refreshVisibleNotifications();
  },
  openMission({ requester, job, invitation }) {
    if (requester) void recruitmentEditor.open(userId, { id: job });
    else void invitationInbox.open(invitation);
  },
});

function openChat(id, collective = false) {
  invitationInbox.close();
  recruitmentEditor.reset();
  if (collective) void privateChat.openBroadcast(id);
  else void privateChat.open(id);
}

const reviews = createReviews({
  sheet, body: sheetBody, show: (title, content) => showSheet(title, content, 'reviews'),
  setTitle: title => { sheetTitle.textContent = title; }, repository: () => reviewRepository, owner: () => userId, connectionMessage,
});

function openReviews(id, back) {
  invitationInbox.close();
  recruitmentEditor.reset();
  const hash = notificationLink({ review: id });
  if (hash) history.replaceState(null, '', hash);
  reviews.open(id, back);
}

function clearReviewRoute() {
  if (notificationRoute(location.hash)?.kind === 'review') history.replaceState(null, '', '#/' + screen);
}

const settlement = createSettlement({
  sheet, body: sheetBody, show: (title, content) => showSheet(title, content, 'settlement'),
  owner: () => userId, repository: () => settlementRepository, connectionMessage,
});

function openSettlement(kind, id, back) {
  invitationInbox.close();
  recruitmentEditor.reset();
  settlement.open(kind, id, back);
}

const referenceEditor = createReferenceLocationEditor({
  sheet, body: sheetBody, showSheet, repository: () => matching, owner: () => userId,
});

const favoritesTitle = 'Người yêu thích';
async function loadFavorites() {
  const owner = userId;
  showSheet(favoritesTitle, '<p role="status" data-favorites-loading>Đang tải danh sách yêu thích…</p>');
  const loading = sheetBody.querySelector('[data-favorites-loading]');
  const current = () => sheet.open && owner === userId && sheetBody.contains(loading);
  try {
    const { items } = await matching.favorites(owner);
    if (current()) showSheet(favoritesTitle, accountFavorites(items));
  } catch {
    if (current()) showSheet(favoritesTitle, '<p role="alert">Chưa thể tải danh sách yêu thích.</p>'
      + '<button class="button outline" type="button" data-action="profile-section" data-value="favorites">Thử lại</button>');
  }
}

async function removeFavorite(button) {
  const owner = userId;
  const view = button.closest('[data-account-favorites]');
  if (!view || button.disabled) return;
  const current = () => sheet.open && owner === userId && sheetBody.contains(view);
  const message = view.querySelector('[role="status"]');
  message.textContent = '';
  button.disabled = true;
  try {
    await matching.setFavorite(owner, null, button.dataset.value, false);
    if (!current()) return;
    button.closest('li').remove();
    const first = view.querySelector('button');
    if (first) first.focus();
    else showSheet(favoritesTitle, accountFavorites([]));
  } catch {
    if (current()) message.textContent = 'Chưa thể bỏ yêu thích. Vui lòng thử lại.';
  } finally {
    button.disabled = false;
  }
}

renderNavigation(navigation);
closeButton.innerHTML = icon('close');
headerActions.innerHTML = `<button class="icon-button notification-button" type="button"
  data-action="notifications" aria-label="Thông báo">${icon('bell')}<span class="notification-dot" aria-hidden="true"></span>
    <span class="sr-only" aria-live="polite" data-chat-unread></span></button>`;
headerActions.insertAdjacentHTML('afterbegin', renderHeaderLocation());
watchViewport();

function updateMessageCenter() {
  const panel = main.querySelector('.jade-message-center');
  if (userId && panel) panel.outerHTML = renderMessageCenter(unreadThreads, invitationInbox.chatState());
}

function paintHeaderLocation() {
  headerActions.querySelector('.jade-header-location span').textContent = profile?.city || 'Vị trí';
}

function refreshProfilePhoto() {
  const identity = main.querySelector('[data-profile-identity]');
  if (!profile || !identity) return;
  const focused = identity.contains(document.activeElement) ? document.activeElement.dataset.action : '';
  const photo = accountPhoto.state();
  identity.outerHTML = renderProfileIdentity(profile, photo, signingOut);
  const message = main.querySelector('[data-profile-photo-message]');
  message.classList.toggle('form-error', photo.error);
  message.textContent = photo.message;
  if (focused) {
    const replacement = main.querySelector('[data-profile-identity]');
    (replacement.querySelector(`[data-action="${focused}"]`)
      ?? replacement.querySelector('[data-action="profile-photo-pick"]')).focus({ preventScroll: true });
  }
}

function renderAccount() {
  navigation.hidden = !userId;
  headerActions.hidden = !userId;
  main.dataset.screen = userId ? screen : 'login';
  if (!userId) {
    document.title = 'Làm Thêm';
    main.innerHTML = renderLogin({ status: loginState, message: loginMessage, sandbox });
    return;
  }

  paintHeaderLocation();
  const data = {
    ...emptyData, ...schedule,
    today: todayInVietnam(),
    profile: { city: profile?.city || 'Nha Trang' },
  };
  document.title = `${screenLabel(screen)} · Làm Thêm`;
  if (screen === 'home') main.innerHTML = renderHome({ ...data, ...homeActivity() },
    { availabilityUntil, availabilityStatus }, requestsList);
  if (screen === 'jobs') {
    const content = jobsTab === 'posted' ? renderRecruitmentList(requestsList) : invitationInbox.render(jobsTab);
    main.innerHTML = renderJobs(data, jobsTab, content, invitationInbox.pending());
  }
  if (screen === 'messages') main.innerHTML = renderMessageCenter(unreadThreads, invitationInbox.chatState());
  if (screen === 'calendar') main.innerHTML = schedule
    ? renderCalendar({ ...data, accepted: calendarBookings.items }, calendar, [], calendarBookings)
    : schedule === false ? '<p role="alert">Không thể tải lịch.</p><button class="button outline" data-action="retry-schedule">Thử lại</button>'
    : '<p role="status">Đang tải lịch…</p>';
  if (screen === 'profile') {
    main.innerHTML = renderAccountProfile(profile, {
      error: profileError, loading: Boolean(profileLoad), sandbox, signingOut, signOutError, photo: accountPhoto.state(),
    });
    if (webPush) main.insertAdjacentHTML('beforeend', pushSettings(webPush.state(), incomingOffers.settings()));
    if (profile && !signingOut) void accountPhoto.load();
  }
  highlightNavigation(navigation, screen);
}

function setRoute(next, moveFocus = false) {
  const enteringCalendar = next === 'calendar' && screen !== next;
  const enteringHome = next === 'home' && screen !== next;
  const enteringProfile = next === 'profile' && screen !== next;
  screen = next;
  if (userId && enteringCalendar) {
    void loadSchedule();
    refreshCalendarBookings();
  }
  if (userId && enteringHome) void loadAvailability();
  if (location.hash !== `#/${screen}`) history.replaceState(null, '', `#/${screen}`);
  renderAccount();
  if (userId && enteringHome) {
    refreshHomeActivity();
    loadHomeRequests();
    if (!schedule) void loadSchedule(true);
  }
  if (userId && screen === 'messages') { void invitationInbox.load('accepted'); privateChat.resume(); }
  if (moveFocus) focusScreen(main);
  if (userId && enteringProfile) refreshPushContext();
  if (userId && screen === 'profile' && (enteringProfile || (!profile && !profileError))) void loadProfile(enteringProfile);
  if (userId && screen === 'jobs') {
    if (jobsTab === 'posted' && !requestsList.ready) void loadRequests();
    else if (jobsTab !== 'posted') void invitationInbox.load(jobsTab);
  }
  openPendingNotification();
}

function openPendingNotification() {
  if (!userId || !pendingNotification || screen !== 'jobs') return;
  const route = pendingNotification;
  pendingNotification = null;
  if (route.kind === 'push') { void openPushReference(route.id); return; }
  if (route.kind === 'chat') openChat(route.id);
  else if (route.kind === 'review') openReviews(route.id);
  else if (route.kind === 'invitation') void invitationInbox.open(route.id, { fromPush: route.fromPush });
  else void recruitmentEditor.open(userId, { id: route.id });
}

async function openPushReference(ref) {
  const session = epoch;
  try {
    const target = await webPush?.resolve(ref);
    if (session !== epoch || screen !== 'jobs') return;
    const route = target && notificationRoute('#/jobs/' + target.kind + '/' + target.id);
    if (!route || route.kind === 'push') throw new Error('PUSH_UNAVAILABLE');
    pendingNotification = { ...route, fromPush: true };
    jobsTab = route.kind === 'recruitment' ? 'posted' : 'invitations';
    setRoute('jobs');
  } catch {
    if (session === epoch) announce('Thông báo này không còn khả dụng với tài khoản hiện tại.');
  }
}

function showSheet(title, body, surface) {
  if (surface !== 'chat') privateChat.leave();
  if (surface !== 'settlement') settlement.leave();
  if (surface !== 'reviews') {
    reviews.leave();
    clearReviewRoute();
  }
  sheet.classList.toggle('chat-sheet', surface === 'chat');
  sheet.classList.toggle('recruitment-assistant-sheet', surface === 'recruitment-assistant');
  sheetTitle.textContent = title;
  sheetBody.innerHTML = body;
  const usesScreenNavigation = Boolean(sheetBody.firstElementChild?.matches('.jade-mission, .jade-schedule-editor'));
  sheet.classList.toggle('jade-screen-dialog', usesScreenNavigation);
  closeButton.innerHTML = icon(usesScreenNavigation ? 'chevronLeft' : 'close');
  if (usesScreenNavigation && navigation.parentElement !== sheet) sheet.append(navigation);
  if (!usesScreenNavigation && navigation.parentElement === sheet) sheet.before(navigation);
  sheetBody.scrollTop = 0;
  if (!sheet.open) sheet.showModal();
  (usesScreenNavigation ? sheetTitle : closeButton).focus({ preventScroll: true });
}

function announce(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 4300);
}

function connectionMessage(error, fallback) {
  if (!navigator.onLine || error?.name === 'AuthRetryableFetchError' || error?.status === 0
    || /failed to fetch|networkerror|load failed/i.test(error?.message ?? '')) {
    return 'Kết nối bị gián đoạn. Hãy thử lại khi có mạng.';
  }
  return fallback;
}

function oauthMessage(error) {
  if (['access_denied', 'user_cancelled', 'request_canceled'].includes(error)) {
    return 'Bạn đã hủy đăng nhập Google. Bạn có thể thử lại.';
  }
  return 'Phiên đăng nhập Google chưa hoàn tất. Vui lòng thử lại.';
}

async function applySession(session, returnedDraft = null) {
  const id = session?.user?.id ?? null;
  const transition = ++sessionTransition;
  if (id !== userId || id === null) {
    participantPhotos.setAccount(null);
    incomingOffers.account(null);
    await webPush?.account(id).catch(() => {});
  }
  if (sessionTransition !== transition) return;
  if (id === userId) {
    participantPhotos.setAccount(id);
    if (!signingOut) incomingOffers.account(id);
    renderAccount();
    return;
  }
  scheduleRequest++;
  schedule = null;
  calendarBookingRequest++;
  calendarBookings = emptyBookings();
  clearTimeout(availabilityTimer);
  availabilityUntil = null;
  availabilityStatus = 'loading';
  workerEditor.reset();
  workerRegistration.reset();
  recruitmentEditor.reset();
  recruitmentEditor.clearNeeds();
  invitationInbox.reset();
  settlement.leave();
  reviews.leave();
  clearReviewRoute();
  sheetBody.replaceChildren();
  upcoming = {};
  requestsList = newRequestsList();
  if (sheet.open) sheet.close();

  if (id) {
    const draft = returnedDraft ?? suspendedDraft;
    request = draft?.owner === id && typeof draft.text === 'string' ? draft.text.slice(0, 450) : '';
    suspendedDraft = null;
    if (location.hash !== `#/${screen}`) history.replaceState(null, '', `#/${screen}`);
  } else {
    if (!signingOut && userId && request.trim()) suspendedDraft = { owner: userId, text: request };
    request = '';
  }

  userId = id;
  incomingOffers.account(id);
  privateChat.setAccount(id);
  epoch += 1;
  accountPhoto.reset();
  signOutError = '';
  profile = null;
  profileError = '';
  profileLoad = null;
  toast.textContent = '';
  renderAccount();
  participantPhotos.setAccount(id);
  if (id && screen === 'calendar') {
    void loadSchedule();
    void loadCalendarBookings();
  }
  if (id && screen === 'home') {
    loadHomeRequests();
    void loadAvailability();
    refreshHomeActivity();
    void loadSchedule(true);
  }
  if (id && screen === 'messages') void invitationInbox.load('accepted');
  if (id && screen === 'profile') void loadProfile();
  if (id && screen === 'jobs') {
    if (jobsTab === 'posted') void loadRequests();
    else void invitationInbox.load(jobsTab);
  }
  openPendingNotification();
}

async function loadProfile(force = false) {
  if (!userId) return null;
  if (profileLoad) return profileLoad;
  if (profile && !force) return profile;
  const owner = userId;
  const requestEpoch = epoch;
  profileError = '';
  profileLoad = profiles.load(owner).then(loaded => {
    if (requestEpoch !== epoch) return null;
    profile = loaded;
    paintHeaderLocation();
    return loaded;
  }).catch(error => {
    if (requestEpoch === epoch) {
      profileError = connectionMessage(error, 'Không thể tải hồ sơ lúc này. Vui lòng thử lại.');
    }
    return null;
  }).finally(() => {
    if (requestEpoch === epoch) {
      profileLoad = null;
      if (screen === 'profile') renderAccount();
    }
  });
  if (screen === 'profile' && !profile) renderAccount();
  return profileLoad;
}

function closeGoogleReturnWindow() {
  loginState = 'oauth-returned';
  renderAccount();
  window.close();
}

async function restoreAccount({ attempted = readOAuthReturn(location.href), relayed = false, popupSession } = {}) {
  loginState = 'checking';
  loginMessage = '';
  renderAccount();
  const returnWindow = attempted.hasReturn && !relayed && takeGoogleReturnWindow();
  if (attempted.hasReturn) {
    history.replaceState(null, '', attempted.cleanUrl);
    if (!relayed && await returnGoogleToOpener(attempted)) {
      closeGoogleReturnWindow();
      return;
    }
  }
  const returned = attempted.hasReturn || popupSession ? returnStore.take() : null;
  if (attempted.hasReturn || returned) {
    pendingNotification = notificationRoute(returned?.screen) ?? pendingNotification;
    if (pendingNotification) {
      screen = 'jobs';
      jobsTab = pendingNotification.kind === 'recruitment' ? 'posted' : 'invitations';
    } else if (tabFromHash('#/' + returned?.screen)) screen = returned.screen;
  }

  try {
    const session = popupSession ?? (attempted.code && !attempted.error
      ? await auth.exchange(attempted.code, attempted.flowId)
      : await auth.restore());
    if (returnWindow && attempted.code && !attempted.error && session?.user?.id) {
      // If WebKit detached the opener, Supabase can still share the completed session
      // with the installed window when both windows use its storage partition.
      closeGoogleReturnWindow();
      return;
    }
    loginState = 'ready';
    if (attempted.hasReturn && (attempted.error || !attempted.code)) loginMessage = oauthMessage(attempted.error);
    if (!session && returned?.draft) suspendedDraft = returned.draft;
    await applySession(session, returned?.draft);
    if (session?.user?.id && attempted.code && !attempted.error) void loadProfile();
    if (session?.user?.id && loginMessage) announce(loginMessage);
  } catch (error) {
    loginState = attempted.hasReturn ? 'ready' : 'retry';
    loginMessage = connectionMessage(error, attempted.hasReturn
      ? oauthMessage(attempted.error)
      : 'Không thể kiểm tra phiên đăng nhập.');
    if (returned?.draft) suspendedDraft = returned.draft;
    renderAccount();
  }
}

async function beginSignIn(sameWindow = false) {
  if (!auth || loginState === 'connecting' || (loginState === 'oauth-window' && !sameWindow)) return;
  if (sameWindow) googleWindow?.close();
  const popup = sameWindow ? null : openGoogleWindow();
  googleWindow = popup;
  loginMessage = '';
  loginState = 'connecting';
  renderAccount();
  try {
    const authorization = await auth.beginGoogle();
    returnStore.save(pendingNotification?.hash ?? screen, suspendedDraft);
    if (popup && !popup.closed) {
      try {
        popup.location.replace(authorization);
        loginState = 'oauth-window';
        renderAccount();
        return;
      } catch { popup.close(); }
    }
    googleWindow = null;
    location.assign(authorization);
  } catch (error) {
    popup?.close();
    googleWindow = null;
    loginState = 'ready';
    loginMessage = connectionMessage(error, 'Không thể mở đăng nhập Google. Vui lòng thử lại.');
    renderAccount();
  }
}

function resumeGoogleSession(session) {
  if (!googleWindow || loginState !== 'oauth-window' || !session?.user?.id) return false;
  googleWindow = null;
  void restoreAccount({ popupSession: session });
  return true;
}

async function checkGoogleWindow() {
  const popup = googleWindow;
  if (!popup || loginState !== 'oauth-window' || userId) return;
  const session = await auth.restore().catch(() => null);
  if (googleWindow !== popup || resumeGoogleSession(session) || !popup.closed) return;
  googleWindow = null;
  loginState = 'ready';
  renderAccount();
}

function refreshPushSettings() {
  if (userId && screen === 'profile') {
    const section = main.querySelector('.push-settings');
    if (section) section.outerHTML = pushSettings(webPush?.state(), incomingOffers.settings());
  }
}

function refreshPushContext() {
  if (webPush && userId && screen === 'profile' && webPush.state().status !== 'working') void webPush.inspect();
}

async function signOut() {
  if (signingOut || !userId) return;
  const owner = userId;
  signingOut = true;
  incomingOffers.account(null);
  signOutError = '';
  renderAccount();
  const clearLocalView = async message => {
    suspendedDraft = null;
    pendingNotification = null;
    returnStore.clear();
    loginState = 'ready';
    loginMessage = message;
    await applySession(null);
  };
  try {
    await webPush?.disable(owner).catch(() => {});
    const offline = navigator.onLine === false;
    if (offline) await auth.signOutOffline();
    else await auth.signOut();
    if (!userId || userId === owner) await clearLocalView(offline ? 'Bạn đã đăng xuất trên thiết bị này.' : '');
  } catch (error) {
    signOutError = connectionMessage(error, 'Không thể đăng xuất. Vui lòng thử lại.');
    // Supabase can clear the local session even if the server rejects revocation.
    const session = await auth.restore().catch(() => undefined);
    if (session === null && (!userId || userId === owner)) {
      await clearLocalView('Bạn đã đăng xuất trên thiết bị này. Máy chủ chưa xác nhận đăng xuất.');
    } else if (userId === owner) announce(signOutError);
  } finally {
    signingOut = false;
    incomingOffers.account(userId);
    renderAccount();
  }
}

const settingsToFocus = { info: 'name', radius: 'radius', location: 'city' };

async function editProfile(section) {
  const loaded = await loadProfile();
  if (!loaded) {
    if (userId && profileError) {
      showSheet('Thông tin cá nhân', `<p class="account-message" role="alert">${escapeHtml(profileError)}</p>
        <button class="button outline" type="button" data-action="profile-section" data-value="${section}">Thử lại</button>`);
    }
    return;
  }
  const focus = settingsToFocus[section];
  showSheet('Thông tin cá nhân', profileEditForm(loaded, focus));
  if (focus !== 'name') sheetBody.querySelector('form').elements[focus]?.scrollIntoView({ block: 'nearest' });
}

function chooseJobsTab(next) {
  jobsTab = next;
  if (next === 'posted' && !requestsList.ready) void loadRequests();
  else if (next !== 'posted') void invitationInbox.load(next);
  renderAccount();
  document.querySelector(`#job-tab-${next}`).focus({ preventScroll: true });
}

function chooseCalendar(button, day = calendar.day) {
  calendar.day = day;
  void loadCalendarBookings();
  renderAccount();
  const controls = [...main.querySelectorAll(`[data-action="${button.dataset.action}"]`)];
  const next = button.dataset.action === 'calendar-day'
    ? controls.find(item => item.getAttribute('aria-pressed') === 'true')
    : controls.find(item => item.dataset.value === button.dataset.value && !item.disabled);
  (next ?? main.querySelector('.month-toggle'))?.focus({ preventScroll: true });
}

const actions = {
  skip: () => main.focus(),
  close: () => sheet.close(),
  'sign-in': () => void beginSignIn(),
  'sign-in-here': () => void beginSignIn(true),
  'retry-auth': () => void (auth ? restoreAccount() : startAccount()),
  'sign-out': () => void signOut(),
  'profile-photo-pick': () => { if (!signingOut) accountPhoto.pick(); },
  'profile-photo-remove': () => { if (!signingOut) void accountPhoto.remove(); },
  'retry-profile': () => void loadProfile(true),
  'push-enable': () => void webPush?.enable(),
  'push-disable': () => void webPush?.disable(userId).catch(() => announce('Không thể tắt thông báo. Vui lòng thử lại.')),
  'push-retry': () => void webPush?.inspect(),
  'push-remove': button => void webPush?.remove(button.dataset.value).catch(() => announce('Không thể tắt thông báo. Vui lòng thử lại.')),
  'match-reference': () => void referenceEditor.open(),
  'remove-match-favorite': button => void removeFavorite(button),
  'reload-profile': async () => {
    const form = sheetBody.querySelector('form');
    const loaded = await loadProfile(true);
    if (!sheet.open || sheetBody.querySelector('form') !== form) return;
    if (loaded) showSheet('Thông tin cá nhân', profileEditForm(loaded, form.dataset.focus));
    else form.querySelector('.form-error').textContent = profileError;
  },
  'profile-section'(button) {
    const section = button.dataset.value;
    if (section === 'income' || section === 'bank') {
      openSettlement(section);
      return;
    }
    if (section === 'rates') {
      void workerEditor.open(userId);
      return;
    }
    if (section === 'favorites') {
      void loadFavorites();
      return;
    }
    if (settingsToFocus[section]) {
      void editProfile(section);
      return;
    }
    showSheet(PROFILE_SECTIONS.find(item => item.id === section).title, accountSection(section));
  },
  location: () => void editProfile('location'),
  'home-invitations': () => { jobsTab = 'invitations'; setRoute('jobs', true); },
  'home-accepted': () => { jobsTab = 'accepted'; setRoute('jobs', true); },
  'worker-registration': () => void workerRegistration.open(),
  'focus-recruitment': () => void recruitmentEditor.open(userId, { description: request }),
  'messages-refresh': () => void invitationInbox.load('accepted'),
  'messages-more': () => void invitationInbox.load('accepted', true),
  'recruitment-posted': () => { jobsTab = 'posted'; setRoute('jobs', true); },
  notifications: () => void invitationInbox.showNotifications(),
  'offer-sound-toggle': () => void incomingOffers.setSound(!incomingOffers.settings().enabled),
  'offer-sound-preview': () => void incomingOffers.preview(),
  'invitation-open': button => void invitationInbox.open(button.dataset.value),
  'chat-open': button => openChat(button.dataset.value),
  'review-open': button => {
    const { value: invitation, operation: job } = button.dataset;
    openReviews(invitation, job
      ? () => void recruitmentEditor.open(userId, { id: job })
      : () => void invitationInbox.open(invitation));
  },
  'settlement-detail': button => {
    const invitation = button.dataset.value;
    openSettlement('detail', invitation, () => void invitationInbox.open(invitation));
  },
  'settlement-team': button => {
    const id = button.dataset.value;
    openSettlement('team', id, () => void recruitmentEditor.open(userId, { id }));
  },
  'chat-broadcast': button => openChat(button.dataset.value, true),
  'invitation-refresh': () => void invitationInbox.load(jobsTab),
  'invitation-more': () => void invitationInbox.load(jobsTab, true),
  'invitation-accept': button => void invitationInbox.respond(button.dataset.value, true),
  'invitation-refuse': button => void invitationInbox.respond(button.dataset.value, false),
  'invitation-reconfirm': button => void invitationInbox.reconfirm(button.dataset.value),
  'mission-depart': button => void invitationInbox.transition(button.dataset.value, 'depart'),
  'mission-share-position': button => void invitationInbox.shareDeparturePosition(button.dataset.value, true),
  'mission-skip-position': button => void invitationInbox.shareDeparturePosition(button.dataset.value, false),
  'mission-arrive': button => void invitationInbox.transition(button.dataset.value, 'arrive'),
  'mission-start': button => void invitationInbox.transition(button.dataset.value, 'start'),
  'mission-report': button => void invitationInbox.transition(button.dataset.value, 'report'),
  'mission-cancel': button => invitationInbox.confirmCancellation(button.dataset.value, true),
  'mission-cancel-back': button => invitationInbox.confirmCancellation(button.dataset.value, false),
  'mission-cancel-confirm': button => void invitationInbox.transition(button.dataset.value, 'cancel'),
  'mission-resolution': button => invitationInbox.openResolution(button.dataset.value, button.dataset.operation),
  'mission-resolution-back': () => invitationInbox.backFromResolution(),
  'upcoming-retry': () => void loadUpcoming(),
  job: button => void invitationInbox.open(button.dataset.value),
  availability() {
    if (availabilityStatus === 'error') void loadAvailability();
    if (availabilityStatus !== 'ready') return;
    if (availabilityUntil > Date.now()) void changeAvailability(null);
    else showSheet('Sẵn sàng làm việc', liveAvailabilityForm());
  },
  'recruitment-new': () => void recruitmentEditor.open(userId),
  'recruitment-open': button => void recruitmentEditor.open(userId, { id: button.dataset.value }),
  'recruitment-reuse': button => void recruitmentEditor.open(userId, { id: button.dataset.value, reuse: true }),
  'needs-open': () => void recruitmentEditor.openNeeds(userId),
  'recruitment-retry': () => void loadRequests(),
  'recruitment-more': () => void loadRequests(true),
  'jobs-tab': button => chooseJobsTab(button.dataset.value),
  history: () => showSheet('Lịch sử công việc', '<p class="account-message">Chưa có công việc hoàn thành.</p>'),
  'calendar-mode'(button) {
    calendar.mode = calendar.mode === 'week' ? 'month' : 'week';
    chooseCalendar(button);
  },
  'calendar-step'(button) {
    const direction = Number(button.dataset.value);
    const day = calendar.mode === 'week' ? shiftDays(calendar.day, direction * 7) : shiftMonths(calendar.day, direction);
    chooseCalendar(button, day);
  },
  'calendar-today': button => chooseCalendar(button, todayInVietnam()),
  'calendar-day': button => chooseCalendar(button, button.dataset.value),
  'retry-schedule': () => void loadSchedule(),
  'retry-bookings': refreshCalendarBookings,
  'add-slot': () => openSchedule(calendar.day),
  'edit-week': button => openSchedule(button.dataset.value),
  weekly: () => showWeek(showSheet,schedule.weekly),
};

async function saveProfile(form) {
  const button = form.querySelector('[type="submit"]');
  if (button.disabled || !profile) return;
  const invalid = form.querySelector('[aria-invalid="true"]');
  invalid?.removeAttribute('aria-invalid');
  const note = form.querySelector('.form-error');
  note.textContent = '';
  const input = normalizeProfileInput(Object.fromEntries(new FormData(form)));
  if (input.error) {
    note.textContent = input.error;
    form.elements[input.field].setAttribute('aria-invalid', 'true');
    form.elements[input.field].focus();
    return;
  }

  const requestEpoch = epoch;
  button.disabled = true;
  button.textContent = 'Đang lưu…';
  try {
    const saved = await profiles.update(profile, input.values);
    if (epoch !== requestEpoch) return;
    profile = saved;
    if (sheetBody.contains(form)) sheet.close();
    renderAccount();
    if (screen === 'profile') main.querySelector('[data-value="info"]')?.focus({ preventScroll: true });
    announce('Đã lưu thay đổi.');
  } catch (error) {
    if (epoch !== requestEpoch) return;
    const conflict = error?.code === '40001' || error?.message === 'LAMTHEM_PROFILE_VERSION_CONFLICT';
    note.textContent = conflict ? 'Hồ sơ đã thay đổi. Hãy tải lại hồ sơ trước khi lưu.'
      : connectionMessage(error, 'Không thể lưu thay đổi. Vui lòng kiểm tra thông tin và thử lại.');
    form.querySelector('.reload-profile').hidden = !conflict;
  } finally {
    if (sheetBody.contains(form)) {
      button.disabled = false;
      button.textContent = 'Lưu thay đổi';
    }
  }
}

async function startAccount() {
  try {
    const services = openLamThemAccount(window.supabase.createClient, config, location.href);
    auth = services.auth;
    scheduleClient = services.client;
    liveAvailability = createLiveAvailabilityRepository(services.client);
    profiles = createProfileRepository(services.client);
    profilePhotos = createProfilePhotoRepository(services.client);
    workerActivities = createWorkerActivitiesRepository(services.client);
    registrationRepository = createWorkerRegistrationRepository(services.client);
    recruitment = createRecruitmentRepository(services.client);
    savedNeeds = createSavedNeedsRepository(services.client);
    matching = createMatchingRepository(services.client);
    invitations = createInvitationRepository(services.client);
    chatRepository = createChatRepository(services.client);
    settlementRepository = createSettlementRepository(services.client);
    reviewRepository = createReviewRepository(services.client);
    webPush ??= createLamThemPush({ client: services.client, changed: refreshPushSettings });
    await restoreAccount();
    auth.subscribe((event, session) => {
      if (event === 'SIGNED_OUT' && userId) {
        loginMessage = signingOut ? '' : 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.';
        loginState = 'ready';
        void applySession(null);
      } else if (session?.user?.id && session.user.id !== userId
        && !['checking', 'oauth-returned'].includes(loginState) && !resumeGoogleSession(session)) {
        loginState = 'ready';
        void applySession(session);
      }
    });
  } catch (error) {
    loginState = 'retry';
    loginMessage = connectionMessage(error, 'Không thể khởi động đăng nhập. Vui lòng thử lại.');
    renderAccount();
  }
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button) actions[button.dataset.action]?.(button);
});
document.addEventListener('submit', event => {
  const form = event.target;
  if (form.dataset.form === 'profile') {
    event.preventDefault();
    void saveProfile(form);
  }
  if (form.dataset.form === 'live-availability') {
    event.preventDefault();
    void enableAvailability(form);
  }
});
main.addEventListener('error', event => {
  if (event.target.classList?.contains('account-avatar')) event.target.hidden = true;
}, true);
main.addEventListener('keydown', event => {
  if (event.target.dataset.action !== 'jobs-tab') return;
  const index = JOB_TABS.findIndex(tab => tab.id === jobsTab);
  const positions = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: JOB_TABS.length - 1 };
  if (!Object.hasOwn(positions, event.key)) return;
  event.preventDefault();
  chooseJobsTab(JOB_TABS[(positions[event.key] + JOB_TABS.length) % JOB_TABS.length].id);
});
sheet.addEventListener('click', event => {
  if (event.target === sheet) sheet.close();
});
sheet.addEventListener('close', () => {
  if (sheet.open) return;
  clearReviewRoute();
  if (navigation.parentElement === sheet) sheet.before(navigation);
});
navigation.addEventListener('click', event => {
  if (navigation.parentElement === sheet && event.target.closest('a[data-screen]')) sheet.close();
});
window.addEventListener('hashchange', () => {
  pendingNotification = notificationRoute(location.hash);
  if (pendingNotification) jobsTab = pendingNotification.kind === 'recruitment' ? 'posted' : 'invitations';
  setRoute(pendingNotification ? 'jobs' : tabFromHash(location.hash) ?? 'home', true);
});
window.addEventListener('message', event => {
  if (loginState !== 'oauth-window') return;
  const attempted = takeGoogleWindowReturn(event, googleWindow, location.href);
  if (!attempted) return;
  googleWindow = null;
  void restoreAccount({ attempted, relayed: true });
});
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  if (loginState === 'connecting' && !userId) {
    loginState = 'ready';
    renderAccount();
  }
  refreshVisibleAvailability();
  refreshPushContext();
});
document.addEventListener('visibilitychange', () => {
  incomingOffers.quiet();
  refreshVisibleAvailability();
  if (document.visibilityState !== 'visible') return;
  void checkGoogleWindow();
  refreshPushContext();
  invitationInbox.refreshVisibleNotifications();
  privateChat.resume();
  if (!sheet.open && screen === 'profile') void loadProfile(true);
  refreshHomeActivity();
  if (!sheet.open && screen === 'jobs' && jobsTab !== 'posted') {
    void invitationInbox.load(jobsTab);
  }
});
window.addEventListener('online', () => {
  refreshHomeActivity();
  invitationInbox.refreshVisibleNotifications();
  void webPush?.revokeRetired().catch(() => {});
});
navigator.serviceWorker?.addEventListener('controllerchange', refreshPushContext);
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.source?.scriptURL !== new URL('../push-sw.js', import.meta.url).href) return;
  if (event.data?.type === 'lamthem-push-offer') {
    const { owner, id, at } = event.data;
    const port = event.ports[0];
    if (!userId || signingOut || owner !== userId) {
      port?.postMessage(false);
      port?.close();
      return;
    }
    void incomingOffers.receivePush({ id, at }, owner).then(sounded => {
      port?.postMessage(sounded);
      port?.close();
    });
    return;
  }
  const route = notificationRoute(event.data?.hash);
  if (event.data?.type !== 'lamthem-push-open' || route?.kind !== 'push') return;
  pendingNotification = route;
  setRoute('jobs', true);
});
void startAccount();
