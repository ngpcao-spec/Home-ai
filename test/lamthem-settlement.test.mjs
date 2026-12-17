import assert from 'node:assert/strict';
import test from 'node:test';
import { settlementView } from '../lamthem/src/screens/settlement-view.js';
import { createSettlementRepository } from '../lamthem/src/services/settlement-repository.js';
import { createBankQrHandler } from '../supabase/functions/lamthem-bank-qr/handler.js';

const owner = '17dc3881-12f7-4a2f-8f70-dadd6e540001';
const worker = '17dc3881-12f7-4a2f-8f70-dadd6e540002';
const invitation = '17dc3881-12f7-4a2f-8f70-dadd6e540004';
const time = '2026-12-17T02:00:00Z';

function sample(patch) {
  return { invitation,role:'worker',activity:'Phục vụ nhà hàng',counterparty:'Người tuyển',planned_vnd:'140000',
    state:'unpaid',slots:[{start:time,end:'2026-12-17T06:00:00Z'}], ...patch };
}

test('settlement shows a separate confirmation step for each participant', () => {
  const payer = sample({ role:'requester' });
  const receipt = sample({ state:'declared',method:'cash',declared_vnd:'140000',declared_at:time });
  assert.match(settlementView({kind:'detail',data:payer,method:'cash',confirm:'declare'}),/Xác nhận thanh toán/);
  assert.match(settlementView({kind:'detail',data:receipt,confirm:'receive'}),/Xác nhận đã nhận tiền/);
  assert.doesNotMatch(settlementView({kind:'detail',data:sample({state:'blocked'})}),/data-payment="confirm-receive"/);
});

test('payment disagreement text is escaped and a reported amount stays distinct', () => {
  const data = sample({ state:'issue',reports:[{at:time,kind:'amount_differs',note:'<b>Kiểm tra</b>',role:'worker',received_vnd:'100000'}] });
  const markup = settlementView({kind:'detail',data});
  assert.match(markup,/&lt;b&gt;Kiểm tra&lt;\/b&gt;/);
  assert.doesNotMatch(markup,/<b>Kiểm tra/);
  assert.match(markup,/140[.\s]000/);
  assert.match(markup,/100[.\s]000/);
  assert.doesNotMatch(markup,/data-payment="confirm-receive"/);
});

test('interrupted work permits a report without displaying payment or receipt actions', () => {
  const data = sample({ role:'requester',state:'blocked',interrupted:true,may_report:true });
  const markup = settlementView({kind:'detail',data,method:'cash'});
  assert.match(markup,/Báo cáo vấn đề/);
  assert.doesNotMatch(markup,/data-payment="confirm-declare"|data-payment="confirm-receive"/);
  assert.match(settlementView({kind:'detail',data,confirm:'issue'}),/<option value="interrupted" selected>/);
});

test('test income is displayed separately from confirmed income', () => {
  const data = { month_vnd:'0',total_vnd:'0',recipe_vnd:'123456',awaiting_vnd:'0',unpaid_vnd:'0',issue_count:0,items:[] };
  const markup = settlementView({kind:'income',data});
  assert.match(markup,/Tổng thu nhập<\/dt><dd>0 ₫/);
  assert.match(markup,/Thu nhập thử nghiệm · Tách riêng<\/dt><dd>123[.\s]456 ₫/);
});

test('repository declares only the chosen method and checks the session on return', async () => {
  const calls = [];
  const client = { async rpc(name, fields) {
    calls.push({name,fields});
    return { data:{ owner:fields.p_owner, payment:sample({state:'declared'}) } };
  } };
  const repo = createSettlementRepository(client);
  await repo.change(owner,invitation,'declare',{p_method:'bank_transfer'});
  assert.deepEqual(calls,[{name:'lamthem_payment_write',fields:{
    p_owner:owner,p_invitation:invitation,p_action:'declare',p_method:'bank_transfer',
  }}]);
  client.rpc = async () => ({ data:{owner:worker,payment:sample()} });
  await assert.rejects(repo.detail(owner,invitation),/PAYMENT_SESSION_CHANGED/);
});

test('QR fetch refuses before Storage when participant consent changed', async () => {
  const paths = [];
  const handler = createBankQrHandler({
    url:'https://fixture.invalid',anonKey:'public-fixture',serviceKey:'private-fixture',allowedOrigin:'https://pages.invalid',
    fetcher: async input => {
      paths.push(new URL(input).pathname);
      return Response.json({message:'LAMTHEM_PAYMENT_FORBIDDEN'},{status:403});
    },
  });
  const response = await handler(new Request('https://edge.invalid/?assignment='+invitation,{
    headers:{Authorization:'Bearer fixture-session','x-payment-owner':owner,Origin:'https://pages.invalid'},
  }));
  assert.equal(response.status,403);
  assert.deepEqual(paths,['/rest/v1/rpc/lamthem_payment_qr_access']);
  assert.match(response.headers.get('Cache-Control'),/no-store/);
});

test('authorized QR transfer is a non-cacheable binary response without a Storage URL', async () => {
  const paths = [];
  const handler = createBankQrHandler({
    url:'https://fixture.invalid',anonKey:'public-fixture',serviceKey:'private-fixture',allowedOrigin:'https://pages.invalid',
    fetcher: async input => {
      const path = new URL(input).pathname;
      paths.push(path);
      if (path.startsWith('/rest/')) return Response.json({owner,path:worker+'/qr.png'});
      return new Response(new Uint8Array([137,80,78,71]));
    },
  });
  const response = await handler(new Request('https://edge.invalid/?assignment='+invitation,{
    headers:{Authorization:'Bearer fixture-session','x-payment-owner':owner,Origin:'https://pages.invalid'},
  }));
  assert.equal(response.status,200);
  assert.match(response.headers.get('Cache-Control'),/private, no-store/);
  assert.equal(response.headers.get('Content-Type'),'application/octet-stream');
  assert.equal(response.headers.get('Location'),null);
  assert.deepEqual(paths,['/rest/v1/rpc/lamthem_payment_qr_access','/storage/v1/object/authenticated/lamthem-bank-qr/'+worker+'/qr.png']);
});

test('bank QR upload is denied before a participant could target another owner', async () => {
  let requested = false;
  const handler = createBankQrHandler({
    url:'https://fixture.invalid',anonKey:'public-fixture',serviceKey:'private-fixture',allowedOrigin:'https://pages.invalid',
    fetcher: async () => { requested=true; return Response.json({}); },
  });
  const endpoint = 'https://edge.invalid/?assignment='+invitation;
  const response = await handler(new Request(endpoint,{
    method:'POST',headers:{Authorization:'Bearer fixture-session','x-payment-owner':owner,'Content-Type':'image/png'},
    body:new Uint8Array([137,80,78,71]),
  }));
  assert.equal(response.status,422);
  assert.equal(requested,false);
});
