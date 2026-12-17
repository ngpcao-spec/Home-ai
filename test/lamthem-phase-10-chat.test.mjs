import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notificationLink, notificationRoute } from '../lamthem/src/domain/notification-links.js';
import { chatRow } from '../lamthem/src/screens/chat-view.js';
import { createChatRepository } from '../lamthem/src/services/chat-repository.js';

const id = '00000000-0000-4000-8000-000000000001';

test('le lien de notification sélectionne uniquement un fil identifié', () => {
  assert.deepEqual(notificationRoute(notificationLink({ conversation: id })), { kind:'chat', id, hash:'#/jobs/chat/'+id });
  assert.equal(notificationLink({ conversation:'../wrong' }),null);
  assert.equal(notificationRoute('#/jobs/chat/'+id+'?injected=true'),null);
  assert.equal(notificationLink({ invitation:id }), '#/jobs/invitation/'+id);
});

test('un message est affiché comme du texte, même avec du balisage', () => {
  const text = '<svg onload="window.probe=true">été</svg>';
  const markup = chatRow({id:'1',mine:false,photo:false,text,at:'2026-12-17T02:00:00Z'}, 'Lê Thị Hoa');
  assert.match(markup, /&lt;svg onload=&quot;window\.probe=true&quot;&gt;été&lt;\/svg&gt;/);
  assert.doesNotMatch(markup, /<svg onload=/);
  assert.match(markup, /Lê Thị Hoa/);
});

test('une réponse RPC du mauvais compte ne peut pas être présentée après reconnexion', async () => {
  const repository=createChatRepository({rpc:async()=>({data:{owner:'other',threads:[]}})});
  await assert.rejects(repository.unread(id),/xác thực/);
});
