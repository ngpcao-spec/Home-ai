import assert from 'node:assert/strict';
import { test } from 'node:test';
import { automaticSelection, decideWorkers, pageSize } from '../supabase/functions/lamthem-match-workers/matching.js';
import { createAmazonMatchingRouter } from '../supabase/functions/lamthem-match-workers/routing.js';
import { createMatchingHandler } from '../supabase/functions/lamthem-match-workers/handler.js';
import { accountFavorites } from '../lamthem/src/screens/account.js';
import { renderMatching } from '../lamthem/src/screens/recruitment-matching.js';
import { createMatchingRepository } from '../lamthem/src/services/matching-repository.js';

const now = () => Date.parse('2027-01-04T16:00:00+07:00');
const target = [109.193, 12.244];
const near = [109.196, 12.244];
const far = [109.210, 12.244];
const pointUnknown = null;
const trip = (from, to, direction = 'inbound', allowance = 120, departNow = true) => ({
  from, to, direction, departure: new Date(now()).toISOString(), deadline: new Date(now() + 1000 * allowance).toISOString(),
  depart_now: departNow, show_eta: direction === 'inbound',
});
const worker = (id, rating, legs = [trip(target,target,'outbound',120,false)]) => ({
  id, rating, legs, name: id, avatar: null, review_count: rating === null ? 0 : 10, distance_m: 1500, favorite: false,
});
const snapshot = (candidates, mode = 'manual', remaining = 2, counts = {}) => ({
  status: 'ok', activity: 'Phục vụ nhà hàng', mode, remaining, candidates, sql_ms: 12,
  counts: { activity: candidates.length, pay: candidates.length, schedule: candidates.length, conflicts: candidates.length,
    radius: candidates.length, requirements: candidates.length, unknown_location: 0, requirements_unknown: 0, ...counts },
});
const calc = (source, router, extra) => decideWorkers(source, router, {
  page: 1, now, expanded: false, signal: new AbortController().signal, ...extra,
});

test('automatic selection keeps the ranked order and reserves one existing place for a newcomer', () => {
  const crew = [worker('first',4.9),worker('second',4.9),worker('third',4.8),worker('fourth',4.7),
    worker('fifth',4.6),worker('newcomer',null),worker('other-new',null)];
  assert.deepEqual(automaticSelection(crew, 2).map(item => item.id), ['first','second','third','newcomer']);
  assert.equal(automaticSelection(crew.slice(0, 3), 2).length, 3);
  assert.deepEqual(automaticSelection(crew, 0), []);
});

test('only measured route times are compared and a missing route remains unverified', async () => {
  const source = snapshot([
    worker('fits-exactly',4.9,[trip(near,target)]),
    worker('conflict',4.9,[trip(far,target)]),
    worker('co-located',4.7,[trip(target,target,'outbound',0,false)]),
    worker('missing-point',4.5,[trip(pointUnknown,target)]),
    worker('future-no-conflict',null),
  ]);
  const seen = [];
  const routing = { async estimate(legs) {
    seen.push(...legs);
    return { seconds: new Map([[legs[0].key,120],[legs[1].key,121]]), requests: 1, pairs: 2 };
  } };
  const { result, metrics } = await calc(source, routing);
  assert.deepEqual(result.candidates.map(item => [item.id, item.eta_seconds]), [
    ['fits-exactly',120],['co-located',null],['future-no-conflict',null],
  ]);
  assert.equal(result.unverified.routes, 1);
  assert.equal(metrics.route_conflict, 1);
  assert.equal(seen.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /109\.|"(?:latitude|longitude|deadline|departure|legs)"/);
});

test('an outage returns a partial result with no fictitious travel time', async () => {
  const router = createAmazonMatchingRouter({ key:'only-fixture', region:'ap-southeast-1', travelMode:'Scooter', maxPairs:8,
    fetcher: async () => { throw new Error('TEST_NETWORK'); },
  });
  const { result, metrics } = await calc(snapshot([worker('ready',4.9,[trip(near,target)]),worker('planned',null)]),router);
  assert.deepEqual(result.candidates.map(candidate => [candidate.id,candidate.eta_seconds]),[['planned',null]]);
  assert.equal(result.unverified.routes,1);
  assert.deepEqual([metrics.route_requests,metrics.route_pairs],[1,1]);
});

test('a missing planned departure or an invalid time leaves the candidate unverified', async () => {
  const pending = { ...worker('day without departure',5,[trip(far,target)]), departure_pending:true };
  const invalid = worker('invalid deadline',4.9,[{ ...trip(far,target), deadline:'invalid' }]);
  const invalidStart = worker('invalid departure',4.8,[{ ...trip(far,target,'inbound',120,false), departure:null }]);
  const noLegs = worker('missing itinerary',4.7,[]);
  const known = worker('known itinerary',4.6,[trip(near,target,'inbound',120,false)]);
  const routing = { async estimate(queries) {
    assert.equal(queries.length,1);
    assert.deepEqual(queries[0].from,near);
    return { seconds:new Map([[queries[0].key,90]]),requests:1,pairs:1 };
  } };
  const { result, metrics } = await calc(snapshot([pending,invalid,invalidStart,noLegs,known],'auto'),routing);
  assert.deepEqual(result.candidates.map(item => [item.id,item.eta_seconds,item.planned_selection]),[['known itinerary',90,true]]);
  assert.equal(result.planned_count,1);
  assert.equal(result.unverified.departures,1);
  assert.equal(result.unverified.routes,3);
  assert.equal(metrics.route_unverified,4);
  assert.equal(metrics.route_pairs,1);
});

test('matrix batching deduplicates pairs and separates directions and departure dates', async () => {
  const seen = [];
  const router = createAmazonMatchingRouter({ key:'only-fixture', region:'ap-southeast-1', travelMode:'Scooter', maxPairs:8,
    fetcher: async (url, init) => {
      assert.equal(url.hostname,'routes.geo.ap-southeast-1.amazonaws.com');
      const body = JSON.parse(init.body);
      seen.push(body);
      return Response.json({ RouteMatrix: body.Origins.map(() => body.Destinations.map(() => ({ Duration: 75 }))) });
    },
  });
  const odd = trip(target,far,'outbound',180,false);
  const later = { ...odd, departure: new Date(now() + 1000).toISOString() };
  const { metrics } = await calc(snapshot([
    worker('one',5,[trip(near,target),odd]),worker('two',4.9,[trip(far,target),odd]),
    worker('three',null,[trip(far,target),later]),
  ]),router);
  assert.deepEqual(seen.map(body => [body.Origins.length,body.Destinations.length]),[[2,1],[1,1],[1,1]]);
  assert.equal(seen[0].DepartNow,true);
  assert.ok(seen[2].DepartureTime);
  assert.deepEqual([metrics.route_requests,metrics.route_pairs],[3,4]);
  assert.equal(createAmazonMatchingRouter({ key:'test', region:'ap-southeast-1', travelMode:'Scooter', maxPairs:0 }),null);
});

test('a routing budget leaves unchecked candidates unverified, in stable order', async () => {
  const router = createAmazonMatchingRouter({ key:'fixture', region:'ap-southeast-1', travelMode:'Scooter', maxPairs:1,
    fetcher: async () => Response.json({RouteMatrix:[[{Duration:90}]]}),
  });
  const { result } = await calc(snapshot([worker('highest',4.9,[trip(near,target)]),worker('unverified',4.8,[trip(far,target)])]),router);
  assert.deepEqual(result.candidates.map(candidate=>candidate.id),['highest']);
  assert.equal(result.unverified.routes,1);
});

test('favorite mode reports insufficiency and pagination returns only cards needed by the browser', async () => {
  const { result } = await calc(snapshot([worker('favorite',null)], 'favorites'),null);
  assert.equal(result.needs_expansion,true);
  const { result:expanded } = await calc(snapshot([worker('favorite',null)],'favorites'),null,{expanded:true});
  assert.equal(expanded.needs_expansion,false);
  const source = Array.from({length:pageSize+1},(_,index)=>worker(String(index),4.4));
  const { result:page } = await calc(snapshot(source),null,{page:2});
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
  })[key], now, log: event => logs.push(event), fetcher: async (url, init) => {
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
    const candidate = { ...worker('Only display fields',4.9), phone:'not-for-browser', address:'private-address', calendar:'private-shifts' };
    return Response.json(snapshot([candidate,worker('requires-route',4.8,[trip(near,target)])]));
  } });
  assert.equal((await call(handler,query,{Authorization:'Bearer invalid.jwt'})).status,401);
  assert.equal((await call(handler,{...query,owner:other})).status,403);
  assert.equal((await call(handler,{...query,job:other})).status,404);
  assert.equal((await call(handler,{...query,radius:'9223372036854775807'})).status,400);
  queries.length=0;
  const response = await call(handler);
  assert.equal(response.status,200);
  const value = await response.json();
  assert.equal(value.result.eligible_count,1);
  assert.equal(value.result.unverified.routes,1);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(queries.length,2);
  assert.equal(logs[0].sql_queries,1);
  assert.doesNotMatch(JSON.stringify([value,logs]),/server-fixture|private-address|private-shifts|not-for-browser|109\.193|requires-route/);
});

test('matching view distinguishes a newcomer, incomplete results and explicit favorites expansion', async () => {
  const found = await calc(snapshot([worker('<bad>',null)],'favorites',2,{ unknown_location:1, radius:2, requirements_unknown:1 }),null);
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
  const withRoute = { ...found.result, candidates: [{ ...found.result.candidates[0], distance_m: 0, eta_seconds: 240, favorite: true }] };
  const routeMarkup = renderMatching({ ...state, result: withRoute });
  assert.match(routeMarkup,/Đường chim bay dưới 0,5 km/);
  assert.match(routeMarkup,/Đi đường khoảng 4 phút/);
  assert.match(routeMarkup,/aria-pressed="true" aria-label="Bỏ yêu thích &lt;bad&gt;"/);
  const awaitingDeparture = { ...found.result, unverified: { ...found.result.unverified, departures: 1 } };
  assert.match(renderMatching({ ...state, result: awaitingDeparture }),/Chưa có mốc khởi hành để xác minh/);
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
