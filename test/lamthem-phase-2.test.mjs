import assert from 'node:assert/strict';
import test from 'node:test';
import { isLamThemPublicKey, lamThemBuildConfig } from '../scripts/build-lamthem.mjs';
import {
  AUTH_STORAGE_KEY, SANDBOX_AUTH_STORAGE_KEY, createAuthGateway, makeAuthReturnStore,
  oauthReturnUrl, openLamThemAccount, readOAuthReturn,
} from '../lamthem/src/services/account-auth.js';
import { openGoogleWindow, returnGoogleToOpener, takeGoogleWindowReturn } from '../lamthem/src/services/pwa-oauth.js';
import { createProfileRepository, googleAvatar, normalizeProfileInput } from '../lamthem/src/services/profile-repository.js';

const preview = 'https://preview.example.invalid/Home-ai/lamthem/';
const project = 'https://eaoefvnpqymngiwiwuff.supabase.co';

test('les builds de Làm Thêm sont exclusifs et refusent les clés privilégiées', () => {
  const token = payload => ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'signature'].join('.');
  assert.equal(lamThemBuildConfig({}), null);
  assert.deepEqual(lamThemBuildConfig({ LAMTHEM_DEMO: 'true' }), { mode: 'demo' });
  assert.throws(() => lamThemBuildConfig({ LAMTHEM_AUTH: 'true', LAMTHEM_DEMO: 'true' }));
  assert.throws(() => lamThemBuildConfig({ LAMTHEM_AUTH: 'true', LAMTHEM_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_example' }));
  assert.equal(isLamThemPublicKey(token({ role: 'service_role', ref: 'eaoefvnpqymngiwiwuff' })), false);
  assert.equal(isLamThemPublicKey(token({ role: 'anon', ref: 'another-ref' })), false);
  assert.equal(isLamThemPublicKey(token({ role: 'anon', ref: 'eaoefvnpqymngiwiwuff' })), true);
  const configured = lamThemBuildConfig({ LAMTHEM_AUTH: 'true', LAMTHEM_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_valid_test_fixture' });
  assert.equal(configured.url, project);
});

test('le retour OAuth reste sur Làm Thêm et nettoie les paramètres sensibles de l’adresse', () => {
  const success = readOAuthReturn(preview + '?code=example&sb_flow_id=flow#/profile');
  assert.deepEqual(success, { hasReturn: true, code: 'example', flowId: 'flow', error: null, cleanUrl: preview + '#/profile' });
  const cancelled = readOAuthReturn(preview + '#error=access_denied&error_description=Cancelled');
  assert.equal(cancelled.error, 'access_denied');
  assert.equal(cancelled.cleanUrl, preview);
  assert.equal(readOAuthReturn(preview + '#/calendar').hasReturn, false);
  assert.equal(oauthReturnUrl(preview + 'index.html?old=state#/profile'), preview);
  assert.equal(oauthReturnUrl(preview.slice(0, -1)), preview);
});

test('la destination temporaire est consommée une fois et reste séparée du stockage HOME AI', () => {
  const values = new Map([['home-ai-customer-auth-v1', 'sentinel']]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  let clock = 1000;
  const store = makeAuthReturnStore(() => storage, false, () => clock);
  store.save('profile', { owner: 'first-account', text: 'Ca tối' });
  assert.equal(makeAuthReturnStore(() => storage, true).take(), null);
  assert.deepEqual(store.take()?.draft, { owner: 'first-account', text: 'Ca tối' });
  assert.equal(store.take(), null);
  store.save('home');
  clock += 601000;
  assert.equal(store.take(), null);
  assert.equal(values.get('home-ai-customer-auth-v1'), 'sentinel');
});

test('la passerelle demande Google avec PKCE et déconnecte uniquement sa session', async () => {
  const calls = [];
  const session = { user: { id: 'example' } };
  const client = {
    auth: {
      async signInWithOAuth(args) {
        calls.push(args);
        return { data: { url: project + '/auth/v1/authorize?provider=google' } };
      },
      async exchangeCodeForSession(code, options) {
        calls.push([code, options]);
        return { data: { session } };
      },
      async getSession() { return { data: { session } }; },
      async signOut(params) { calls.push(params); return { error: null }; },
    },
  };
  const gateway = createAuthGateway(client, project, preview + '#/profile');
  assert.match(await gateway.beginGoogle(), /provider=google/);
  assert.deepEqual(calls[0], { provider: 'google', options: {
    redirectTo: preview, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' },
  } });
  assert.equal(await gateway.exchange('test-code', 'test-flow'), session);
  assert.deepEqual(calls[1], ['test-code', { flowId: 'test-flow' }]);
  assert.equal(await gateway.restore(), session);
  await gateway.signOut();
  assert.deepEqual(calls[2], { scope: 'local' });
});

test('les clients impliquent deux clés Auth différentes et activent la restauration native', () => {
  const settings = [];
  const factory = (url, key, options) => (settings.push({ url, key, ...options.auth }), { auth: {} });
  openLamThemAccount(factory, { mode: 'auth', url: project, key: 'public' }, preview);
  openLamThemAccount(factory, { mode: 'sandbox', url: '/__lamthem-phase2', key: 'fixture' }, preview);
  assert.deepEqual(settings.map(config => config.storageKey), [AUTH_STORAGE_KEY, SANDBOX_AUTH_STORAGE_KEY]);
  assert.equal(settings[1].url, 'https://preview.example.invalid/__lamthem-phase2');
  for (const config of settings) {
    assert.equal(config.flowType, 'pkce');
    assert.equal(config.detectSessionInUrl, false);
    assert.equal(config.autoRefreshToken && config.persistSession, true);
  }
});

test('le retour Google réutilise uniquement la fenêtre ouverte depuis la PWA Apple', async () => {
  const popup = {};
  const requests = [];
  const mobile = { navigator:{ userAgent:'iPhone', standalone:true },
    open(...args) { requests.push(args); return popup; } };
  assert.equal(openGoogleWindow(mobile), popup);
  assert.deepEqual(requests, [['about:blank','_blank']]);
  assert.equal(openGoogleWindow({ ...mobile, navigator:{ ...mobile.navigator, standalone:false } }), null);
  assert.equal(openGoogleWindow({ ...mobile, navigator:{ userAgent:'Android', standalone:true } }), null);
  const attempted = readOAuthReturn(preview + '?code=once&sb_flow_id=flow&provider_token=omitted');
  const opener = { location:{href:preview+'#/profile'}, postMessage(message, origin, ports) {
    assert.equal(origin, new URL(preview).origin);
    assert.deepEqual(Object.keys(message), ['type','code','flowId','error']);
    const event = { data:message, source:popup, origin, ports };
    assert.equal(takeGoogleWindowReturn({ ...event, origin:'https://elsewhere.invalid' }, popup, preview), null);
    assert.equal(takeGoogleWindowReturn({ ...event, source:{} }, popup, preview), null);
    assert.deepEqual(takeGoogleWindowReturn(event, popup, preview), {
      hasReturn:true, code:'once', flowId:'flow', error:null, cleanUrl:preview,
    });
  } };
  assert.equal(await returnGoogleToOpener(attempted, { opener, location:{href:preview}, MessageChannel }), true);
  const otherApp = { ...opener, location:{href:new URL('/Home-ai/provider/', preview).href} };
  assert.equal(await returnGoogleToOpener(attempted, { opener:otherApp, location:{href:preview}, MessageChannel }), false);
  assert.equal(await returnGoogleToOpener(attempted, { opener:null, location:{href:preview}, MessageChannel }), false);
});

test('la mise à jour du profil valide et normalise les seuls champs autorisés', () => {
  const normalized = normalizeProfileInput({
    name: ' Minh Anh ', phone: '090 123 45 67', city: 'Nha Trang', area: 'Lộc Thọ', radius: '5000', privileges: 'admin',
  });
  assert.deepEqual(normalized.values, {
    p_display_name: 'Minh Anh', p_phone: '+84901234567', p_city: 'Nha Trang', p_area: 'Lộc Thọ', p_radius_m: 5000,
  });
  assert.equal(normalizeProfileInput({ phone: '', radius: '5000' }).values.p_phone, null);
  assert.equal(normalizeProfileInput({ phone: '123', radius: '5000' }).field, 'phone');
  assert.equal(normalizeProfileInput({ phone: '', radius: '7000' }).field, 'radius');
  assert.equal(googleAvatar('https://lh3.googleusercontent.com/avatar'), 'https://lh3.googleusercontent.com/avatar');
  assert.equal(googleAvatar('https://lh3.googleusercontent.com@outside.example.invalid/avatar'), null);
  assert.equal(googleAvatar('http://lh3.googleusercontent.com/avatar'), null);
});

test('le dépôt lie la mise à jour à la version et au compte courant', async () => {
  const calls = [];
  const profile = { user_id: 'owner', version: 2 };
  const store = createProfileRepository({
    async rpc(name, args) { calls.push([name, args]); return { data: profile }; },
  });
  assert.equal(await store.load('owner'), profile);
  assert.equal(await store.update(profile, { p_city: 'Nha Trang' }), profile);
  assert.deepEqual(calls, [
    ['lamthem_get_profile', undefined],
    ['lamthem_update_profile', { p_expected_user_id: 'owner', p_version: 2, p_city: 'Nha Trang' }],
  ]);
  await assert.rejects(store.load('other'), /Unexpected Làm Thêm profile owner/);
});
