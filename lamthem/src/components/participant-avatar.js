import { icon } from './icons.js';
import { googleAvatar } from '../services/profile-repository.js';
import { escapeHtml as html } from '../utils/html.js';

const invitationId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const favoriteId = /^[0-9a-f]{64}$/;

export function participantAvatar(id, { kind = 'invitation', className = 'participant-avatar-inline', avatar, fallback = 'person' } = {}) {
  const saved = kind === 'favorite';
  const validId = (saved ? favoriteId : invitationId).test(id ?? '');
  const reference = validId ? ' data-participant-photo="' + (saved ? 'favorite:' : 'invitation:') + html(id) + '"' : '';
  const url = googleAvatar(avatar);
  return '<span class="participant-avatar ' + html(className) + '" aria-hidden="true"' + reference + '>'
    + icon(fallback) + (url ? '<img class="participant-image" alt="" src="' + html(url)
      + '" loading="lazy" decoding="async" referrerpolicy="no-referrer">' : '') + '</span>';
}

export function participantIdentity(id, name, options) {
  return '<span class="participant-identity">' + participantAvatar(id, options) + '<span>' + html(name) + '</span></span>';
}
