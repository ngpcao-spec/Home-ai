import { oauthReturnUrl } from './account-auth.js';
import { appleMobileDevice, standaloneContext } from './pwa-context.js';

const returnMessage = 'lamthem-google-return';
const returnWindowKey = 'lamthem.google-window.v1';
const validValue = value => typeof value === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(value) ? value : null;

export function openGoogleWindow(env = window) {
  if (!appleMobileDevice(env.navigator) || !standaloneContext(env).standalone) return null;
  // Open synchronously in the original gesture, before Supabase prepares PKCE.
  let popup;
  try { popup = env.open('about:blank', '_blank'); } catch { return null; }
  try { popup?.sessionStorage.setItem(returnWindowKey, String(Date.now())); } catch { /* WebKit can isolate the window. */ }
  return popup;
}

export function takeGoogleReturnWindow(env = window) {
  try {
    const started = Number(env.sessionStorage.getItem(returnWindowKey));
    env.sessionStorage.removeItem(returnWindowKey);
    return started > 0 && Date.now() - started <= 10 * 60 * 1000;
  } catch { return false; }
}

export function takeGoogleWindowReturn(event, popup, address) {
  if (!popup || event.source !== popup || event.origin !== new URL(address).origin
    || event.data?.type !== returnMessage || !event.ports?.[0]) return null;
  const error = validValue(event.data.error);
  const code = error ? null : validValue(event.data.code);
  if (!code && !error) return null;
  event.ports[0].postMessage(true);
  return { hasReturn: true, code, error, flowId: validValue(event.data.flowId), cleanUrl: address };
}

export async function returnGoogleToOpener(attempted, env = window) {
  const opener = env.opener;
  if (!opener || !env.MessageChannel || !(attempted.code || attempted.error)) return false;
  try {
    const caller = new URL(opener.location.href);
    const base = new URL(oauthReturnUrl(env.location.href));
    if (caller.origin !== base.origin || ![base.pathname, base.pathname + 'index.html'].includes(caller.pathname)) return false;
    const channel = new env.MessageChannel();
    try {
      return await new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), 1800);
        channel.port1.onmessage = event => {
          if (event.data === true) { clearTimeout(timer); resolve(true); }
        };
        try {
          opener.postMessage({ type: returnMessage, code: attempted.code, flowId: attempted.flowId, error: attempted.error },
            base.origin, [channel.port2]);
        } catch { clearTimeout(timer); resolve(false); }
      });
    } finally { channel.port1.close(); }
  } catch { return false; }
}
