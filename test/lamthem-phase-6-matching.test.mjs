import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { automaticSelection, decideWorkers, pageSize } from '../supabase/functions/lamthem-match-workers/matching.js';
import { createMatchingHandler } from '../supabase/functions/lamthem-match-workers/handler.js';
import { accountFavorites } from '../lamthem/src/screens/account.js';
import { renderMatching } from '../lamthem/src/screens/recruitment-matching.js';
import { createMatchingRepository } from '../lamthem/src/services/matching-repository.js';

const worker = (id, rating) => ({
  id, rating, name: id, avatar: null, review_count: rating === null ? 0 : 10, distance_m: 1500, favorite: false,
});
const snapshot = (candidates, mode = 'manual', remaining = 2, counts = {}) => ({
  status: 'ok', activity: 'Phục vụ nhà hàng', mode, remaining, candidates, sql_ms: 12,
  counts: { activity: candidates.length, pay: candidates.length, schedule: candidates.length, conflicts: candidates.length,
    radius: candidates.length, requirements: candidates.length, unknown_location: 0, requirements_unknown: 0, ...counts },
});
const calc = (source, extra) => decideWorkers(source, { page: 1, expanded: false, ...extra });

test('automatic selection keeps the ranked order and reserves one existing place for a newcomer', () => {
  const crew = [worker('first',4.9),worker('second',4.9),worker('third',4.8),worker('fourth',4.7),
    worker('fifth',4.6),worker('newcomer',null),worker('other-new',null)];
  assert.deepEqual(automaticSelection(crew, 2).map(item => item.id), ['first','second','third','newcomer']);
  assert.equal(automaticSelection(crew.slice(0, 3), 2).length, 3);
  assert.deepEqual(automaticSelection(crew, 0), []);
});

test('matching preserves SQL eligibility and classification without any transport dependency', async () => {
  const source = snapshot([worker('selected',4.9),worker('new',null)],'auto',1,{ unknown_location:2 });
  const { result } = calc(source);
  assert.deepEqual(result.candidates.map(item => [item.id,item.planned_selection]),[['selected',true],['new',true]]);
  assert.deepEqual(result.unverified,{ locations:2, requirements:0 });
  assert.deepEqual(Object.keys(result.candidates[0]),[
    'id','name','avatar','rating','review_count','distance_m','favorite','planned_selection',
  ]);
  const entry = await readFile(new URL('../supabase/functions/lamthem-match-workers/index.ts',import.meta.url),'utf8');
  assert.doesNotMatch(entry,/routing|amazon|openai|LAMTHEM_MATCH_ROUTE/i);
});

test('favorite mode reports insufficiency and pagination returns only cards needed by the browser', () => {
  const { result } = calc(snapshot([worker('favorite',null)], 'favorites'));
  assert.equal(result.needs_expansion,true);
  const { result:expanded } = calc(snapshot([worker('favorite',null)],'favorites'),{expanded:true});
  assert.equal(expanded.needs_expansion,false);
  const source = Array.from({length:pageSize+1},(_,index)=>worker(String(index),4.4));
  const { result:page } = calc(snapshot(source),{page:2});
  assert.deepEqual(page.candidates.map(candidate=>candidate.id),[String(pageSize)]);
  assert.equal(page.eligible_count,pageSize+1);
});

const publicOrigin = 'https://ngpcao-spec.github.io';
const owner = '2c6fe808-5b1a-43bb-a22a-212c0f95c205';
const job = '2ee0b7b8-e070-4d98-8bc1-4d5e6c765764';
const other = 'af3f4528-e49a-43c3-b03a-02bf786cb825';
const query = { owner, job, radius:'5000', mode:'manual', expand:false, page:1 };
function call(handler, input = query, extra = {}) {
  return handler(new Request('https://example.invalid/',{
    method:'POST', headers:{Origin:publicOrigin,Authorization:'Bearer fixture.jwt','Content-Type':'application/json',...extra},
    body:JSON.stringify(input),
  }));
}

test('matching Edge authenticates before one server-only RPC and keeps its payload and logs private', async () => {
  const queries = [];
  const logs = [];
  const handler = createMatchingHandler({ env: key => ({
    SUPABASE_URL:'https://supabase-local.invalid',SUPABASE_ANON_KEY:'public-fixture',SUPABASE_SERVICE_ROLE_KEY:'server-fixture',
  })[key], log: event => logs.push(event), fetcher: async (url, init) => {
    queries.push(url);
    if (url.endsWith('/auth/v1/user')) {
      if (init.headers.Authorization !== 'Bearer fixture.jwt') return new Response('', {status:401});
      return Response.json({ id: owner });
    }
    assert.ok(url.endsWith('/lamthem_match_snapshot'));
    assert.equal(init.headers.Authorization,'Bearer server-fixture');
    const input = JSON.parse(init.body);
    assert.equal(input.p_actor,owner);
    assert.equal(input.p_expand_favorites,false);
    assert.equal(Object.hasOwn(input,'p_favorites_ready'),false);
    if (input.p_job_id !== job) return Response.json({code:'42501'},{status:403});
    const candidate = { ...worker('Only display fields',4.9), phone:'not-for-browser', address:'private-address', calendar:'private-shifts', longitude:109.193 };
    return Response.json(snapshot([candidate,worker('follows-geography',4.8)],'manual',2,{unknown_location:1}));
  } });
  assert.equal((await call(handler,query,{Authorization:'Bearer invalid.jwt'})).status,401);
  assert.equal((await call(handler,{...query,owner:other})).status,403);
  assert.equal((await call(handler,{...query,job:other})).status,404);
  assert.equal((await call(handler,{...query,radius:'9223372036854775807'})).status,400);
  queries.length=0;
  const response = await call(handler);
  assert.equal(response.status,200);
  const value = await response.json();
  assert.equal(value.result.eligible_count,2);
  assert.deepEqual(value.result.unverified,{locations:1,requirements:0});
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(queries,[
    'https://supabase-local.invalid/auth/v1/user','https://supabase-local.invalid/rest/v1/rpc/lamthem_match_snapshot',
  ]);
  assert.equal(logs[0].sql_queries,1);
  assert.doesNotMatch(JSON.stringify([value,logs]),/server-fixture|private-address|private-shifts|not-for-browser|109\.193|eta_seconds/);
});

test('matching view distinguishes a newcomer, incomplete results and explicit favorites expansion', () => {
  const found = calc(snapshot([worker('<bad>',null)],'favorites',2,{ unknown_location:1, radius:2, requirements_unknown:1 }));
  const state = { activity:'Phục vụ nhà hàng', request:{ headcount:'2', slots:[], address:'Địa chỉ riêng' },
    mode:'favorites', radius:'5000', result:found.result, selected:new Set(), expand:false };
  const markup = renderMatching(state);
  assert.match(markup,/Mới/);
  assert.match(markup,/Đường chim bay khoảng 1,5 km/);
  assert.match(markup,/Cần xác nhận yêu cầu bắt buộc/);
  assert.match(markup,/Tìm ngoài danh sách yêu thích/);
  assert.match(markup,/&lt;bad&gt;/);
  assert.match(markup,/aria-pressed="false" aria-label="Thêm vào yêu thích &lt;bad&gt;"/);
  assert.doesNotMatch(markup,/Địa chỉ riêng|<bad>|Gửi lời mời/);
  const noCandidates = { ...found.result, eligible_count:0, candidates:[] };
  assert.match(renderMatching({ ...state, result:noCandidates }),/Chưa xác nhận được người/);
  assert.match(renderMatching({ ...state, result:{ ...noCandidates, unverified:{} } }),/Chưa tìm được người/);
  const closeCandidate = { ...found.result, candidates: [{ ...found.result.candidates[0], distance_m: 0, eta_seconds: 240, favorite: true }] };
  const closeMarkup = renderMatching({ ...state, result: closeCandidate });
  assert.match(closeMarkup,/Đường chim bay dưới 0,5 km/);
  assert.match(closeMarkup,/aria-pressed="true" aria-label="Bỏ yêu thích &lt;bad&gt;"/);
  assert.doesNotMatch(closeMarkup,/Đi đường khoảng|4 phút|mốc khởi hành/);
  assert.match(markup,/chưa đủ thông tin vị trí để xác định khoảng cách/);
});

test('favorites use authenticated, owner-checked RPCs and render escaped controls', async () => {
  const favorite = { id: 'a'.repeat(64), name: 'Ân <svg>' };
  const calls = [];
  const repository = createMatchingRepository({ async rpc(name, input) {
    calls.push([name,input]);
    return { data: { owner, items: [favorite], favorite: input.p_favorite }, error: null };
  } });
  assert.deepEqual((await repository.favorites(owner)).items,[favorite]);
  await repository.setFavorite(owner,job,favorite.id,true);
  await repository.setFavorite(owner,null,favorite.id,false);
  assert.deepEqual(calls,[
    ['lamthem_match_favorites',{p_owner:owner}],
    ['lamthem_set_match_favorite',{p_owner:owner,p_job_id:job,p_candidate:favorite.id,p_favorite:true}],
    ['lamthem_set_match_favorite',{p_owner:owner,p_job_id:null,p_candidate:favorite.id,p_favorite:false}],
  ]);
  await assert.rejects(repository.favorites(other),/INVALID_MATCH_OWNER/);
  assert.match(accountFavorites([favorite]),/Bỏ yêu thích Ân &lt;svg&gt;/);
  assert.doesNotMatch(accountFavorites([favorite]),/<svg>/);
  assert.match(accountFavorites([]),/Chưa có người yêu thích/);
});

test('matching photos reuse authenticated job eligibility and keep object names out of the response', async () => {
  const first = 'a'.repeat(64);
  const second = 'b'.repeat(64);
  const filePath = other + '/photo.jpg';
  const queries = [];
  const handler = createMatchingHandler({
    env: name => ({
      SUPABASE_URL: 'https://supabase-local.invalid',
      SUPABASE_ANON_KEY: 'public-fixture',
      SUPABASE_SERVICE_ROLE_KEY: 'server-fixture',
    })[name],
    fetcher: async (url, init) => {
      queries.push(url);
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner });
      if (url.endsWith('/lamthem_match_photo_sources')) {
        const body = JSON.parse(init.body);
        assert.equal(body.p_actor, owner);
        assert.equal(init.headers.Authorization, 'Bearer server-fixture');
        assert.equal(body.p_radius, '5000');
        assert.equal(body.p_mode, 'manual');
        assert.deepEqual(body.p_candidates, [first, second]);
        if (body.p_job_id !== job) return Response.json({ code: '42501' }, { status: 403 });
        return Response.json({ [first]: filePath, [second]: 'invalid-photo-path' });
      }
      assert.equal(url, 'https://supabase-local.invalid/storage/v1/object/authenticated/lamthem-profile-photos/' + filePath);
      assert.equal(init.headers.Authorization, 'Bearer server-fixture');
      assert.equal(init.redirect, 'error');
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), { headers: { 'Content-Type': 'image/jpeg' } });
    },
  });
  const photoQuery = { ...query, photo_ids: [first, second] };
  assert.equal((await call(handler, photoQuery, { Authorization: '' })).status, 401);
  assert.equal((await call(handler, { ...photoQuery, photo_ids: Array(9).fill(first) })).status, 400);
  assert.equal(queries.length, 0);
  assert.equal((await call(handler, { ...photoQuery, owner: other })).status, 403);
  assert.equal((await call(handler, { ...photoQuery, job: other })).status, 404);
  assert.equal(queries.some(url => url.includes('/storage/')), false);

  const response = await call(handler, photoQuery);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const raw = await response.clone().text();
  assert.doesNotMatch(raw, new RegExp(other + '|server-fixture|invalid-photo-path'));
  const form = await response.formData();
  assert.equal(form.get('owner'), owner);
  assert.deepEqual([...form.keys()].sort(), [first, 'owner']);
  assert.equal(form.get(first).name, 'photo.jpg');
  assert.equal(form.get(first).type, 'image/jpeg');
  assert.deepEqual(new Uint8Array(await form.get(first).arrayBuffer()), new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
});
