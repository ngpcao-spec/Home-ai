import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySuggestions, assistantStep, copyRecruitment, datesForPattern, draftFromNeed,
  mergeRecruitmentSuggestion, needFromDraft, quickActivities, quickHours } from '../lamthem/src/domain/recruitment-assistant.js';
import { newRecruitment, recruitmentTotals, validateRecruitment } from '../lamthem/src/domain/recruitment.js';
import { renderAssistant } from '../lamthem/src/screens/recruitment-assistant.js';
import { createSavedNeedsRepository } from '../lamthem/src/services/saved-needs-repository.js';
import { validatedSuggestion } from '../supabase/functions/lamthem-parse-request/contract.js';

const day = '2026-12-18';
const now = Date.parse(day + 'T10:00:00+07:00');
const catalogue = [{ code: 'restaurant_service', label: 'Phục vụ nhà hàng', category: 'Ăn uống', synonyms: ['Bưng bê'] }];
const metadata = { catalogue, locations: [{ alias: 'Quán của tôi', address: '12 Đường Thử', area: 'Nha Trang' }] };
const model = { activity_code: 'restaurant_service', headcount: 2, timing: null, slots: [],
  pay_type: null, pay_vnd_per_person: null, area: null, requirements: [], notes: [], missing: [] };
const complete = 'Tôi cần 2 bạn phục vụ tối nay từ 18h đến 22h, trả 35.000 đồng một giờ, địa chỉ: 12 Đường Thử, không có yêu cầu.';
const parseAt = (text, response = model) => mergeRecruitmentSuggestion(newRecruitment(text),
  validatedSuggestion(response, text, catalogue, metadata.locations, day), metadata, day);
const next = (draft, options) => assistantStep(draft, catalogue, { now, ...options });

test('an incomplete Vietnamese request keeps its known date and asks for the hours first', () => {
  const draft = parseAt('Tôi cần 2 bạn phục vụ tối nay.');
  assert.equal(draft.activity_code, 'restaurant_service');
  assert.equal(draft.headcount, '2');
  assert.equal(draft.slots[0].day, day);
  assert.equal(draft.slots[0].start, '');
  assert.equal(next(draft), 'hours');
});

test('a complete request goes straight to its recap and calculates the budget locally', () => {
  const draft = parseAt(complete, { ...model, pay_type: 'hourly', pay_vnd_per_person: 35000 });
  assert.equal(next(draft), 'summary');
  assert.equal(draft.address, '12 Đường Thử');
  assert.equal(draft.timing, 'planned');
  assert.deepEqual(recruitmentTotals(draft), { minutes: 240, perPerson: 140000n, total: 280000n, hourlyEquivalent: 35000n });
});

test('ambiguous alternatives and unsupported activities remain questions', () => {
  const text = 'Cần 2 hoặc 3 người phục vụ cuối tuần, trả 35.000 đồng một giờ.';
  const draft = parseAt(text, { ...model, pay_type: 'hourly', pay_vnd_per_person: 35000 });
  assert.equal(next(draft), 'people');
  assert.equal(next({ ...draft, headcount: '3' }), 'dates');
  assert.deepEqual(activitySuggestions(catalogue, 'bung be'), catalogue);
  assert.equal(next({ ...draft, activity_code: 'removed' }), 'activity');
});

test('structured corrections retain the previously entered location, times and work details', () => {
  const accepted = parseAt(complete, { ...model, pay_type: 'hourly', pay_vnd_per_person: 35000 });
  const changed = { ...accepted, headcount: '3', pay_type: 'fixed', pay_vnd_per_person: '150000' };
  assert.equal(next(changed), 'summary');
  assert.equal(changed.address, accepted.address);
  assert.deepEqual(changed.slots, accepted.slots);
  assert.equal(recruitmentTotals(changed).total, 450000n);
  assert.equal(next(newRecruitment()), 'activity');
});

test('saved patterns preserve same-day slots, gaps and midnight without storing the old calendar', () => {
  const draft = parseAt(complete, { ...model, pay_type: 'hourly', pay_vnd_per_person: 35000 });
  draft.slots.push({ day, start: '23:00', end: '00:00' }, { day: '2026-12-20', start: '07:00', end: '09:00' });
  const template = needFromDraft(draft, 3000, null);
  assert.deepEqual(template.pattern.map(slot => slot.day_offset), [0, 0, 2]);
  assert.doesNotMatch(JSON.stringify(template), /2026-12|tối nay/);
  const copy = draftFromNeed(template);
  assert.notEqual(copy.id, draft.id);
  assert.equal(next(copy, { requirementsAnswered: true }), 'dates');
  copy.slots = datesForPattern(template.pattern, '2026-12-25');
  assert.equal(next(copy, { requirementsAnswered: true }), 'summary');
  assert.equal(recruitmentTotals(copy).minutes, 420);
  assert.deepEqual(template.pattern.map(slot => slot.day_offset), [0, 0, 2]);
  assert.deepEqual(validateRecruitment({ ...copy, description: 'Phục vụ' }, { confirm: true, now }), {});
});

test('recruiting again preserves business inputs but starts without dates or old references', () => {
  const job = { ...parseAt(complete, { ...model, pay_type: 'hourly', pay_vnd_per_person: 35000 }),
    state: 'confirmed', revision: 8, invitations: ['secret'], notes: 'Đến cửa chính' };
  const { draft, pattern } = copyRecruitment(job);
  assert.notEqual(draft.id, job.id);
  assert.equal(draft.revision, 0);
  assert.equal(draft.state, 'draft');
  assert.equal(draft.slots[0].day, '');
  assert.equal(draft.notes, 'Đến cửa chính');
  assert.equal(draft.invitations, undefined);
  assert.deepEqual(datesForPattern(pattern, '2026-12-19'), [{ day: '2026-12-19', start: '18:00', end: '22:00' }]);
});

test('saved needs use a dedicated repository and reject responses from another account', async () => {
  const calls = [];
  const client = { rpc(name, body) {
    calls.push({ name, body });
    return { data: { owner: 'a', items: [] } };
  } };
  const repository = createSavedNeedsRepository(client);
  await repository.list('a');
  await repository.save('a', { id: 'retry-id', revision: 0, name: 'Phục vụ', template: {} });
  await assert.rejects(repository.list('b'), /saved need owner/);
  assert.deepEqual(calls.map(call => call.name), ['lamthem_list_saved_needs', 'lamthem_save_need', 'lamthem_list_saved_needs']);
  assert.equal(calls[1].body.p_id, 'retry-id');
});

test('saving a draft keeps the current answer visible and reserves the spinner for analysis', () => {
  const draft = parseAt('Tôi cần 2 bạn phục vụ tối nay.');
  draft.slots[0].start = '18:00';
  const value = { step: 'hours', draft, metadata, busy: true, analysis: null, notice: 'Đã lưu bản nháp.', back: [] };
  assert.match(renderAssistant(value, day), /name="start-0" value="18:00"/);
  assert.match(renderAssistant(value, day), /Đã lưu bản nháp\./);
  assert.doesNotMatch(renderAssistant(value, day), /Đang đọc mô tả/);
  assert.match(renderAssistant({ ...value, analysis: Symbol() }, day), /Đang đọc mô tả/);
});

test('six curated catalogue choices distinguish real popularity, habits and defaults', () => {
  const choices = ['restaurant_service', 'barista', 'kitchen_help', 'home_cleaning', 'loading', 'sales', 'reception']
    .map(code => ({ code, label: code }));
  assert.deepEqual(quickActivities(choices).map(({ code, source }) => [code, source]),
    choices.slice(0, 6).map(({ code }) => [code, 'initial']));
  const mixed = quickActivities(choices, {
    habits: ['reception', 'barista', 'missing'], popular: ['barista', 'sales', 'missing'],
    defaults: ['barista', 'loading', 'restaurant_service', 'kitchen_help', 'home_cleaning', 'sales'],
  });
  assert.deepEqual(mixed.map(({ code, source }) => [code, source]), [
    ['reception','habit'], ['barista','habit'], ['sales','popular'],
    ['loading','initial'], ['restaurant_service','initial'], ['kitchen_help','initial'],
  ]);
  const screen = renderAssistant({ step: 'activity', draft: newRecruitment(), metadata: { catalogue: choices, locations: [] }, back: [] }, day);
  assert.equal((screen.match(/data-field="activity_code"/g) ?? []).length, 6);
  assert.match(screen, /Tìm công việc khác/);
  assert.doesNotMatch(screen, /<select|type="submit"|type="search"|Phân tích mô tả/);
});

test('quick hours keep a recognized start, avoid past options and preserve multi-day schedules', () => {
  const draft = { ...newRecruitment(), activity_code: 'restaurant_service', timing: 'planned',
    slots: [{ day, start: '18:00', end: '' }] };
  const suggestions = {
    usual_hours: { restaurant_service: [{ start: '18:00', end: '22:00' }] },
    hours: { restaurant_service: [{ start: '08:00', end: '12:00' }, { start: '16:00', end: '19:00' },
      { start: '18:00', end: '00:00' }, { start: '18:00', end: '22:00' }] },
  };
  assert.deepEqual(quickHours(draft, suggestions, { now }), [
    { start: '18:00', end: '22:00', source: 'habit' },
    { start: '18:00', end: '00:00', source: 'popular' },
  ]);
  assert.deepEqual(quickHours({ ...draft, slots: [...draft.slots, { day: '2026-12-19', start: '16:00', end: '20:00' }] },
    suggestions, { now }), []);
  const exactDuration = quickHours({ ...draft, duration_hint_minutes: 240 }, suggestions, { now });
  assert.deepEqual(exactDuration, [{ start: '18:00', end: '22:00', source: 'habit' }]);
  const editing = quickHours(draft, suggestions, { now, editing: true });
  assert.ok(editing.some(slot => slot.start === '16:00'));
  assert.ok(!editing.some(slot => slot.start === '08:00'));
});

test('payment choices use prior rates and keep a known payment unit when asking for the amount', () => {
  const value = { step: 'pay', draft: { ...newRecruitment(), pay_type: 'hourly' }, metadata, back: [],
    suggestions: { rates: [{ type: 'hourly', amount: '35000' }, { type: 'fixed', amount: '160000' }] } };
  const suggested = renderAssistant(value, day);
  assert.match(suggested, /data-value="hourly\/35000"/);
  assert.doesNotMatch(suggested, /160000|type="submit"/);
  const manual = renderAssistant({ ...value, detail: true }, day);
  assert.match(manual, /Số tiền mỗi giờ/);
  assert.match(manual, /Đổi cách tính/);
  assert.match(manual, /name="pay_type" value="hourly"/);
});
