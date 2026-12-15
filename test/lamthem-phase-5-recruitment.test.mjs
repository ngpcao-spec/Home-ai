import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  civilSlot, newRecruitment, recruitmentAmount, recruitmentPayload, recruitmentTotals, validateRecruitment,
} from '../lamthem/src/domain/recruitment.js';
import { recruitmentReview, renderRecruitmentList } from '../lamthem/src/screens/recruitment.js';
import { createRecruitmentRepository } from '../lamthem/src/services/recruitment-repository.js';
import { validatedSuggestion } from '../supabase/functions/lamthem-parse-request/contract.js';
import { createRequestAssistHandler } from '../supabase/functions/lamthem-parse-request/handler.js';

const day = '2026-12-16';
const now = new Date(day + 'T10:00:00+07:00');
const slot = { day, start: '18:00', end: '22:00' };
const owner = '17dc3881-12f7-4a2f-8f70-dadd6e540001';
const other = '17dc3881-12f7-4a2f-8f70-dadd6e540002';
const catalogue = [{ code: 'restaurant_service', label: 'Phục vụ nhà hàng', category: 'Ăn uống' }];
const locations = [{ alias: 'Nhà hàng của tôi', address: 'địa chỉ riêng 42', area: 'khu vực riêng' }];
const modelResult = {
  activity_code: 'restaurant_service', headcount: 2,
  slots: [{ start: day + 'T18:00:00+07:00', end: day + 'T22:00:00+07:00' }],
  pay_type: 'hourly', pay_vnd_per_person: 35000, address_alias: 'Nhà hàng của tôi', notes: [], missing: [],
};
const example = 'Tối nay tôi cần 2 bạn phục vụ tại Nhà hàng của tôi từ 18h đến 22h, 35.000 đồng mỗi giờ mỗi người.';

function recruitment(changes = {}) {
  return {
    ...newRecruitment(example), activity_code: 'restaurant_service', timing: 'instant', headcount: '2',
    slots: [slot], address: '12 Đường thử', pay_type: 'hourly', pay_vnd_per_person: '35.000', ...changes,
  };
}

test('recruitment gives two servers four paid hours each and a 280,000 VND budget', () => {
  const request = recruitment();
  assert.deepEqual(validateRecruitment(request, { confirm: true, now }), {});
  assert.deepEqual(recruitmentTotals(request), {
    minutes: 240, perPerson: 140000n, total: 280000n, hourlyEquivalent: 35000n,
  });
  assert.match(recruitmentReview(request, catalogue), /280\.000 ₫/);
});

test('recruitment sums actual minutes across days and computes the per-person fixed equivalent', () => {
  const request = recruitment({
    timing: 'planned', pay_type: 'fixed', pay_vnd_per_person: '140000',
    slots: [{ day, start: '08:00', end: '09:30' }, { day, start: '23:00', end: '00:00' },
      { day: '2026-12-17', start: '00:00', end: '00:30' }],
  });
  assert.deepEqual(validateRecruitment(request, { confirm: true, now: new Date(day + 'T07:45:00+07:00') }), {});
  assert.deepEqual(recruitmentTotals(request), {
    minutes: 180, perPerson: 140000n, total: 280000n, hourlyEquivalent: 46667n,
  });
  assert.equal(recruitmentTotals(recruitment({
    slots: [{ day, start: '18:00', end: '18:01' }], pay_vnd_per_person: '35.000',
  })).perPerson, 583n);
});

test('an incomplete draft preserves unknowns and cannot be confirmed', () => {
  const draft = newRecruitment();
  assert.deepEqual(validateRecruitment(draft, { now }), {});
  assert.deepEqual(Object.keys(validateRecruitment(draft, { confirm: true, now })), [
    'description', 'activity_code', 'headcount', 'timing', 'slots', 'address', 'pay_type', 'pay_vnd_per_person',
  ]);
  assert.equal(recruitmentPayload(draft).headcount, null);
  assert.equal(recruitmentPayload(draft).pay_vnd_per_person, null);
  assert.deepEqual(recruitmentPayload(draft).slots, [{ day: '', start: '', end: '' }]);
});

test('recruitment blocks overlapping, past, reversed and nonexistent times in the Vietnam timezone', () => {
  const invalid = [
    [slot, { ...slot, start: '19:00' }],
    [{ ...slot, start: '09:00', end: '12:00' }],
    [{ ...slot, start: '20:15', end: '08:00' }],
    [{ ...slot, day: '2026-02-30' }],
    [{ ...slot, end: '' }],
  ];
  for (const slots of invalid) {
    assert.ok(validateRecruitment(recruitment({ slots }), { confirm: true, now }).slots);
  }
  assert.deepEqual(civilSlot('2026-12-16T16:00:00.000Z', '2026-12-16T17:00:00.000Z'),
    { day, start: '23:00', end: '00:00' });
});

test('recruitment accepts only positive integer VND and uses decimal-safe large prices', () => {
  for (const input of ['-5', '0', '35,01', '36.1', '3e6', '9223372036854775808']) assert.equal(recruitmentAmount(input), null);
  assert.equal(recruitmentAmount('9.223.372.036.854.775.807'), 9223372036854775807n);
  assert.equal(recruitmentTotals(recruitment({ pay_vnd_per_person: '9223372036854775807' })).total, 73786976294838206456n);
});

test('recruitment review escapes user values and summary list does not display any supplied address', () => {
  const unsafe = '<img src=x onerror="alert(1)">';
  const markup = recruitmentReview(recruitment({ description: unsafe, address: unsafe }), catalogue);
  assert.doesNotMatch(markup, /<img src=x/);
  assert.match(markup, /&lt;img/);
  const list = renderRecruitmentList({ items: [
    { id: owner, state: 'draft', activity: 'Phục vụ', updated_at: now, address: 'PRIVATE_MARKER' },
  ] });
  assert.doesNotMatch(list, /PRIVATE_MARKER/);
});

test('AI contract keeps only the explicit activity, hours, remuneration, and permitted alias from the official example', () => {
  assert.deepEqual(validatedSuggestion(modelResult, example, catalogue, locations, day), modelResult);
  const inputFixed = 'Cần 2 bạn phục vụ từ 18h đến 22h hôm nay tại Nhà hàng của tôi, trả trọn gói 140.000 đồng mỗi người.';
  const fixed = { ...modelResult, pay_type: 'fixed', pay_vnd_per_person: 140000 };
  assert.deepEqual(validatedSuggestion(fixed, inputFixed, catalogue, locations, day), fixed);
});

test('AI contract leaves unknown facts blank even when a model invents an address, pay, schedule, headcount or requirement', () => {
  const hallucination = { ...modelResult, activity_code: 'nonexistent', notes: ['Mang đồng phục', 'Địa chỉ không có trong văn bản'] };
  const result = validatedSuggestion(hallucination, 'Cần người hỗ trợ tối nay.', catalogue, locations, day);
  assert.deepEqual(result, {
    activity_code: null, headcount: null, slots: [], pay_type: null, pay_vnd_per_person: null, address_alias: null,
    notes: [], missing: ['activity_code', 'headcount', 'slots', 'pay_type', 'pay_vnd_per_person', 'address_alias'],
  });
  const partial = validatedSuggestion(modelResult, 'Tối nay cần 2 bạn phục vụ.', catalogue, locations, day);
  assert.deepEqual(partial.missing, ['slots', 'pay_type', 'pay_vnd_per_person', 'address_alias']);
});

test('AI contract avoids a group price and refuses a partial extraction of distinct ranges', () => {
  const phrase = 'Tối nay tôi cần 2 bạn phục vụ từ 18h đến 22h và từ 14h tới 16h, lương 280.000 đồng mỗi giờ tổng cộng.';
  const proposed = { ...modelResult, pay_vnd_per_person: 280000 };
  const result = validatedSuggestion(proposed, phrase, catalogue, locations, day);
  assert.equal(result.pay_vnd_per_person, null);
  assert.deepEqual(result.slots, []);
});

const origin = 'https://ngpcao-spec.github.io';
const auth = { Origin: origin, Authorization: 'Bearer isolated.jwt.mock' };
const edgeRequest = (body, headers = auth) => new Request('https://edge.example.invalid', {
  method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

function edge({ configured = true, quota = true, modelStatus = 200, anonymous = false } = {}) {
  const calls = [];
  const logs = [];
  const env = {
    SUPABASE_URL: 'https://supabase.example.invalid', SUPABASE_ANON_KEY: 'public-test-only',
    LAMTHEM_OPENAI_API_KEY: configured ? 'server-stub' : null,
    LAMTHEM_OPENAI_MODEL: 'stub-text', LAMTHEM_OPENAI_TRANSCRIPTION_MODEL: 'stub-voice',
  };
  const handler = createRequestAssistHandler({
    env: key => env[key], now: () => now, log: record => logs.push(record),
    fetcher: async (url, params) => {
      calls.push({ url, params });
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner, is_anonymous: anonymous });
      if (url.endsWith('lamthem_recruitment_catalogue')) return Response.json({ owner, catalogue, locations });
      if (url.endsWith('lamthem_use_request_assist')) return Response.json(quota);
      if (url.endsWith('/audio/transcriptions')) return Response.json({ text: 'Cần hai người phục vụ' });
      if (url.endsWith('/v1/responses')) return Response.json({ status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(modelResult) }] }],
      }, { status: modelStatus });
      throw new Error('Unexpected stub URL');
    },
  });
  return { handler, calls, logs };
}

test('Edge authenticates, verifies quota and uses the structured output contract without sending the saved address', async () => {
  const { handler, calls, logs } = edge();
  const result = await handler(edgeRequest({ owner, text: example }));
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).suggestion, modelResult);
  assert.equal(calls.length, 4);
  const vendor = calls.at(-1);
  assert.match(vendor.url, /\/v1\/responses$/);
  const body = JSON.parse(vendor.params.body);
  assert.equal(body.store, false);
  assert.equal(body.text.format.strict, true);
  assert.doesNotMatch(vendor.params.body, /địa chỉ riêng 42|server-stub|isolated\.jwt\.mock/);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(logs.length, 1);
  assert.deepEqual(Object.keys(logs[0]).sort(), ['component', 'duration_ms', 'operation', 'status']);
  assert.equal(logs[0].status, 200);
});

test('Edge returns a controlled response for missing vendor, vendor error, quota, scope and unauthenticated access', async () => {
  for (const [config, payload, headers, status, count] of [
    [{ configured: false }, { owner, text: example }, auth, 503, 0],
    [{ modelStatus: 503 }, { owner, text: example }, auth, 503, 4],
    [{ quota: false }, { owner, text: example }, auth, 429, 3],
    [{}, { owner: other, text: example }, auth, 403, 1],
    [{}, { owner, text: example }, { Origin: origin }, 401, 0],
    [{ anonymous: true }, { owner, text: example }, auth, 401, 1],
    [{}, { owner, text: example }, { ...auth, Origin: 'https://outside.example.invalid' }, 403, 0],
  ]) {
    const { handler, calls } = edge(config);
    assert.equal((await handler(edgeRequest(payload, headers))).status, status);
    assert.equal(calls.length, count);
  }
});

test('Edge dictation makes one explicit audio request and rejects files outside the recording format', async () => {
  const { handler, calls } = edge();
  const request = type => {
    const data = new FormData();
    data.set('owner', owner);
    data.set('file', new Blob(['isolated fake bytes'], { type }), 'recording');
    return new Request('https://edge.example.invalid', { method: 'POST', headers: auth, body: data });
  };
  assert.equal((await handler(request('image/png'))).status, 400);
  const result = await handler(request('audio/webm'));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).text, 'Cần hai người phục vụ');
  assert.equal(calls.filter(call => call.url.startsWith('https://api.openai.com/')).length, 1);
  assert.equal(calls.at(-1).params.body.get('language'), 'vi');
});

test('recruitment repository scopes mutations to the session and ignores another account response', async () => {
  const params = [];
  const client = { rpc: async (name, input) => {
    params.push([name, input]);
    return { data: { owner: other }, error: null };
  } };
  const repository = createRecruitmentRepository(client);
  const request = recruitment();
  await assert.rejects(repository.save(owner, request, 'key', true), /Invalid Làm Thêm recruitment owner/u);
  assert.equal(params[0][1].p_owner, owner);
  assert.equal(params[0][1].p_input.pay_vnd_per_person, '35000');
  assert.equal(params[0][1].p_confirm, true);
});
