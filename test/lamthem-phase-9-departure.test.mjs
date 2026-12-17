import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { invitationDetail, invitationProgress } from '../lamthem/src/screens/invitations.js';
import { createInvitationRepository } from '../lamthem/src/services/invitation-repository.js';

const worker = '00000000-0000-4000-8000-000000000001';
const invitation = '00000000-0000-4000-8000-000000000011';
const departed = '2026-12-31T16:58:00Z';
const mission = {
  state: 'departed', departed_at: departed, actions: ['arrive'],
  departure_eta: { state: 'estimated', minutes: 6, arrives_at: '2026-12-31T17:04:00Z' },
};
const offer = { id: invitation, name: 'Thành viên thử nghiệm', state: 'accepted', mission };
const progress = { state: 'filled', confirmed: 1, headcount: 1, remaining: 0, pending: 0, refused: 0, invitations: [offer] };

test('le départ transmet les coordonnées ponctuelles uniquement au RPC Supabase authentifié', async t => {
  const rpc = t.mock.fn(async () => ({ data: { owner: worker, status: 'estimated' } }));
  const repository = createInvitationRepository({ rpc });
  const fixture = { latitude: 12.242, longitude: 109.191, locatedAt: 'discarded' };
  assert.equal((await repository.estimateDeparture(worker, invitation, fixture)).status, 'estimated');
  assert.deepEqual(rpc.mock.calls[0].arguments, ['lamthem_estimate_departure_eta', {
    p_owner: worker, p_invitation: invitation, p_latitude: 12.242, p_longitude: 109.191,
  }]);
  await repository.estimateDeparture(worker, invitation, null);
  assert.deepEqual(rpc.mock.calls[1].arguments[1], {
    p_owner: worker, p_invitation: invitation, p_latitude: null, p_longitude: null,
  });
});

test('le client rejette une réponse d’estimation appartenant à un autre compte', async () => {
  const gateway = createInvitationRepository({ async rpc() { return { data: { owner: 'other' } }; } });
  await assert.rejects(gateway.estimateDeparture(worker, invitation, null), /INVALID_INVITATION_OWNER/);
});

test('le demandeur relit l’estimation enregistrée et voit la date vietnamienne après minuit', () => {
  const saved = invitationProgress(progress);
  assert.match(saved, /Đang trên đường/);
  assert.match(saved, /Giờ xuất phát[^]*23:58/);
  assert.match(saved, /Thời gian di chuyển ước tính[^]*6 phút/);
  assert.match(saved, /Dự kiến đến lúc[^]*1\/1\/27 · 00:04/);
  assert.match(saved, /Thời gian chỉ mang tính tham khảo\./);
  assert.doesNotMatch(saved, /km|Google Maps|AWS|longitude|latitude/);
  assert.equal(invitationProgress(JSON.parse(JSON.stringify(progress))), saved);
});

test('zéro minute est une estimation valide, et un historique de route reste indisponible pour le calcul interne', () => {
  const zero = { ...mission, departure_eta: { state: 'estimated', minutes: 0, arrives_at: departed } };
  const legacy = { ...mission, departure_eta: undefined, estimate_seconds: 60, estimated_arrival_at: departed };
  const draw = value => invitationProgress({ ...progress, invitations: [{ ...offer, mission: value }] });
  assert.match(draw(zero), /0 phút/);
  assert.match(draw(legacy), /Chưa có thời gian đến dự kiến/);
  assert.doesNotMatch(draw(legacy), /Dự kiến đến lúc/);
});

test('un départ sans position conserve l’état en route et les consignes expliquent le consentement ponctuel', () => {
  const input = { ...offer, mission: { ...mission, departure_eta: { state: 'unavailable' } }, slots: [] };
  const content = invitationDetail(input, { estimateConsent: true });
  assert.match(content, /Cho phép dùng vị trí một lần/);
  assert.match(content, /Bỏ qua/);
  assert.match(content, /Quyền riêng tư vị trí/);
  assert.doesNotMatch(content, /Google Maps|Chưa có thời gian đến dự kiến/);
  assert.match(invitationDetail(input), /Chưa có thời gian đến dự kiến/);
  assert.match(invitationDetail(input), /Tôi đã đến nơi/);
});

test('l’ancienne URL de calcul retourne une réponse fixe même avec des données invalides', async () => {
  let legacy;
  const source = await readFile(new URL('../supabase/functions/lamthem-estimate-departure/index.ts', import.meta.url), 'utf8');
  runInNewContext(source, { Deno: { serve(callback) { legacy = callback; } }, Headers, Response });
  const origin = 'https://ngpcao-spec.github.io';
  const check = method => legacy(new Request('https://sandbox.invalid', { method, headers: { Origin: origin } }));
  assert.equal(check('OPTIONS').status, 204);
  const response = check('POST');
  assert.equal(response.status, 410);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.deepEqual(await response.json(), { error: 'LAMTHEM_DEPARTURE_ROUTE_RETIRED' });
});
