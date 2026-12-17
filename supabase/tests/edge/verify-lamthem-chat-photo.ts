import assert from 'node:assert/strict';
import jpeg from 'npm:jpeg-js@0.4.4';
import { createChatPhotoHandler } from '../../functions/lamthem-chat-photo/handler.js';

const origin = 'https://sandbox.invalid';
const owner = '00000000-0000-4000-8000-000000000001';
const outsider = '00000000-0000-4000-8000-000000000002';
const invitation = '00000000-0000-4000-8000-000000000011';
const key = '00000000-0000-4000-8000-000000000021';
const photoPath = invitation + '/' + 'a'.repeat(64) + '.jpg';
const header = { Origin: origin, Authorization: 'Bearer local-session' };

function sampleJpeg(width = 64, height = 48, metadata = 'Exif\0\0GPS_RECIPE_ONLY') {
  const pixels = Uint8Array.from({ length: width * height * 4 }, (_, i) => i % 4 === 3 ? 255 : i % 213);
  const source = jpeg.encode({ width, height, data: pixels }, 70).data;
  const tag = new TextEncoder().encode(metadata);
  return Uint8Array.from([0xff,0xd8,0xff,0xe1,(tag.length+2)>>8,(tag.length+2)&255,...tag,...source.subarray(2)]);
}

function testHarness(mode: 'normal' | 'discarded' | 'lost' = 'normal') {
  const calls: Array<{ pathname: string; method: string }> = [];
  const required = { p_invitation: invitation };
  let saved: { id: string; photo: boolean } | undefined;
  let stored: Uint8Array<ArrayBuffer> | undefined;
  const handler = createChatPhotoHandler({
    jpeg,url:'https://server.invalid',anonKey:'fake-publishable',serviceKey:'fake-service',allowedOrigin:origin,
    async fetcher(url,options) {
      const request = new Request(url, options);
      const { pathname } = new URL(request.url);
      const headers = request.headers;
      calls.push({pathname, method:request.method});
      if (pathname.startsWith('/rest/v1/rpc/')) {
        const fields = await request.json();
        assert.equal(fields.p_invitation,required.p_invitation);
        if (fields.p_owner && fields.p_owner!==owner) return Response.json({message:'LAMTHEM_CHAT_FORBIDDEN'},{status:403});
        if (pathname.endsWith('_prepare')) {
          assert.equal(headers.get('Authorization'),header.Authorization);
          assert.match(fields.p_digest,/^[a-f0-9]{64}$/);
          return Response.json(saved ? {owner,message:saved} : {owner,path:photoPath});
        }
        if (pathname.endsWith('_location')) {
          assert.equal(headers.get('Authorization'),header.Authorization);
          return Response.json({owner,path:photoPath});
        }
        assert.equal(pathname,'/rest/v1/rpc/lamthem_chat_photo_publish');
        assert.equal(fields.p_actor,owner);
        assert.equal(headers.get('Authorization'),'Bearer fake-service');
        assert.ok(stored);
        if (mode==='discarded') return Response.json({owner,discarded:true});
        saved={id:'1',photo:true};
        if (mode==='lost') throw new TypeError('Connection lost after commit');
        return Response.json({owner,message:saved});
      }
      assert.equal(headers.get('Authorization'),'Bearer fake-service');
      if (request.method==='DELETE') {
        assert.equal(pathname,'/storage/v1/object/lamthem-chat-photos');
        assert.deepEqual(await request.json(),{prefixes:[photoPath]});
        stored=undefined;
        return Response.json([]);
      }
      assert.ok(pathname.endsWith(photoPath));
      if (request.method==='POST') {
        assert.equal(headers.get('x-upsert'),'false');
        stored = new Uint8Array(await request.arrayBuffer());
        return Response.json({});
      }
      return new Response(stored);
    },
  });
  const upload = (body: Uint8Array<ArrayBuffer>, overrides: Record<string,string> = {}) => handler(new Request('https://sandbox.invalid/chat', {
    method:'POST',headers:{...header,'Content-Type':'image/jpeg','x-chat-invitation':invitation,
      'x-chat-owner':owner,'x-chat-key':key,...overrides},body,
  }));
  const read = (actor: string) => handler(new Request('https://sandbox.invalid/chat',{
    method:'POST',headers:{...header,'Content-Type':'application/json'},body:JSON.stringify({owner:actor,invitation,message:'1'}),
  }));
  return { handler, upload, read, calls, stored:()=>stored };
}

Deno.test('le JPEG est décodé et recompressé sans EXIF, sous autorisation', async () => {
  const qa = testHarness();
  const original = sampleJpeg();
  assert.ok(Reflect.get(jpeg.decode(original),'exifBuffer'));
  const created = await qa.upload(original);
  assert.equal(created.status,200);
  assert.equal((await created.json()).message.id,'1');
  const safe = qa.stored();
  assert.ok(safe);
  const verified = jpeg.decode(safe);
  assert.equal(verified.width,64);
  assert.equal(verified.height,48);
  assert.equal(Reflect.get(verified,'exifBuffer'),undefined);
  assert.doesNotMatch(new TextDecoder().decode(safe),/GPS_RECIPE_ONLY/);
  const photo=await qa.read(owner);
  assert.equal(photo.status,200);
  assert.equal(photo.headers.get('Content-Type'),'application/octet-stream');
  assert.equal(photo.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(new Uint8Array(await photo.arrayBuffer()),safe);
  const retry = await qa.upload(original);
  assert.equal((await retry.json()).message.id,'1');
  assert.equal(qa.calls.filter(c=>c.pathname.startsWith('/storage/')&&c.method==='POST').length,1);
});

Deno.test('formulaire, JPEG invalide, dimensions, volume, origine ou participant incorrect sont refusés', async () => {
  const qa = testHarness();
  assert.equal((await qa.upload(new TextEncoder().encode('not-an-image'))).status,422);
  assert.equal((await qa.upload(Uint8Array.of(255,216,0,255,217))).status,422);
  assert.equal((await qa.upload(new Uint8Array(480*1024+1))).status,413);
  assert.equal((await qa.upload(sampleJpeg(1201,48))).status,422);
  assert.equal((await qa.upload(sampleJpeg(),{Origin:'https://third-party.invalid'})).status,403);
  assert.equal((await qa.upload(sampleJpeg(),{'x-chat-owner':outsider})).status,403);
  assert.equal((await qa.read(outsider)).status,403);
  assert.equal(qa.calls.filter(c=>c.pathname.startsWith('/storage/')).length,0);
  const withoutSession=await qa.handler(new Request('https://sandbox.invalid/chat',{method:'POST',body:'{}'}));
  assert.equal(withoutSession.status,401);
});

Deno.test('seul le transfert abandonné est retiré, un reçu perdu conserve la photo publiée', async () => {
  const photo = sampleJpeg();
  const discarded = testHarness('discarded');
  const closed = await discarded.upload(photo);
  assert.equal(closed.status,409);
  assert.equal((await closed.json()).error,'LAMTHEM_CHAT_CLOSED');
  assert.equal(discarded.stored(),undefined);
  assert.equal(discarded.calls.filter(call=>call.method==='DELETE').length,1);

  const lost = testHarness('lost');
  assert.equal((await lost.upload(photo)).status,503);
  assert.ok(lost.stored());
  assert.equal((await (await lost.upload(photo)).json()).message.id,'1');
  assert.equal(lost.calls.filter(call=>call.method==='DELETE').length,0);
});
