import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderMatching } from '../lamthem/src/screens/recruitment-matching.js';
import { createMatchingRepository } from '../lamthem/src/services/matching-repository.js';

const candidate = {
  id: 'a'.repeat(64), name: 'Nguyễn <Minh>', avatar: 'https://lh3.googleusercontent.com/avatar-test',
  rating: null, review_count: 0, distance_m: 1500, favorite: true,
};
const info = {
  ...candidate, completed_count: 0, selectable: true,
  activities: [{ category: 'food', label: 'Phục vụ nhà hàng' }, { category: 'office', label: 'Nhập dữ liệu', experience: '2 năm' }],
  phone: 'private-phone', address: 'private-address', unpaid: 'private-amount', review: 'private-review',
};
const state = {
  activity: 'Phục vụ nhà hàng', request: { headcount: '1', slots: [] }, mode: 'manual',
  selected: new Set(), invited: new Set(), radius: '10000', expand: false,
  result: { status: 'ok', mode: 'manual', eligible_count: 1, remaining: 1, candidates: [candidate],
    unverified: {}, page: 1, pages: 1, activity: 'Phục vụ nhà hàng' },
};

test('a matching result opens the portrait, name and profile action together with independent controls', () => {
  const markup = renderMatching(state);
  const link = markup.match(/<button[^>]*data-match-action="profile"[\s\S]*?<\/button>/)?.[0];
  assert.ok(link);
  assert.match(link, /Nguyễn &lt;Minh&gt;/);
  assert.match(link, /Xem hồ sơ/);
  assert.match(link, /googleusercontent/);
  assert.doesNotMatch(link, /data-match-candidate|data-match-action="favorite"/);
  assert.match(markup, /data-match-candidate/);
  assert.match(markup, /data-match-action="favorite"/);
});

test('detail displays published matching facts and omits fields absent from the projection', () => {
  const profile = { candidate, status: 'ready', info };
  const markup = renderMatching({ ...state, profile });
  assert.match(markup, /Mới/);
  assert.match(markup, /Công việc đã hoàn thành<\/dt><dd>0/);
  assert.match(markup, /Đường chim bay khoảng 1,5 km/);
  assert.match(markup, /Phù hợp với yêu cầu này/);
  assert.match(markup, /Nhập dữ liệu/);
  assert.match(markup, /Kinh nghiệm: 2 năm/);
  assert.match(markup, /Chọn người này/);
  assert.doesNotMatch(markup, /Giới thiệu|private-|<Minh>|match-rating|send-wave|preview-wave/);
  const rated = { ...info, rating: 4.5, review_count: 2, activities: [] };
  const checked = renderMatching({ ...state, selected: new Set([candidate.id]), profile: { ...profile, info: rated } });
  assert.match(checked, /4,5<\/strong> · 2 đánh giá/);
  assert.match(checked, /Bỏ chọn người này/);
  assert.doesNotMatch(checked, /Hoạt động đã khai báo|Kinh nghiệm|Mới/);
});

test('an unavailable or automatic-mode candidate does not render a selection action', () => {
  const unavailable = renderMatching({ ...state, profile: { candidate, status: 'unavailable' } });
  assert.match(unavailable, /không còn phù hợp/);
  assert.doesNotMatch(unavailable, /data-match-action="select-profile"|googleusercontent/);
  const auto = renderMatching({ ...state, mode: 'auto', profile: { candidate, status: 'ready', info: { ...info, selectable: false } } });
  assert.match(auto, /data-match-action="back-profile"/);
  assert.doesNotMatch(auto, /data-match-action="select-profile"/);
});

test('profile repository sends job-scoped criteria and rejects an unrelated response', async () => {
  const calls = [];
  let data = { owner: 'employer', status: 'ok', profile: info };
  const repository = createMatchingRepository({ rpc: async (...args) => { calls.push(args); return { data }; } });
  assert.equal(await repository.profile('employer', 'job', candidate.id, state), info);
  assert.deepEqual(calls[0], ['lamthem_match_worker_profile', {
    p_owner: 'employer', p_job_id: 'job', p_candidate: candidate.id, p_mode: 'manual', p_radius: '10000', p_expand: false,
  }]);
  data = { ...data, profile: { ...info, id: 'unrelated' } };
  await assert.rejects(repository.profile('employer', 'job', candidate.id, state), /INVALID_MATCH_PROFILE/);
  data = { owner: 'employer', status: 'unavailable' };
  assert.equal(await repository.profile('employer', 'job', candidate.id, state), null);
  data.owner = 'someone else';
  await assert.rejects(repository.profile('employer', 'job', candidate.id, state), /INVALID_MATCH_OWNER/);
});

test('matching cards and the worker profile use the same portrait key', () => {
  const marker = 'data-match-photo="' + candidate.id + '"';
  assert.ok(renderMatching(state).includes(marker));
  assert.ok(renderMatching({ ...state, profile: { candidate, info, status: 'ready' } }).includes(marker));
  assert.ok(!renderMatching({ ...state, profile: { candidate, status: 'unavailable' } }).includes(marker));
});

test('photos returned by the matching relay must belong to the current result', async () => {
  const form = new FormData();
  const photo = new Blob(['image'], { type: 'image/jpeg' });
  const invalid = 'b'.repeat(64);
  form.set('owner', 'employer');
  form.set(candidate.id, photo, 'photo.jpg');
  form.set(invalid, new Blob(['not a photo'], { type: 'text/html' }), 'file.html');
  form.set('c'.repeat(64), photo, 'photo.jpg');
  const signal = new AbortController().signal;
  const calls = [];
  const repository = createMatchingRepository({ functions: { invoke: async (...args) => {
    calls.push(args);
    return { data: form };
  } } });
  const list = await repository.photos('employer', 'job', state, [candidate.id, invalid], signal);
  assert.deepEqual([...list.keys()], [candidate.id]);
  assert.equal(await list.get(candidate.id).text(), 'image');
  assert.deepEqual(calls[0], ['lamthem-match-workers', {
    body: { owner: 'employer', job: 'job', mode: 'manual', radius: '10000', expand: false, photo_ids: [candidate.id, invalid] },
    signal, timeout: 10000,
  }]);
  form.set('owner', 'unrelated');
  await assert.rejects(repository.photos('employer', 'job', state, [candidate.id], signal), /INVALID_MATCH_PHOTOS/);
});
