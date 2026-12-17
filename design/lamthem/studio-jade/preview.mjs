import { shiftDays, todayInVietnam, vietnamInstant } from './src/domain/calendar.js';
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
    rules: { '4': [{ start: '18:00', end: '22:00' }] },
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
const ready = () => ({ owner: account.id });
const thread = () => ({
  id: acceptedId, invitation: acceptedId, name: persona === 'worker' ? identities.requester.name : identities.worker.name,
  activity, next_slot: firstSlot, read_through: '0', reason: 'open', server_now: today(),
  closes_at: new Date(Date.parse(firstSlot.end) + 48 * 3600_000).toISOString(),
});
const view = message => ({ ...message, mine: message.by === persona });
const payload = (data, status = 200) => Response.json(data, { status });
const imageAssets = new Map();
const routes = {
  lamthem_get_profile: () => ({ user_id: account.id, display_name: account.name, city: 'Nha Trang', area: 'Lộc Thọ', radius_m: 5000 }),
  lamthem_get_live_availability: () => ({ until: state.until ?? null }),
  lamthem_set_live_availability: ({ p_until }) => { state.until = p_until; remember(); return { until: state.until }; },
  lamthem_get_schedule: () => ({ rules: state.rules }),
  lamthem_set_schedule: ({ p_day, p_slots }) => {
    if (p_slots === null) delete state.rules[p_day];
    else state.rules[p_day] = p_slots;
    remember();
    return { rules: state.rules };
  },
  lamthem_invitation_calendar: () => ({ bookings: persona === 'worker' ? [{ ...firstSlot, invitation: acceptedId, activity }] : [] }),
  lamthem_mission_upcoming: () => ({ upcoming: persona === 'worker' ? { ...accepted(), next_slot: firstSlot } : null }),
  lamthem_mission_invitation_detail: ({ p_invitation }) => ({ invitation: p_invitation === invitationId ? invited() : accepted(), server_now: today() }),
  lamthem_mission_inbox: ({ p_accepted }) => ({
    invitations: persona === 'requester' ? [] : p_accepted
      ? [accepted(), ...(state.invited === 'accepted' ? [invited()] : [])] : state.invited === 'accepted' ? [] : [invited()],
    pending: Number(state.invited === 'open'),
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
  lamthem_chat_unread: () => ({ threads: persona === 'requester' && state.messages.length === 3 ? [{ conversation: acceptedId, activity, at: today() }] : [] }),
  lamthem_chat_history: ({ p_after }) => ({ thread: thread(),
    messages: state.messages.filter(message => !p_after || Number(message.id) > Number(p_after)).map(view), more: false }),
  lamthem_chat_mark_read: () => ({}),
  lamthem_chat_send_text: ({ p_key, p_body }) => {
    const message = state.messages.find(item => item.key === p_key)
      ?? { id: String(state.messages.length + 1), by: persona, key: p_key, text: p_body, at: today() };
    if (!state.messages.includes(message)) { state.messages.push(message); remember(); }
    return { message: view(message) };
  },
  lamthem_push_devices: () => ({ key: null, devices: [] }),
  lamthem_recruitment_catalogue: () => ({ catalogue: [
    { category: 'Ăn uống', category_code: 'food', code: 'cafe_service', label: activity },
    { category: 'Sự kiện', category_code: 'event', code: 'event_support', label: 'Hỗ trợ sự kiện' },
  ], locations: [] }),
  lamthem_list_recruitment: () => ({ jobs: [], items: [] }),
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
    if (args.p_owner && args.p_owner !== account.id) return payload({}, 403);
    const name = resource.slice('rest/v1/rpc/'.length);
    return payload({ ...ready(), ...(Object.hasOwn(routes, name) ? routes[name](args) : {}) });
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
