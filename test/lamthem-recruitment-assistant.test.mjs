import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activitySuggestions, assistantStep, copyRecruitment, datesForPattern, draftFromNeed,
  hourAnswerTarget, needFromDraft, quickActivities, quickHours, standardHoursForDay } from '../lamthem/src/domain/recruitment-assistant.js';
import { newRecruitment, recruitmentTotals, validateRecruitment } from '../lamthem/src/domain/recruitment.js';
import { assistantActivityResults, renderAssistant, renderAssistantSummary } from '../lamthem/src/screens/recruitment-assistant.js';
import { createSavedNeedsRepository } from '../lamthem/src/services/saved-needs-repository.js';
import { createRecruitmentRepository } from '../lamthem/src/services/recruitment-repository.js';

const day = '2026-12-18';
const now = Date.parse(day + 'T10:00:00+07:00');
const catalogue = [{ code: 'restaurant_service', label: 'Phục vụ nhà hàng', category: 'Ăn uống', synonyms: ['Bưng bê'] }];
const metadata = { catalogue, locations: [{ alias: 'Quán của tôi', address: '12 Đường Thử', area: 'Nha Trang' }] };
const datedDraft = () => ({
  ...newRecruitment(), activity_code: 'restaurant_service', headcount: '2', timing: 'planned', slots: [{ day, start: '', end: '' }],
});
const completeDraft = () => ({
  ...datedDraft(), description: 'Phục vụ tối nay, không có yêu cầu.',
  slots: [{ day, start: '18:00', end: '22:00' }], pay_type: 'hourly', pay_vnd_per_person: '35000',
  address: '12 Đường Thử', area: 'Nha Trang', address_alias: 'Quán của tôi',
});
const next = (draft, options) => assistantStep(draft, catalogue, { now, ...options });

test('an incomplete draft keeps its selected date and asks for the hours first', () => {
  const draft = datedDraft();
  assert.equal(draft.activity_code, 'restaurant_service');
  assert.equal(draft.headcount, '2');
  assert.equal(draft.slots[0].day, day);
  assert.equal(draft.slots[0].start, '');
  assert.equal(next(draft), 'hours');
});

test('a complete request goes straight to its recap and calculates the budget locally', () => {
  const draft = completeDraft();
  assert.equal(next(draft), 'summary');
  assert.equal(draft.address, '12 Đường Thử');
  assert.equal(draft.timing, 'planned');
  assert.deepEqual(recruitmentTotals(draft), { minutes: 240, perPerson: 140000n, total: 280000n, hourlyEquivalent: 35000n });
});

test('a description stays editable text while selecting an activity, headcount and date', () => {
  const text = 'Cần 2 hoặc 3 người phục vụ cuối tuần, trả 35.000 đồng một giờ.';
  const draft = newRecruitment(text);
  assert.equal(next(draft), 'activity');
  assert.equal(next({ ...draft, activity_code: 'restaurant_service' }), 'people');
  assert.equal(next({ ...draft, activity_code: 'restaurant_service', headcount: '3' }), 'dates');
  assert.equal(draft.description, text);
  assert.deepEqual(activitySuggestions(catalogue, 'bung be'), catalogue);
  assert.equal(next({ ...draft, activity_code: 'removed' }), 'activity');
});

test('structured corrections retain the previously entered location, times and work details', () => {
  const accepted = completeDraft();
  const changed = { ...accepted, headcount: '3', pay_type: 'fixed', pay_vnd_per_person: '150000' };
  assert.equal(next(changed), 'summary');
  assert.equal(changed.address, accepted.address);
  assert.deepEqual(changed.slots, accepted.slots);
  assert.equal(recruitmentTotals(changed).total, 450000n);
  assert.equal(next(newRecruitment()), 'activity');
});

test('saved patterns preserve same-day slots, gaps and midnight without storing the old calendar', () => {
  const draft = completeDraft();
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
  const job = { ...completeDraft(),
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

test('saving a draft keeps the current answer visible', () => {
  const draft = datedDraft();
  draft.slots[0].start = '18:00';
  const value = { step: 'hours', draft, metadata, detail: true, notice: 'Đã lưu bản nháp.', back: [] };
  assert.match(renderAssistant(value, day), /name="start-0" value="18:00"/);
  assert.match(renderAssistant(value, day), /Đã lưu bản nháp\./);
});

test('the guided recruitment uses the catalogue and permits optional plain-text descriptions', () => {
  const value = { step: 'activity', draft: newRecruitment(), metadata, back: [] };
  const entry = renderAssistant(value, day);
  assert.match(entry, /Bạn cần người làm công việc gì\?/);
  assert.match(entry, /Tìm công việc khác/);
  assert.doesNotMatch(entry, /textarea|giọng nói|assistant-interpret/);
  const search = renderAssistant({ ...value, detail: true, activityQuery: 'bung be' }, day);
  assert.match(search, /Tìm trong danh mục/);
  assert.match(search, /data-value="restaurant_service"/);
  assert.doesNotMatch(search, /assistant-interpret|data-recruitment-action="voice"/);
  const requirements = renderAssistant({ ...value, step: 'requirements', detail: true }, day);
  assert.match(requirements, /name="requirements"/);
  assert.match(requirements, /name="notes"/);
  assert.doesNotMatch(requirements, /data-recruitment-action="voice"/);
  const draft = { ...completeDraft(), description: '<b>Vui lòng đến sớm</b>' };
  const summary = renderAssistantSummary({ ...value, draft, radius: 5000 });
  assert.match(summary, /data-field="description"/);
  assert.match(summary, /&lt;b&gt;Vui lòng đến sớm&lt;\/b&gt;/);
  assert.doesNotMatch(summary, /<b>Vui lòng/);
  const description = renderAssistant({ ...value, draft, step: 'description', editing: true }, day);
  assert.match(description, /name="description"/);
  assert.match(description, /type="submit">Cập nhật/);
});

test('the recruitment repository exposes structured Supabase operations only', async () => {
  const calls = [];
  const owner = 'requester-a';
  const repo = createRecruitmentRepository({
    rpc(name, fields) {
      calls.push({ name, fields });
      return { data: { owner } };
    },
  });
  assert.equal(repo.parse, undefined);
  assert.equal(repo.transcribe, undefined);
  await repo.catalogue(owner);
  await repo.save(owner, completeDraft(), 'request-key', true);
  assert.deepEqual(calls.map(call => call.name), ['lamthem_recruitment_catalogue', 'lamthem_save_recruitment']);
  assert.equal(calls[1].fields.p_input.description, completeDraft().description);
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

test('catalogue search groups whole categories in their original order and keeps the existing filter', () => {
  const item = (code, label, category, category_code, synonyms) => ({ code, label, category, category_code, synonyms });
  const catalogue = [
    item('restaurant_service', 'Phục vụ nhà hàng', 'Nhà hàng', 'food', ['Bưng bê']),
    item('reception', 'Lễ tân', 'Khách sạn', 'hotel'),
    item('kitchen_help', 'Phụ bếp', 'Nhà hàng', 'food'),
    item('home_cleaning', 'Dọn dẹp nhà cửa', 'Dịch vụ tại nhà', 'home'),
    item('loading', 'Bốc xếp hàng hóa', 'Bốc xếp', 'handling'),
    item('sales', 'Bán hàng', 'Bán hàng', 'shop'),
  ];
  const render = options => assistantActivityResults({ metadata: { catalogue }, ...options });
  const first = render();
  const headings = markup => Array.from(markup.matchAll(/<h4>([^<]+)<\/h4>/g), match => match[1]);
  assert.deepEqual(headings(first), ['Nhà hàng', 'Khách sạn', 'Dịch vụ tại nhà', 'Bốc xếp']);
  assert.match(first, /<h4>Nhà hàng<\/h4>.*data-value="restaurant_service".*data-value="kitchen_help".*<h4>Khách sạn<\/h4>/);
  assert.match(first, /assistant-more-activities/);
  const expanded = render({ activityPages: 2 });
  assert.deepEqual(headings(expanded), [...headings(first), 'Bán hàng']);
  assert.doesNotMatch(expanded, /assistant-more-activities/);

  const filtered = render({ activityQuery: 'khach san' });
  assert.deepEqual(headings(filtered), ['Khách sạn']);
  assert.match(filtered, /data-value="reception"/);
  assert.doesNotMatch(filtered, /Nhà hàng|assistant-more-activities/);
  assert.match(render({ activityQuery: 'bung be' }), /data-value="restaurant_service"/);
  assert.match(render({ activityQuery: 'khong co viec nay' }), /role="status">Không tìm thấy hoạt động\. Hãy thử từ khóa ngắn hơn\./);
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

test('the three standard hours always cover five paid hours at either pay mode', () => {
  const choices = standardHoursForDay('2026-12-19', now);
  assert.deepEqual(choices.map(({ period, start, end, state }) => [period, start, end, state]), [
    ['morning', '07:00', '12:00', 'available'],
    ['afternoon', '12:00', '17:00', 'available'],
    ['evening', '17:00', '22:00', 'available'],
  ]);
  for (const { start, end } of choices) {
    const slots = [{ day: '2026-12-19', start, end }];
    const draft = { ...newRecruitment(), headcount: '2', pay_type: 'hourly', pay_vnd_per_person: '35000', slots };
    assert.deepEqual(recruitmentTotals(draft),
      { minutes: 300, perPerson: 175000n, total: 350000n, hourlyEquivalent: 35000n });
    const fixed = recruitmentTotals({ ...draft, pay_type: 'fixed', pay_vnd_per_person: '140000' });
    assert.equal(fixed.total, 280000n);
  }
});

test('standard hours disable immediately at their Vietnamese start time, then show as past', () => {
  const states = time => standardHoursForDay(day, Date.parse(day + 'T' + time + '+07:00')).map(item => item.state);
  assert.deepEqual(states('06:59:59'), ['available', 'available', 'available']);
  assert.deepEqual(states('07:00:00'), ['started', 'available', 'available']);
  assert.deepEqual(states('12:00:00'), ['past', 'started', 'available']);
  assert.deepEqual(states('17:00:00'), ['past', 'past', 'started']);
  assert.deepEqual(states('22:00:00'), ['past', 'past', 'past']);
  assert.equal(standardHoursForDay(day, now)[0].refreshAt, Date.parse(day + 'T12:00:00+07:00'));
});

test('the hour step always shows the fixed cards and moves history under custom hours', () => {
  const draft = { ...newRecruitment(), activity_code: 'restaurant_service',
    slots: [{ day: '2099-12-19', start: '', end: '' }] };
  const value = { step: 'hours', draft, metadata, back: [], suggestions:
    { usual_hours: { restaurant_service: [{ start: '18:30', end: '21:00' }] } } };
  const plain = renderAssistant({ ...value, suggestions: {} }, day);
  assert.equal(renderAssistant(value, day), plain);
  for (const label of ['Buổi sáng', 'Buổi chiều', 'Buổi tối', 'Chọn giờ khác hoặc thêm ngày']) assert.ok(plain.includes(label));
  assert.equal((plain.match(/data-field="standard-hours"/g) ?? []).length, 3);
  assert.doesNotMatch(plain, /name="start-0"|type="submit"/);
  const custom = renderAssistant({ ...value, detail: true }, day);
  assert.match(custom, /18:30 – 21:00/);
  assert.match(custom, /name="start-0"/);
  assert.match(custom, /Thêm khung giờ/);
});

test('quick selection targets the incomplete slot and accepts relative template dates', t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const draft = { ...newRecruitment(), slots: [
    { day: '2026-12-19', start: '18:15', end: '22:15' },
    { day: '2026-12-21', start: '', end: '' },
  ] };
  const target = hourAnswerTarget(draft, { now });
  assert.equal(target.index, 1);
  assert.equal(draft.slots[target.index].day, '2026-12-21');
  const editor = { step: 'hours', draft, metadata, back: [] };
  assert.match(renderAssistant(editor, day), /Khung giờ 2/);
  assert.equal((renderAssistant(editor, day).match(/data-hour-index="1"/g) ?? []).length, 3);

  const template = draftFromNeed(needFromDraft(completeDraft(), 5000, null), { edit: true });
  const relative = hourAnswerTarget(template, { template: true, now });
  assert.ok(standardHoursForDay(template.slots[relative.index].day, relative.now).every(block => block.state === 'available'));
});
