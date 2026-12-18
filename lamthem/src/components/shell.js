import { icon } from './icons.js';
import { escapeHtml } from '../utils/html.js';

export function renderHeaderLocation(city) {
  return '<button class="jade-header-location" type="button" data-action="location">'
    + icon('pin') + '<span>' + escapeHtml(city || 'Vị trí') + '</span>' + icon('chevronDown') + '</button>';
}

export const NAV_TABS = [
  { id: 'home', label: 'Trang chủ', glyph: 'home' },
  { id: 'jobs', label: 'Công việc', glyph: 'briefcase' },
  { id: 'messages', label: 'Tin nhắn', glyph: 'chat' },
  { id: 'profile', label: 'Cá nhân', glyph: 'person' },
];
const routes = [...NAV_TABS, { id: 'calendar', label: 'Lịch làm việc' }];

export function screenLabel(id) {
  return routes.find(route => route.id === id)?.label ?? NAV_TABS[0].label;
}

export function tabFromHash(hash) {
  return routes.find(tab => hash === `#/${tab.id}`)?.id ?? null;
}

export function renderNavigation(element) {
  element.innerHTML = `<div class="nav-inner">
    ${NAV_TABS.map(({ id, label, glyph }) => `<a href="#/${id}" data-screen="${id}">
      <span class="nav-icon">${icon(glyph)}<span class="jade-nav-active">${icon(glyph + 'Filled')}</span>${id === 'messages' ? '<small class="jade-nav-unread" hidden aria-hidden="true"></small>' : ''}</span><span>${label}</span>
    </a>`).join('')}
  </div>`;
}

export function highlightNavigation(element, screen) {
  for (const link of element.querySelectorAll('[data-screen]')) {
    if (link.dataset.screen === (screen === 'calendar' ? 'profile' : screen)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

export function focusScreen(main) {
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

export function watchViewport() {
  const viewport = window.visualViewport;
  const viewportStyles = document.querySelector('#lamthem-styles')?.sheet?.cssRules[0]?.style;

  function sync() {
    const height = viewport?.height ?? window.innerHeight;
    const bottom = viewport?.scale === 1 ? Math.max(0, window.innerHeight - height - viewport.offsetTop) : 0;
    viewportStyles?.setProperty('--viewport-height', `${height}px`);
    viewportStyles?.setProperty('--viewport-bottom', `${bottom}px`);
  }

  viewport?.addEventListener('resize', sync);
  viewport?.addEventListener('scroll', sync);
  window.addEventListener('resize', sync);
  sync();
}
