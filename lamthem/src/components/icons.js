const glyphs = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-4v-6H9v6H5a2 2 0 0 1-2-2z"/>',
  briefcase: '<rect x="3" y="7" width="18" height="14" rx="2.6"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m-13 5a15 15 0 0 0 18 0"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M7 3v4m10-4v4M3 10h18"/>',
  person: '<circle cx="12" cy="7" r="4"/><path d="M3.5 21a8.5 7 0 0 1 17 0z"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-8.7 8.5 10 10 0 0 1-3.8-.7L3 21l1.7-4.8A8.1 8.1 0 0 1 3 11.5 8.5 8.5 0 0 1 12 3a8.5 8.5 0 0 1 9 8.5Z"/>',
  photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 17 4.5-4.5 3.5 3.5 4-4 6 6"/>',
  send: '<path d="m21 3-7 18-4-7-7-4 18-7ZM10 14l5-5"/>',
  bell: '<path d="M18.6 8.8c0-3.8-2.5-6.3-6.6-6.3S5.4 5 5.4 8.8c0 5.3-2.1 6.5-2.5 8.4h18.2c-.4-1.9-2.5-3.1-2.5-8.4zM9 18a3 3 0 0 0 6 0"/>',
  pin: '<path d="M20 10c0 5.6-8 11-8 11S4 15.6 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.8"/>',
  mic: '<rect x="9" y="2.5" width="6" height="13" rx="3"/><path d="M5 10.5v2a7 7 0 0 0 14 0v-2M12 19.5v3m-3 0h6"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevronLeft: '<path d="m15 5-7 7 7 7"/>',
  chevronDown: '<path d="m5 9 7 7 7-7"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  coins: '<ellipse cx="9" cy="7" rx="6" ry="2.7"/><path d="M3 7v8c0 1.5 2.7 2.7 6 2.7s6-1.2 6-2.7V7M3 11c0 1.5 2.7 2.7 6 2.7s6-1.2 6-2.7m1-2c2.8.2 5 1.3 5 2.7s-2.7 2.7-6 2.7m6-2.7v6c0 1.5-2.7 2.7-6 2.7-2.7 0-5-.8-5.8-1.9"/>',
  heart: '<path d="M20.9 4.9a5 5 0 0 0-7.1 0L12 6.7l-1.8-1.8a5 5 0 0 0-7.1 7.1l8.9 8.6 8.9-8.6a5 5 0 0 0 0-7.1z"/>',
  qr: '<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M14 14h3v3h-3zm7 0v3m-7 4h3m4 0h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="m9.8 3 .7 2.6a6.7 6.7 0 0 1 3 0l.7-2.6 2.5 1.1-.7 2.6a6.7 6.7 0 0 1 2.1 2.1l2.6-.7 1 2.5-2.5 1a6.7 6.7 0 0 1 0 2.8l2.5 1-1 2.5-2.6-.7a6.7 6.7 0 0 1-2.1 2.1l.7 2.6-2.5 1-.7-2.5a6.7 6.7 0 0 1-3 0L9.8 23l-2.5-1 .7-2.6a6.7 6.7 0 0 1-2.1-2.1l-2.6.7-1-2.5 2.5-1a6.7 6.7 0 0 1 0-2.8l-2.5-1 1-2.5 2.6.7A6.7 6.7 0 0 1 8 6.7l-.7-2.6z" transform="translate(1 0) scale(.92)"/>',
  star: '<path class="star-shape" d="m12 2.8 2.8 5.7 6.3.9-4.6 4.4 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  people: '<circle cx="10" cy="7" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m0-16a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 5v2"/>',
  utensils: '<path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12 0V3c-4 1-5 6-5 10h5"/>',
  chef: '<path d="M5 13a4 4 0 1 1 1-7.8 6 6 0 0 1 12 0 4 4 0 1 1 1 7.8v6H5zm0 3h14"/>',
  sparkles: '<path d="M9 2l1.7 5.3L16 9l-5.3 1.7L9 16l-1.7-5.3L2 9l5.3-1.7zm9 11 1.1 3.9L23 18l-3.9 1.1L18 23l-1.1-3.9L13 18l3.9-1.1z"/>',
};

export function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[name]}</svg>`;
}
