import assert from 'node:assert/strict';
import test from 'node:test';
import { createEvidenceHandler } from '../supabase/functions/lamthem-admin-evidence/handler.js';

const invitation = '00000000-0000-4000-8000-000000000031';
const path = invitation + '/' + 'f'.repeat(64) + '.jpg';
const common = { url:'https://supabase.test',anonKey:'fake-public',serviceKey:'fake-server',allowedOrigin:'https://admin.test' };
const payload = { invitation, kind:'work', message:'101' };
const request = (body, origin = common.allowedOrigin, authorization = 'Bearer fixture-token') => new Request('https://supabase.test/evidence',{
  method:'POST',headers:{origin,authorization},body:typeof body==='string'?body:JSON.stringify(body),
});

test('Làm Thêm evidence authorizes the caller before any private Storage read', async () => {
  const calls=[];
  const handler=createEvidenceHandler({...common,fetcher:async(url,options)=>{
    calls.push({url,options});
    if (url.includes('/rest/')) return Response.json(path);
    return new Response(Uint8Array.from([255,216,255,217]),{headers:{'Content-Type':'image/jpeg'}});
  }});
  const response=await handler(request(payload));
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'application/octet-stream');
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'),common.allowedOrigin);
  assert.equal(calls.length,2);
  assert.equal(calls[0].options.headers.Authorization,'Bearer fixture-token');
  assert.deepEqual(JSON.parse(calls[0].options.body),{p_invitation:invitation,p_kind:'work',p_message:'101'});
  assert.equal(calls[1].options.headers.Authorization,'Bearer fake-server');
  assert.ok(calls[1].url.endsWith('/object/authenticated/lamthem-chat-photos/'+path));
  assert.deepEqual([...new Uint8Array(await response.arrayBuffer())],[255,216,255,217]);
});

test('Làm Thêm evidence denies cross-origin, oversized and unauthorized requests before Storage', async () => {
  let calls=0;
  const handler=createEvidenceHandler({...common,fetcher:async()=>{
    calls++;
    return new Response(null,{status:403});
  }});
  assert.equal((await handler(request(payload,'https://other.test'))).status,403);
  assert.equal((await handler(request(payload,common.allowedOrigin,''))).status,401);
  assert.equal((await handler(request({...payload,kind:'unknown'}))).status,400);
  assert.equal((await handler(request('x'.repeat(900)))).status,400);
  assert.equal(calls,0);
  assert.equal((await handler(request(payload))).status,403);
  assert.equal(calls,1);
});

test('Làm Thêm evidence refuses a Storage key outside the audited assignment', async () => {
  let calls=0;
  const handler=createEvidenceHandler({...common,fetcher:async()=>{
    calls++;
    return Response.json('00000000-0000-4000-8000-000000000099/'+'f'.repeat(64)+'.jpg');
  }});
  assert.equal((await handler(request(payload))).status,404);
  assert.equal(calls,1);
});
