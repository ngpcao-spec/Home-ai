export const AUTH_STORAGE_KEY = 'lamthem.auth.v1';
export const SANDBOX_AUTH_STORAGE_KEY = 'lamthem.sandbox.auth.v1';
export const AUTH_RETURN_KEY = 'lamthem.oauth.v1';
const DRAFT_LIFETIME = 10 * 60 * 1000;
const CALLBACK_KEYS = [
  'code', 'sb_flow_id', 'error', 'error_code', 'error_description', 'error_uri', 'state',
  'access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'token_type', 'expires_in', 'expires_at',
];

export function readOAuthReturn(address) {
  const url = new URL(address);
  const fragment = new URLSearchParams(url.hash.startsWith('#/') ? '' : url.hash.slice(1));
  const value = key => url.searchParams.get(key) ?? fragment.get(key);
  const hasReturn = ['code', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token']
    .some(key => url.searchParams.has(key) || fragment.has(key));
  const result = {
    hasReturn,
    code: value('code'),
    flowId: value('sb_flow_id'),
    error: value('error') ?? value('error_code') ?? (value('error_description') ? 'oauth_error' : null),
  };
  if (hasReturn) {
    for (const key of CALLBACK_KEYS) url.searchParams.delete(key);
    if (CALLBACK_KEYS.some(key => fragment.has(key))) url.hash = '';
  }
  return { ...result, cleanUrl: url.href };
}

export function oauthReturnUrl(address) {
  const url = new URL(address);
  if (url.pathname.endsWith('/lamthem')) return new URL(url.pathname + '/', url.origin).href;
  return new URL('./', url).href;
}

export function makeAuthReturnStore(getStorage, sandbox = false, now = Date.now) {
  const key = sandbox ? 'lamthem.sandbox.oauth.v1' : AUTH_RETURN_KEY;
  return {
    save(screen, draft) {
      try {
        getStorage().setItem(key, JSON.stringify({
          screen,
          draft: draft?.owner && draft.text ? { owner: draft.owner, text: draft.text.slice(0, 450) } : null,
          started: now(),
        }));
      } catch {
        // Browsers may restrict tab storage. The standard OAuth return still uses the public route.
      }
    },
    take() {
      try {
        const storage = getStorage();
        const raw = storage.getItem(key);
        storage.removeItem(key);
        const value = JSON.parse(raw);
        return value && Number.isFinite(value.started) && now() - value.started <= DRAFT_LIFETIME ? value : null;
      } catch {
        return null;
      }
    },
    clear() {
      try { getStorage().removeItem(key); } catch { /* Tab storage can be unavailable. */ }
    },
  };
}

function unwrap(result) {
  if (result.error) throw result.error;
  return result.data;
}

export function createAuthGateway(client, apiUrl, address, storageKey = AUTH_STORAGE_KEY) {
  const apiOrigin = new URL(apiUrl).origin;
  const redirectTo = oauthReturnUrl(address);
  return {
    async beginGoogle() {
      const data = unwrap(await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
      }));
      const destination = new URL(data.url);
      if (destination.origin !== apiOrigin || !destination.pathname.endsWith('/auth/v1/authorize')) {
        throw new Error('Invalid OAuth destination');
      }
      return destination.href;
    },
    async exchange(code, flowId) {
      const data = unwrap(await client.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined));
      if (!data.session?.user?.id) throw new Error('Missing OAuth session');
      return data.session;
    },
    async restore() {
      return unwrap(await client.auth.getSession()).session;
    },
    subscribe(receive) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        if (event !== 'INITIAL_SESSION') setTimeout(() => receive(event, session), 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signOut() {
      unwrap(await client.auth.signOut({ scope: 'local' }));
    },
    async signOutOffline() {
      await client.auth.stopAutoRefresh();
      for (const key of [storageKey, storageKey + '-code-verifier', storageKey + '-user']) {
        globalThis.localStorage.removeItem(key);
      }
      // With the local token removed the SDK has nothing to send. It still
      // emits the normal sign-out event for this application and its tabs.
      unwrap(await client.auth.signOut({ scope: 'local' }));
    },
  };
}

export function openLamThemAccount(createClient, config, address) {
  const apiUrl = new URL(config.url, address).href;
  const storageKey = config.mode === 'sandbox' ? SANDBOX_AUTH_STORAGE_KEY
    : config.authNamespace ? `${AUTH_STORAGE_KEY}.${config.authNamespace}` : AUTH_STORAGE_KEY;
  const client = createClient(apiUrl, config.key, {
    auth: {
      storageKey,
      flowType: 'pkce',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return { client, auth: createAuthGateway(client, apiUrl, address, storageKey) };
}
