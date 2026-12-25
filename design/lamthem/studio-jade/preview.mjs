import { shiftDays, timeInVietnam, todayInVietnam, vietnamInstant, weekdayIndex } from './src/domain/calendar.js';
import { compressChatPhoto } from './src/services/chat-photo.js';

// This module is copied only to the separate Studio Jade preview site.
const storageKey = 'lamthem.jade.preview.auth.v1';
const stateKey = 'lamthem.jade.preview.fixture.v1';
const identities = {
  worker: { id: '00000000-0000-4000-8000-000000000101', name: 'An Nguyễn' },
  requester: { id: '00000000-0000-4000-8000-000000000102', name: 'Minh Trần' },
};
const acceptedId = '00000000-0000-4000-8000-000000000201';
const invitationId = '00000000-0000-4000-8000-000000000202';
const previewApi = new URL('./__studio-jade/', import.meta.url);
const actualFetch = window.fetch.bind(window);
const search = new URLSearchParams(location.search);
const persona = Object.hasOwn(identities, search.get('persona')) ? search.get('persona') : 'worker';
const showcase = search.has('preview-missions') || /\/studio-jade-glass(?:-v2|-complet)?\//.test(location.pathname);
const account = identities[persona];
const inTwoDays = shiftDays(todayInVietnam(), 2);
const inThreeDays = shiftDays(inTwoDays, 1);
const slot = (day, start, end) => ({
  start: new Date(vietnamInstant(day, start)).toISOString(),
  end: new Date(vietnamInstant(day, end)).toISOString(),
});
const firstSlot = slot(inTwoDays, '18:00', '22:00');
const secondSlot = slot(inThreeDays, '17:00', '21:00');
const expiry = () => new Date(Date.now() + 3600_000).toISOString();
const today = () => new Date().toISOString();

function initialState() {
  return {
    rules: { '4': [{ start: '18:00', end: '22:00' }],
      ...(showcase ? { [weekdayIndex(todayInVietnam()) + 1]: [{ start: '07:00', end: '12:00' }] } : {}) },
    invited: 'open',
    messages: [
      { id: '1', by: 'requester', text: 'Chào An! Mình gửi ảnh minh họa quầy cà phê để bạn dễ hình dung.', at: today() },
      { id: '2', by: 'requester', photo: true, at: today() },
      { id: '3', by: 'worker', text: 'Cảm ơn bạn, mình đã xem!', at: today() },
    ],
  };
}

let state = JSON.parse(sessionStorage.getItem(stateKey) || 'null') ?? initialState();
const remember = () => sessionStorage.setItem(stateKey, JSON.stringify(state));
const accountUser = { id: account.id, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: { name: account.name }, email: persona + '@example.invalid' };
const expiration = Math.floor(Date.now() / 1000) + 3600;
const encode = value => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const token = [encode({ alg: 'HS256', typ: 'JWT' }), encode({ sub: account.id, exp: expiration }), 'studio-jade-fixture'].join('.');
localStorage.setItem(storageKey, JSON.stringify({ access_token: token, token_type: 'bearer', refresh_token: 'fixture-only', expires_at: expiration, user: accountUser }));

const activity = 'Phục vụ quán cà phê';
const accepted = () => ({ id: acceptedId, activity, area: 'Nha Trang', requester: identities.requester.name, state: 'accepted', days: 1, slots: [firstSlot], category_code: 'food',
  pay_type: 'hourly', pay_vnd: 35000, individual_vnd: 140000, distance_m: 900,
  requirements: 'Phục vụ đồ uống và hỗ trợ khách tại quầy.',
  notes: 'Giữ khu vực làm việc gọn gàng. Chuẩn bị vật dụng theo hướng dẫn.',
  mission: { state: 'confirmed', actions: [] },
});
const invited = () => ({ id: invitationId, activity: 'Hỗ trợ sự kiện', area: 'Nha Trang', requester: identities.requester.name, state: state.invited, days: 1, slots: [secondSlot], category_code: 'event',
  expires_at: expiry(), pay_type: 'hourly', pay_vnd: 50000, individual_vnd: 200000, distance_m: 1600,
  requirements: 'Hỗ trợ sắp xếp trước khi chương trình bắt đầu.',
  ...(state.invited === 'accepted' ? { mission: { state: 'confirmed', actions: [] } } : {}),
});
const extraMission = () => ({
  ...accepted(), id: '00000000-0000-4000-8000-000000000211', activity: 'Hỗ trợ đóng gói đơn hàng', area: 'Vĩnh Hải',
  slots: [slot(inThreeDays, '08:00', '12:00')], category_code: 'handling', pay_vnd: 40000, individual_vnd: 160000,
  requirements: 'Sắp xếp và đóng gói hàng theo đơn.', notes: 'Có hướng dẫn khi đến nơi.',
});
const acceptedMissions = () => persona === 'requester' || search.has('preview-empty') ? [] : [
  accepted(), ...(showcase ? [extraMission()] : []), ...(state.invited === 'accepted' ? [invited()] : []),
];
const bookings = (from, to) => acceptedMissions().flatMap(mission => mission.slots.map(range => ({
  id: mission.id, title: mission.activity, day: todayInVietnam(new Date(range.start)),
  start: timeInVietnam(new Date(range.start)), end: timeInVietnam(new Date(range.end)),
}))).filter(item => item.day >= from && item.day <= to);
const ready = () => ({ owner: account.id });
const chatReads = state.chatReads ??= {};
const readThrough = () => chatReads[persona] ?? '0';
const thread = () => ({
  id: acceptedId, invitation: acceptedId, name: persona === 'worker' ? identities.requester.name : identities.worker.name,
  activity, next_slot: firstSlot, read_through: readThrough(), reason: 'open', server_now: today(),
  closes_at: new Date(Date.parse(firstSlot.end) + 48 * 3600_000).toISOString(),
});
const view = message => ({ ...message, mine: message.by === persona });
const payload = (data, status = 200) => Response.json(data, { status });
const imageAssets = new Map();
const recruitmentKey = 'lamthem.jade.preview.recruitment.' + account.id;
const saved = JSON.parse(localStorage.getItem(recruitmentKey) || 'null') ?? { needs: [], jobs: [] };
const saveFixture = () => localStorage.setItem(recruitmentKey, JSON.stringify(saved));
const historyId = '00000000-0000-4000-8000-000000000205';
const recruitmentTrace = [];
Object.defineProperty(window, 'lamthemRecruitmentFixture', { value: () => recruitmentTrace.slice() });
const catalogue = [
  { category: 'Ăn uống', category_code: 'food', code: 'cafe_service', label: activity, synonyms: ['phục vụ', 'bưng bê'] },
  { category: 'Sự kiện', category_code: 'event', code: 'event_support', label: 'Hỗ trợ sự kiện' },
  { category: 'Dịch vụ tại nhà', category_code: 'home', code: 'home_cleaning', label: 'Dọn dẹp nhà cửa' },
  { category: 'Ăn uống', category_code: 'food', code: 'restaurant_service', label: 'Phục vụ nhà hàng' },
  { category: 'Ăn uống', category_code: 'food', code: 'barista', label: 'Pha chế' },
  { category: 'Ăn uống', category_code: 'food', code: 'kitchen_help', label: 'Phụ bếp' },
  { category: 'Bốc xếp', category_code: 'handling', code: 'loading', label: 'Bốc xếp hàng hóa' },
  { category: 'Bán hàng', category_code: 'shop', code: 'sales', label: 'Bán hàng' },
  { category: 'Khách sạn', category_code: 'hotel', code: 'reception', label: 'Lễ tân' },
];
const suggestionsFixture = {
  defaults: ['restaurant_service', 'barista', 'kitchen_help', 'home_cleaning', 'loading', 'sales'],
  popular: ['kitchen_help', 'restaurant_service'],
  habits: ['cafe_service'],
  hours: { restaurant_service: [{ start: '11:00', end: '15:00' }, { start: '18:00', end: '22:00' }] },
  usual_hours: { cafe_service: [{ start: '18:00', end: '22:00' }, { start: '08:00', end: '12:00' }] },
  rates: [{ type: 'hourly', amount: '35000' }, { type: 'fixed', amount: '160000' }],
  criteria: [{ requirements: 'Có kinh nghiệm phục vụ', notes: 'Vào bằng cửa chính' }],
};
const locations = [{ alias: 'Quán mẫu', address: '12 Đường Mẫu, Nha Trang', area: 'Lộc Thọ' }];
const historyJob = { id: historyId, revision: 1, state: 'confirmed', activity, activity_code: 'cafe_service', description: 'Phục vụ quán',
  headcount: '2', timing: 'planned', slots: [{ day: shiftDays(todayInVietnam(), -8), start: '18:00', end: '22:00' }],
  ...locations[0], address_alias: locations[0].alias, pay_type: 'hourly', pay_vnd_per_person: '35000',
  requirements: 'Có kinh nghiệm phục vụ', notes: 'Vào bằng cửa chính', selection_mode: 'manual', updated_at: today() };
const fixtureJobs = () => [...saved.jobs, ...(persona === 'requester' ? [historyJob] : [])];

function saveFixtureNeed({ p_id, p_revision, p_name, p_template }) {
  const same = saved.needs.find(need => need.id === p_id);
  if (same && same.name === p_name && JSON.stringify(same.template) === JSON.stringify(p_template)) return { item: same };
  if ((same?.revision ?? 0) !== p_revision) return { fixtureError: '40001' };
  if (saved.needs.some(need => need.id !== p_id && need.name.toLowerCase() === p_name.toLowerCase())) return { fixtureError: '23505' };
  const item = { id: p_id, name: p_name, template: p_template, revision: p_revision + 1,
    activity: catalogue.find(activity => activity.code === p_template.activity_code)?.label, updated_at: today() };
  saved.needs = [item, ...saved.needs.filter(need => need.id !== p_id)];
  saveFixture();
  return { item };
}

function saveFixtureRecruitment({ p_job_id, p_input, p_key, p_revision, p_confirm }) {
  const same = saved.jobs.find(job => job.id === p_job_id);
  if (same?.key === p_key) return same;
  if ((same?.revision ?? 0) !== p_revision || same?.state === 'confirmed') return { fixtureError: '40001' };
  const result = { ...p_input, id: p_job_id, key: p_key, revision: p_revision + 1, state: p_confirm ? 'confirmed' : 'draft',
    activity: catalogue.find(item => item.code === p_input.activity_code)?.label, updated_at: today() };
  saved.jobs = [result, ...saved.jobs.filter(job => job.id !== p_job_id)];
  saveFixture();
  return result;
}

const workerProfiles = state.workerProfiles ??= {};
const worker = workerProfiles[account.id] ??= { radius: 5000, label: null, revision: 1, activities: [], rules: structuredClone(state.rules) };
const workerCatalogue = catalogue.map((item, index) => ({
  ...item, id: '00000000-0000-4000-8000-' + String(700 + index).padStart(12, '0'),
  available: true, name_vi: item.label, category_name_vi: item.category,
}));
const workerSelection = () => ({ user_id: account.id, catalogue: workerCatalogue, activities: worker.activities,
  revision: worker.revision.toString(16).padStart(64, '0') });
const workerProfile = () => ({ user_id: account.id, display_name: account.name, city: 'Nha Trang', area: 'Lộc Thọ',
  version: worker.revision, radius_m: worker.radius });

const routes = {
  lamthem_get_profile: workerProfile,
  lamthem_update_profile: ({ p_radius_m }) => { worker.radius = p_radius_m; worker.revision++; remember(); return workerProfile(); },
  lamthem_get_worker_activities: workerSelection,
  lamthem_save_worker_activities: ({ p_activities }) => {
    worker.activities = p_activities; worker.revision++; remember(); return workerSelection();
  },
  lamthem_match_reference: () => ({ label: worker.label }),
  lamthem_set_match_reference: ({ p_label }) => { worker.label = p_label; remember(); return { label: worker.label }; },
  lamthem_get_worker_registration: () => ({ ...workerSelection(), radius_m: worker.radius,
    label: worker.label, rules: worker.rules, suggestions: suggestionsFixture }),
  lamthem_save_worker_registration: ({ p_changes }) => {
    if (p_changes.activities) worker.activities = p_changes.activities.values;
    if (p_changes.radius) worker.radius = p_changes.radius.value;
    if (p_changes.reference) worker.label = p_changes.reference.label;
    for (const [day, { slots }] of Object.entries(p_changes.week ?? {})) {
      if (slots.length) worker.rules[day] = slots;
      else delete worker.rules[day];
    }
    worker.revision++;
    remember();
    return {};
  },
  lamthem_get_live_availability: () => ({ until: state.until ?? null }),
  lamthem_set_live_availability: ({ p_until }) => { state.until = p_until; remember(); return { until: state.until }; },
  lamthem_get_schedule: () => ({ rules: worker.rules }),
  lamthem_set_schedule: ({ p_day, p_slots }) => {
    if (p_slots === null) delete worker.rules[p_day];
    else worker.rules[p_day] = p_slots;
    remember();
    return { rules: worker.rules };
  },
  lamthem_invitation_calendar: ({ p_first, p_last }) => ({ bookings: bookings(p_first, p_last) }),
  lamthem_mission_upcoming: () => ({ upcoming: acceptedMissions().length ? { ...accepted(), next_slot: firstSlot } : null }),
  lamthem_mission_invitation_detail: ({ p_invitation }) => ({
    invitation: acceptedMissions().find(item => item.id === p_invitation) ?? (p_invitation === invitationId ? invited() : accepted()),
    server_now: today(),
  }),
  lamthem_mission_inbox: ({ p_accepted }) => ({
    invitations: p_accepted ? acceptedMissions() : persona === 'worker' && state.invited === 'open' ? [invited()] : [],
    pending: Number(persona === 'worker' && state.invited === 'open'),
  }),
  lamthem_respond_invitation: ({ p_accept }) => {
    if (state.invited !== 'open') return { status: state.invited };
    state.invited = p_accept ? 'accepted' : 'refused';
    remember();
    return { status: state.invited };
  },
  lamthem_notification_center: () => ({ notifications: persona === 'worker' ? [
    { id: 'fixture-1', kind: 'received', invitation: invitationId, activity: 'Hỗ trợ sự kiện', at: today() },
  ] : [] }),
  lamthem_chat_unread: () => {
    const unread = state.messages.filter(message => message.by !== persona && Number(message.id) > Number(readThrough()));
    const latest = unread.at(-1);
    return { unread_count: unread.length, threads: latest ? [{ conversation: acceptedId, activity, at: latest.at }] : [] };
  },
  lamthem_chat_history: ({ p_after }) => ({ thread: thread(),
    messages: state.messages.filter(message => !p_after || Number(message.id) > Number(p_after)).map(view), more: false }),
  lamthem_chat_mark_read: ({ p_last }) => {
    if (Number(p_last) > Number(readThrough())) { chatReads[persona] = String(p_last); remember(); }
    return {};
  },
  lamthem_chat_send_text: ({ p_key, p_body }) => {
    const message = state.messages.find(item => item.key === p_key)
      ?? { id: String(state.messages.length + 1), by: persona, key: p_key, text: p_body, at: today() };
    if (!state.messages.includes(message)) { state.messages.push(message); remember(); }
    return { message: view(message) };
  },
  lamthem_push_devices: () => ({ key: null, devices: [] }),
  lamthem_recruitment_catalogue: () => ({ catalogue, locations, default_radius_m: 5000 }),
  lamthem_recruitment_suggestions: () => search.get('suggestions') === 'empty' ? { defaults: suggestionsFixture.defaults, locations: [] }
    : { ...suggestionsFixture, locations },
  lamthem_list_recruitment: ({ p_before, p_before_id }) => ({
    items: fixtureJobs()
      .filter(job => !p_before || !p_before_id || job.updated_at < p_before
        || (job.updated_at === p_before && job.id < p_before_id))
      .sort((left, right) => right.updated_at.localeCompare(left.updated_at) || right.id.localeCompare(left.id))
      .slice(0, 20),
  }),
  lamthem_get_recruitment: ({ p_job_id }) => fixtureJobs().find(job => job.id === p_job_id) ?? { fixtureError: 'P0002' },
  lamthem_save_recruitment: saveFixtureRecruitment,
  lamthem_list_saved_needs: ({ p_before_id }) => ({ items: p_before_id ? [] : saved.needs.slice(0, 20) }),
  lamthem_save_need: saveFixtureNeed,
  lamthem_remove_need: ({ p_id, p_revision }) => {
    const item = saved.needs.find(need => need.id === p_id);
    if (item && item.revision !== p_revision) return { fixtureError: '40001' };
    saved.needs = saved.needs.filter(need => need.id !== p_id);
    saveFixture();
    return {};
  },
  lamthem_set_match_job_location: ({ p_job_id }) => {
    const job = saved.jobs.find(item => item.id === p_job_id);
    if (job) job.located = true;
    saveFixture();
    return { located: Boolean(job) };
  },
  lamthem_mission_recruitment_progress: () => ({ state: 'ready', invitations: [] }),
};

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const address = new URL(request.url);
  if (address.origin !== previewApi.origin || !address.pathname.startsWith(previewApi.pathname)) return actualFetch(input, init);
  const resource = address.pathname.slice(previewApi.pathname.length);
  if (resource === 'auth/v1/user') return payload(accountUser);
  if (resource === 'auth/v1/logout') return new Response(null, { status: 204 });
  if (resource.startsWith('rest/v1/rpc/')) {
    const args = await request.json();
    if (args.p_owner && args.p_owner !== account.id || args.p_expected_user_id && args.p_expected_user_id !== account.id) {
      return payload({}, 403);
    }
    const name = resource.slice('rest/v1/rpc/'.length);
    if (/saved_need|save_need|remove_need|recruitment|match_job_location/.test(name)) recruitmentTrace.push(name);
    const data = Object.hasOwn(routes, name) ? routes[name](args) : {};
    if (data.fixtureError) return payload({ code: data.fixtureError, message: 'Recette locale' }, 409);
    return payload({ ...ready(), ...data });
  }
  if (resource === 'functions/v1/lamthem-match-workers') {
    const body = await request.json();
    if (body.owner !== account.id) return payload({}, 403);
    recruitmentTrace.push('match');
    const job = saved.jobs.find(item => item.id === body.job);
    if (!job?.located) return payload({ ...ready(), result: { status: 'job_location_required' } });
    return payload({ ...ready(), result: { status: 'ok', candidates: [],
      remaining: Number(job.headcount), eligible_count: 0, pages: 1, page: 1, planned_count: 0,
      needs_expansion: body.mode === 'favorites', unverified: { locations: 0, requirements: 0 } } });
  }
  if (resource === 'functions/v1/lamthem-chat-photo') {
    if (request.headers.get('content-type') === 'image/jpeg') {
      const message = { id: String(state.messages.length + 1), by: persona, key: request.headers.get('x-chat-key'), photo: true, at: today() };
      imageAssets.set(message.id, await request.blob());
      state.messages.push(message);
      return payload({ ...ready(), message: view(message) });
    }
    const { message } = await request.json();
    if (imageAssets.has(message)) return new Response(imageAssets.get(message), { headers: { 'content-type': 'application/octet-stream' } });
    if (message === '2') {
      const image = await actualFetch(new URL('./assets/studio-jade/cafe-cover.webp', import.meta.url));
      const jpeg = await compressChatPhoto(await image.blob());
      return new Response(jpeg, { headers: { 'content-type': 'application/octet-stream' } });
    }
  }
  return payload({ message: 'Tính năng chỉ được mô phỏng trong bản thử nghiệm.' }, 404);
};

await import('./src/account-app.js');
