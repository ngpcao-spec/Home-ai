import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDepartureHandler } from '../supabase/functions/lamthem-estimate-departure/handler.js';

const worker = '00000000-0000-4000-8000-000000000001';
const offer = '00000000-0000-4000-8000-000000000011';
const stranger = '00000000-0000-4000-8000-000000000002';
const position = { latitude:12.244,longitude:109.193 };
const destination = { latitude:12.248,longitude:109.197 };
const valid = { owner:worker,invitation:offer,action:'estimate',position };

function sandbox({ enabled = true, routeError = false, routeResponse = { Routes: [{ Summary: { Duration: 720 } }] }, missing = false } = {}) {
  const metrics = [];
  const calls = [];
  let claimed = false;
  const env = {
    SUPABASE_URL:'https://project.example.invalid', SUPABASE_ANON_KEY:'local-anon', SUPABASE_SERVICE_ROLE_KEY:'local-service',
    LAMTHEM_DEPARTURE_AWS_API_KEY:enabled ? 'fake-route-key' : '',
  };
  const handler = createDepartureHandler({env:name=>env[name],log:event=>metrics.push(event),
    async fetcher(url, options) {
      const request = new URL(url);
      const body = options.body ? JSON.parse(options.body) : null;
      calls.push({ path:request.pathname, host:request.host, body });
      if (request.pathname==='/auth/v1/user') {
        assert.equal(options.headers.apikey,'local-anon');
        return options.headers.Authorization==='Bearer rejected' ? Response.json(null,{status:401}) : Response.json({id:worker});
      }
      if (request.pathname.endsWith('/lamthem_claim_departure_estimate')) {
        assert.equal(options.headers.Authorization,'Bearer local-service');
        assert.deepEqual(body,{p_worker:worker,p_invitation:offer});
        if (claimed || missing) return Response.json(null);
        claimed=true;
        return Response.json(destination);
      }
      if (request.pathname.endsWith('/lamthem_record_departure_estimate')) {
        assert.deepEqual(body,{p_worker:worker,p_invitation:offer,p_seconds:720});
        return Response.json(true);
      }
      assert.equal(request.host,'routes.geo.ap-southeast-1.amazonaws.com');
      assert.equal(request.pathname,'/v2/routes');
      assert.equal(request.searchParams.get('key'),'fake-route-key');
      assert.deepEqual(body,{Origin:[position.longitude,position.latitude],Destination:[destination.longitude,destination.latitude],
        TravelMode:'Scooter',DepartNow:true});
      if (routeError) throw new TypeError('simulated network failure');
      return Response.json(routeResponse);
    },
  });
  const send = (body, authorization = 'Bearer a.b.c') => handler(new Request('https://edge.example.invalid',{
    method:'POST',headers:{Origin:'https://ngpcao-spec.github.io',Authorization:authorization,'Content-Type':'application/json'},
    body:JSON.stringify(body),
  }));
  return { send, calls, metrics };
}

test('le départ utilise un seul CalculateRoutes Scooter et le chantier ne reçoit aucun point GPS', async () => {
  const rig=sandbox();
  const results=await Promise.all([rig.send(valid),rig.send(valid)]);
  const data=await Promise.all(results.map(r=>r.json()));
  assert.deepEqual(data.map(x=>x.status).sort(),['estimated','unavailable']);
  assert.ok(data.every(x=>JSON.stringify(x).includes(worker)));
  assert.equal(rig.calls.filter(x=>x.path==='/v2/routes').length,1);
  assert.doesNotMatch(JSON.stringify(data)+JSON.stringify(rig.metrics),/12\.24|109\.19|fake-route-key|local-service/);
  assert.equal(rig.metrics.reduce((n,x)=>n+x.route_calls,0),1);
  assert.equal(rig.metrics.find(x=>x.route_calls===1).sql_calls,2);
});

test('une erreur du fournisseur est définitive pour cette déclaration, même après un nouvel appel', async () => {
  const rig=sandbox({routeError:true});
  assert.equal((await rig.send(valid)).status,503);
  assert.equal((await (await rig.send(valid)).json()).status,'unavailable');
  assert.equal(rig.calls.filter(x=>x.path==='/v2/routes').length,1);
  assert.equal(rig.calls.filter(x=>x.path.endsWith('record_departure_estimate')).length,0);
});

test('un itinéraire introuvable ou des secondes incohérentes ne donnent aucune estimation', async () => {
  for (const routeResponse of [{Routes:[]},{Routes:[{Summary:{Duration:-1}}]},{Routes:[{Summary:{Duration:'720'}}]}]) {
    const rig=sandbox({routeResponse});
    assert.equal((await (await rig.send(valid)).json()).status,'unavailable');
    assert.equal(rig.calls.filter(x=>x.path.endsWith('record_departure_estimate')).length,0);
  }
});

test('sans configuration, destination ou GPS valide le fournisseur ne reçoit aucun appel', async () => {
  const disabled=sandbox({enabled:false});
  assert.deepEqual(await (await disabled.send({owner:worker,action:'availability'})).json(),{owner:worker,available:false});
  assert.equal((await (await disabled.send(valid)).json()).status,'unavailable');
  assert.equal(disabled.calls.filter(x=>x.path.includes('/rpc/')).length,0);
  const missing=sandbox({missing:true});
  assert.equal((await (await missing.send(valid)).json()).status,'unavailable');
  assert.equal((await missing.send({...valid,position:{latitude:120,longitude:5}})).status,400);
  assert.equal(missing.calls.filter(x=>x.path==='/v2/routes').length,0);
});

test('un compte différent ou sans session ne peut pas consommer une estimation', async () => {
  const rig=sandbox();
  assert.equal((await rig.send({...valid,owner:stranger})).status,403);
  assert.equal((await rig.send(valid,'Bearer rejected')).status,401);
  assert.equal(rig.calls.filter(x=>x.path!=='/auth/v1/user').length,0);
});
