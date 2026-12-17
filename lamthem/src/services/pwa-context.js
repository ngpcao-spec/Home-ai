export function appleMobileDevice({ userAgent = '', platform = '', maxTouchPoints = 0 }) {
  if (/iPad/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)) return 'iPad';
  return /iPhone|iPod/.test(userAgent) ? 'iPhone' : null;
}

export function standaloneContext(env = globalThis) {
  const navigatorStandalone = env.navigator.standalone ?? null;
  const mediaStandalone = env.matchMedia?.('(display-mode: standalone)')?.matches === true;
  return { navigatorStandalone, mediaStandalone, standalone: navigatorStandalone === true || mediaStandalone };
}
