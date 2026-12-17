import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  civilSlot, newRecruitment, recruitmentAmount, recruitmentPayload, recruitmentTotals, validateRecruitment,
} from '../lamthem/src/domain/recruitment.js';
import { recruitmentReview, renderRecruitmentList } from '../lamthem/src/screens/recruitment.js';
import { createRecruitmentRepository } from '../lamthem/src/services/recruitment-repository.js';
import { providerDescription, validatedSuggestion } from '../supabase/functions/lamthem-parse-request/contract.js';
import { createRequestAssistHandler } from '../supabase/functions/lamthem-parse-request/handler.js';

const day = '2026-12-16';
const now = new Date(day + 'T10:00:00+07:00');
const slot = { day, start: '18:00', end: '22:00' };
const owner = '17dc3881-12f7-4a2f-8f70-dadd6e540001';
const other = '17dc3881-12f7-4a2f-8f70-dadd6e540002';
const catalogue = [{ code: 'restaurant_service', label: 'Phục vụ nhà hàng', category: 'Ăn uống' }];
const locations = [{ alias: 'Nhà hàng của tôi', address: 'địa chỉ riêng 42', area: 'khu vực riêng' }];
const modelResult = {
  activity_code: 'restaurant_service', headcount: 2, timing: null,
  slots: [{ start: day + 'T18:00:00+07:00', end: day + 'T22:00:00+07:00' }],
  pay_type: 'hourly', pay_vnd_per_person: 35000, area: null, requirements: [], notes: [], missing: [],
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
  const actual = validatedSuggestion(modelResult, example, catalogue, locations, day);
  assert.equal(actual.address_alias, locations[0].alias);
  assert.deepEqual(actual.slots, modelResult.slots);
  assert.equal(actual.pay_vnd_per_person, 35000);
  assert.deepEqual(actual.missing, ['timing']);
  const inputFixed = 'Cần 2 bạn phục vụ từ 18h đến 22h hôm nay tại Nhà hàng của tôi, trả trọn gói 140.000 đồng mỗi người.';
  const fixed = { ...modelResult, pay_type: 'fixed', pay_vnd_per_person: 140000 };
  const fixedSuggestion = validatedSuggestion(fixed, inputFixed, catalogue, locations, day);
  assert.equal(fixedSuggestion.pay_type, 'fixed');
  assert.equal(fixedSuggestion.pay_vnd_per_person, 140000);
  assert.deepEqual(fixedSuggestion.missing, ['timing']);
});

test('AI contract leaves unknown facts blank even when a model invents an address, pay, schedule, headcount or requirement', () => {
  const hallucination = {
    ...modelResult, activity_code: 'nonexistent', area: 'Địa chỉ tự đặt',
    requirements: ['Mang đồng phục'], notes: ['Địa chỉ không có trong văn bản'],
  };
  const result = validatedSuggestion(hallucination, 'Cần người hỗ trợ tối nay.', catalogue, locations, day);
  assert.equal(result.activity_code, null);
  assert.equal(result.headcount, null);
  assert.equal(result.pay_vnd_per_person, null);
  assert.equal(result.address_alias, null);
  assert.equal(result.area, null);
  assert.deepEqual(result.slots, []);
  assert.deepEqual(result.slot_hints, [{ day, start: '', end: '' }]);
  assert.deepEqual(result.requirements, []);
  assert.deepEqual(result.notes, []);
  assert.equal(result.missing.length, 7);
  const partial = validatedSuggestion(modelResult, 'Tối nay cần 2 bạn phục vụ.', catalogue, locations, day);
  assert.deepEqual(new Set(partial.missing), new Set(['slots', 'timing', 'pay_type', 'pay_vnd_per_person', 'address_alias']));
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

const spokenExample = 'Tối nay tôi cần hai bạn phục vụ từ mười tám giờ đến hai mươi hai giờ, lương ba mươi lăm nghìn đồng một giờ.';

function edge({ configured = true, quota = true, modelStatus = 200, anonymous = false, settings = {}, activityCatalogue = catalogue } = {}) {
  const calls = [];
  const logs = [];
  const env = {
    SUPABASE_URL: 'https://supabase.example.invalid', SUPABASE_ANON_KEY: 'public-test-only',
    LAMTHEM_OPENAI_API_KEY: configured ? 'server-stub' : null,
    ...settings,
  };
  const handler = createRequestAssistHandler({
    env: key => env[key], now: () => now, log: record => logs.push(record),
    fetcher: async (url, params) => {
      calls.push({ url, params });
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner, is_anonymous: anonymous });
      if (url.endsWith('lamthem_recruitment_catalogue')) return Response.json({ owner, catalogue: activityCatalogue, locations });
      if (url.endsWith('lamthem_use_request_assist')) return Response.json(quota);
      if (url.endsWith('/audio/transcriptions')) return Response.json({ text: spokenExample, languages: [{ code: 'vi' }],
        usage: { type: 'duration', seconds: 8.25 } }, { status: modelStatus });
      if (url.endsWith('/v1/responses')) return Response.json({ status: 'completed', model: 'stub-model-version',
        usage: { input_tokens: 420, input_tokens_details: { cached_tokens: 32 },
          output_tokens: 150, output_tokens_details: { reasoning_tokens: 0 } },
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
  const payload = await result.json();
  assert.equal(payload.suggestion.pay_vnd_per_person, 35000);
  assert.equal(payload.suggestion.address_alias, locations[0].alias);
  assert.equal(payload.request_id, logs[0].request_id);
  assert.equal(calls.length, 4);
  const vendor = calls.at(-1);
  assert.match(vendor.url, /\/v1\/responses$/);
  const body = JSON.parse(vendor.params.body);
  assert.equal(body.store, false);
  assert.equal(body.model, 'gpt-6-luna');
  assert.deepEqual(body.reasoning, { effort: 'none' });
  assert.equal(body.text.format.strict, true);
  assert.doesNotMatch(vendor.params.body, /địa chỉ riêng 42|Nhà hàng của tôi|server-stub|isolated\.jwt\.mock/);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.equal(logs.length, 1);
  assert.deepEqual(Object.keys(logs[0]).sort(), ['cached_input_tokens', 'component', 'duration_ms', 'input_tokens', 'model', 'operation', 'outcome', 'output_tokens', 'reasoning_effort', 'reasoning_tokens', 'request_id', 'status']);
  assert.equal(logs[0].model, 'stub-model-version');
  assert.equal(logs[0].reasoning_effort, 'none');
  assert.equal(logs[0].input_tokens, 420);
  assert.equal(logs[0].output_tokens, 150);
  assert.equal(logs[0].cached_input_tokens, 32);
  assert.equal(logs[0].reasoning_tokens, 0);
  assert.equal(logs[0].status, 200);
});

test('the current catalogue synonyms reach the existing model and the usage source stays technical', async () => {
  const activityCatalogue = catalogue.map(activity => ({ ...activity, synonyms: ['Chạy bàn'] }));
  const { handler, calls, logs } = edge({ activityCatalogue });
  const response = await handler(edgeRequest({ owner, text: example, source: 'voice' }));
  assert.equal(response.status, 200);
  const provider = calls.find(call => call.url.endsWith('/v1/responses'));
  const prompt = JSON.parse(JSON.parse(provider.params.body).input);
  assert.deepEqual(prompt.catalogue[0].synonyms, ['Chạy bàn']);
  assert.ok(!Object.hasOwn(prompt, 'source'));
  assert.equal(logs[0].operation, 'parse_voice');
  assert.equal(JSON.parse(provider.params.body).model, 'gpt-6-luna');
});

test('the shared server secret is available only in the authorized project and yields to the dedicated secret', async () => {
  const production = 'https://eaoefvnpqymngiwiwuff.supabase.co/';
  const settings = { OPENAI_API_KEY: 'shared-stub' };
  for (const [configured, project, status, key] of [
    [false, production, 200, 'shared-stub'],
    [true, production, 200, 'server-stub'],
    [false, 'https://unrelated.example.invalid', 503, undefined],
  ]) {
    const { handler, calls, logs } = edge({ configured, settings: { ...settings, SUPABASE_URL: project } });
    const response = await handler(edgeRequest({ owner, text: example }));
    assert.equal(response.status, status);
    const upstream = calls.find(call => call.url.startsWith('https://api.openai.com/'));
    assert.equal(upstream?.params.headers.Authorization, key ? 'Bearer ' + key : undefined);
    assert.doesNotMatch(JSON.stringify(logs), /shared-stub|server-stub/);
  }
});

test('Edge returns a controlled response for missing vendor, vendor error, quota, scope and unauthenticated access', async () => {
  for (const [config, payload, headers, status, count] of [
    [{ configured: false }, { owner, text: example }, auth, 503, 0],
    [{ modelStatus: 503 }, { owner, text: example }, auth, 503, 4],
    [{ modelStatus: 429 }, { owner, text: example }, auth, 503, 4],
    [{ settings: { LAMTHEM_OPENAI_MODEL: 'different-model' } }, { owner, text: example }, auth, 503, 0],
    [{ settings: { LAMTHEM_OPENAI_REASONING_EFFORT: 'high' } }, { owner, text: example }, auth, 503, 0],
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

test('Edge dictation sends the Vietnamese hint to gpt-transcribe and preserves the transcript and usage', async () => {
  const { handler, calls, logs } = edge();
  const request = type => {
    const data = new FormData();
    data.set('owner', owner);
    data.set('file', new Blob(['isolated fake bytes'], { type }), 'recording');
    return new Request('https://edge.example.invalid', { method: 'POST', headers: auth, body: data });
  };
  assert.equal((await handler(request('image/png'))).status, 400);
  const result = await handler(request('audio/webm'));
  assert.equal(result.status, 200);
  const payload = await result.json();
  assert.equal(payload.text, spokenExample);
  const call = calls.at(-1);
  assert.equal(calls.filter(item => item.url.startsWith('https://api.openai.com/')).length, 1);
  assert.match(call.url, /\/audio\/transcriptions$/);
  assert.equal(call.params.body.get('model'), 'gpt-transcribe');
  assert.deepEqual(call.params.body.getAll('languages[]'), ['vi']);
  assert.equal(call.params.body.has('language'), false);
  assert.equal(call.params.body.has('stream'), false);
  assert.equal(logs[0].model, 'gpt-transcribe');
  assert.equal(logs[0].audio_seconds, 8.25);
  assert.equal(logs[0].request_id, payload.request_id);
  assert.equal(logs[0].input_tokens, undefined);
  assert.doesNotMatch(JSON.stringify(logs), /ba mươi lăm|server-stub/);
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

test('immediate requests keep the first slot today and may include later slots', () => {
  const nowAtMidnight = new Date('2026-12-15T17:00:00Z');
  const sameVietnamDay = recruitment();
  const tomorrow = recruitment({ slots: [{ ...slot, day: '2026-12-17' }] });
  const mixed = recruitment({ slots: [...tomorrow.slots, slot] });
  assert.deepEqual(validateRecruitment(sameVietnamDay, { confirm: true, now: nowAtMidnight }), {});
  for (const confirm of [true, false]) {
    assert.match(validateRecruitment(tomorrow, { confirm, now: nowAtMidnight }).timing, /Lên lịch trước/);
    assert.deepEqual(validateRecruitment(mixed, { confirm, now: nowAtMidnight }), {});
  }
  assert.deepEqual(validateRecruitment({ ...tomorrow, timing: 'planned' }, { confirm: true, now: nowAtMidnight }), {});
});

test('reference A keeps the exact hourly pay, totals and missing location', () => {
  const text = 'Tối nay tôi cần 2 bạn phục vụ từ 18h đến 22h, lương 35.000 đồng một giờ.';
  const result = validatedSuggestion(modelResult, text, catalogue, [], day);
  assert.equal(result.activity_code, 'restaurant_service');
  assert.equal(result.headcount, 2);
  assert.equal(result.pay_vnd_per_person, 35000);
  assert.equal(result.pay_type, 'hourly');
  assert.deepEqual(result.missing, ['timing', 'address_alias']);
  const slots = result.slots.map(({ start, end }) => civilSlot(start, end));
  assert.equal(recruitmentTotals(recruitment({ slots })).total, 280000n);
});

test('reference B preserves tomorrow for house cleaning without inventing headcount, hours, pay or address', () => {
  const catalogueB = [{ code: 'home_cleaning', label: 'Dọn dẹp nhà cửa' }];
  const result = validatedSuggestion({
    ...modelResult, activity_code: 'home_cleaning', requirements: ['Mang găng tay'], area: 'Nha Trang',
  }, 'Tôi cần người dọn nhà ngày mai.', catalogueB, [], day);
  assert.equal(result.activity_code, 'home_cleaning');
  assert.equal(result.timing, 'planned');
  assert.deepEqual(result.slot_hints, [{ day: '2026-12-17', start: '', end: '' }]);
  assert.equal(result.headcount, null);
  assert.equal(result.pay_vnd_per_person, null);
  assert.equal(result.area, null);
  assert.deepEqual(result.requirements, []);
  assert.equal(result.address_alias, null);
});

test('reference C calculates an eight-hour estimate while keeping both absent dates empty', () => {
  const text = 'Tôi cần 3 bạn phụ việc trong 2 ngày, mỗi ngày từ 8h đến 12h, lương 40.000 đồng một giờ.';
  const proposed = { ...modelResult, activity_code: null, slots: [], headcount: 3, pay_vnd_per_person: 40000 };
  const result = validatedSuggestion(proposed, text, catalogue, [], day);
  assert.equal(result.pay_type, 'hourly');
  assert.equal(result.pay_vnd_per_person, 40000);
  assert.equal(result.slot_hints.length, 2);
  assert.deepEqual(result.slot_hints, [{ day: '', start: '08:00', end: '12:00' }, { day: '', start: '08:00', end: '12:00' }]);
  assert.ok(result.missing.includes('slots'));
  const draft = recruitment({ headcount: '3', slots: result.slot_hints, pay_vnd_per_person: '40000', timing: 'planned' });
  assert.equal(recruitmentTotals(draft), null);
  assert.deepEqual(recruitmentTotals(draft, { estimate: true }), {
    minutes: 480, perPerson: 320000n, total: 960000n, hourlyEquivalent: 40000n, estimated: true,
  });
  assert.ok(validateRecruitment(draft, { confirm: true, now }).slots);
});

test('reference D uses the stated individual flat rate and three-hour estimate without generating a start time', () => {
  const text = 'Tôi cần 2 người phụ chuyển đồ trong 3 tiếng, trả 180.000 đồng mỗi người.';
  const proposed = { ...modelResult, activity_code: 'moving', slots: [], pay_type: 'fixed', pay_vnd_per_person: 180000 };
  const result = validatedSuggestion(proposed, text, [{ code: 'moving' }], [], day);
  assert.equal(result.pay_type, 'fixed');
  assert.equal(result.pay_vnd_per_person, 180000);
  assert.equal(result.duration_hint_minutes, 180);
  assert.deepEqual(result.slots, []);
  assert.deepEqual(result.slot_hints, []);
  const draft = {
    ...newRecruitment(text), headcount: '2', pay_type: 'fixed', pay_vnd_per_person: '180000',
    duration_hint_minutes: result.duration_hint_minutes,
  };
  assert.deepEqual(recruitmentTotals(draft, { estimate: true }), {
    minutes: 180, perPerson: 180000n, total: 360000n, hourlyEquivalent: 60000n, estimated: true,
  });
  assert.equal(recruitmentTotals({ ...draft, slots: [slot] }, { estimate: true }).hourlyEquivalent, 45000n);
});

test('grounded requirements, neighbourhood and provider redaction are kept separate', () => {
  const phrase = 'Cần 2 bạn phục vụ ở Nha Trang, yêu cầu mang áo trắng. Liên hệ alice@example.invalid ou 0912345678.';
  const proposed = { ...modelResult, area: 'Nha Trang', requirements: ['mang áo trắng', 'Có bằng lái'] };
  const result = validatedSuggestion(proposed, phrase, catalogue, locations, day);
  assert.deepEqual(result.requirements, ['mang áo trắng']);
  assert.equal(result.area, 'Nha Trang');
  const privateText = phrase + ' Địa chỉ: 42 Đường Riêng. Nhà hàng của tôi, 12.241523, 109.193937; số tài khoản: 717813123; mật khẩu là ví-dụ; mã OTP 313020.';
  assert.doesNotMatch(providerDescription(privateText, locations), /alice@example.invalid|0912345678|42 Đường Riêng|Nhà hàng của tôi|12\.241523|717813123|ví-dụ|313020/);
});

test('the contract leaves an unspecified weekend open and does not accept an invented instant job', () => {
  const proposed = { ...modelResult, timing: 'instant' };
  const weekend = validatedSuggestion(proposed, 'Cuối tuần tôi cần 2 bạn phục vụ từ 18h đến 22h.', catalogue, [], day);
  assert.deepEqual(weekend.slot_hints, [{ day: '', start: '18:00', end: '22:00' }]);
  assert.equal(weekend.timing, null);
  assert.ok(weekend.missing.includes('slots'));
  const today = validatedSuggestion(proposed, 'Tôi cần ngay 2 bạn phục vụ hôm nay.', catalogue, [], day);
  assert.equal(today.timing, 'instant');
  const tomorrow = validatedSuggestion(proposed, 'Tôi cần ngay 2 bạn phục vụ ngày mai.', catalogue, [], day);
  assert.equal(tomorrow.timing, 'planned');
  assert.throws(() => validatedSuggestion({ ...proposed, headcount: '2' }, example, catalogue, [], day), /MODEL_CONTRACT/);
});

test('raising the reasoning effort to low stays on the approved model and makes one request', async () => {
  const { handler, calls } = edge({ settings: { LAMTHEM_OPENAI_MODEL: 'gpt-6-luna', LAMTHEM_OPENAI_REASONING_EFFORT: 'low' } });
  assert.equal((await handler(edgeRequest({ owner, text: example }))).status, 200);
  const vendorCalls = calls.filter(call => call.url.startsWith('https://api.openai.com/'));
  assert.equal(vendorCalls.length, 1);
  assert.equal(JSON.parse(vendorCalls[0].params.body).model, 'gpt-6-luna');
  assert.deepEqual(JSON.parse(vendorCalls[0].params.body).reasoning, { effort: 'low' });
});

test('spoken Vietnamese headcount, weekday-relative hours and wages survive validation', () => {
  const suggestion = validatedSuggestion(modelResult, spokenExample, catalogue, [], day);
  assert.equal(suggestion.headcount, 2);
  assert.equal(suggestion.pay_type, 'hourly');
  assert.equal(suggestion.pay_vnd_per_person, 35000);
  assert.deepEqual(suggestion.slots, modelResult.slots);
  assert.deepEqual(suggestion.missing, ['timing', 'address_alias']);
});

test('a spoken individual flat rate and explicit evening hours are grounded in a Vietnamese relative date', () => {
  const source = 'Tối mốt cần hai người phụ chuyển đồ từ sáu giờ tối đến chín giờ tối, trả một trăm tám mươi nghìn đồng mỗi người.';
  const proposed = {
    ...modelResult, activity_code: 'moving', pay_type: 'fixed', pay_vnd_per_person: 180000,
    slots: [{ start: '2026-12-18T18:00:00+07:00', end: '2026-12-18T21:00:00+07:00' }],
  };
  const result = validatedSuggestion(proposed, source, [{ code: 'moving' }], [], day);
  assert.equal(result.headcount, 2);
  assert.equal(result.pay_vnd_per_person, 180000);
  assert.deepEqual(result.slots, proposed.slots);
});

test('ambiguous spoken wages, headcounts and partial time periods are not resolved by guessing', () => {
  const source = 'Tối nay cần hai hoặc ba bạn từ sáu giờ đến mười giờ tối, lương một trăm tám nghìn đồng mỗi giờ.';
  const ambiguous = validatedSuggestion({ ...modelResult, headcount: 3, pay_vnd_per_person: 180000 }, source, catalogue, [], day);
  assert.equal(ambiguous.headcount, null);
  assert.equal(ambiguous.pay_vnd_per_person, null);
  assert.deepEqual(ambiguous.slots, []);
  assert.deepEqual(ambiguous.slot_hints, [{ day, start: '', end: '' }]);
});
