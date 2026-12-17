import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { notificationLink, notificationRoute } from '../lamthem/src/domain/notification-links.js';
import { renderAccountProfile } from '../lamthem/src/screens/account.js';
import { createReviewRepository, createReviews, renderReview } from '../lamthem/src/screens/reviews.js';
import { invitationDetail, invitationProgress } from '../lamthem/src/screens/invitations.js';

const owner = '17dc3881-12f7-4a2f-8f70-dadd6e540001';
const invitation = '17dc3881-12f7-4a2f-8f70-dadd6e540004';
const now = '2026-12-17T02:00:00Z';
const end = '2026-12-19T02:00:00Z';
const evaluation = (patch = {}) => ({
  owner, invitation, target_role: 'worker', state: 'open', deadline: end, server_now: now,
  activity: 'Phục vụ <img src=x>', counterparty: '<em>Thành viên</em>',
  own_stars: null, received_stars: null, ...patch,
});

test('reviews expose five unselected radios, an explicit submit step and Vietnam local time', () => {
  const markup = renderReview({data:evaluation()});
  assert.equal((markup.match(/type="radio"/g) ?? []).length,5);
  assert.doesNotMatch(markup,/ checked/);
  assert.match(markup,/data-review="prepare" disabled/);
  assert.match(markup,/Còn 48 giờ 0 phút/);
  assert.match(markup,/09:00/);
  assert.match(markup,/&lt;img src=x&gt;|&lt;em&gt;/);
  assert.doesNotMatch(markup,/<img src=x>|<em>Thành viên/);
  const confirm = renderReview({data:evaluation(),score:4,confirm:true});
  assert.match(confirm,/Xác nhận gửi 4 sao/);
  assert.match(confirm,/data-review="submit"/);
});

test('pending reviews show only the author score while published reviews show both', () => {
  const pending = renderReview({data:evaluation({state:'submitted',own_stars:4})});
  assert.match(pending,/Đã gửi đánh giá[\s\S]*Bạn đã đánh giá[\s\S]*4 sao/);
  assert.doesNotMatch(pending,/Bạn nhận được|data-review="submit"/);
  const published = renderReview({data:evaluation({
    state:'published',own_stars:4,received_stars:5,published_at:now,
  })});
  assert.match(published,/Đánh giá đã công bố[\s\S]*Bạn nhận được[\s\S]*5 sao/);
  assert.doesNotMatch(published,/data-review="submit"/);
});

test('profile keeps the newcomer state and counts independent in each role', () => {
  const profile = {display_name:'Thành viên',ratings:{worker:{average:null,count:0},requester:{average:4.6,count:5}}};
  const markup = renderAccountProfile(profile,{});
  assert.match(markup,/Đánh giá khi làm việc[\s\S]*Mới[\s\S]*0 đánh giá/);
  assert.match(markup,/Đánh giá khi thuê người[\s\S]*4,6[\s\S]*5 đánh giá/);
  assert.doesNotMatch(markup,/Đánh giá chung/);
});

test('mission screens show server review eligibility without checking payment', () => {
  const accepted = {id:invitation,state:'accepted',activity:'Phục vụ',slots:[],mission:{state:'work_confirmed',review_state:'available'}};
  assert.match(invitationDetail(accepted),/Đánh giá người thuê/);
  const progress = {state:'filled',confirmed:1,remaining:0,headcount:1,invitations:[accepted]};
  assert.match(invitationProgress(progress,owner),new RegExp('data-operation="' + owner + '">Đánh giá người làm'));
  const underReview = { ...accepted, mission:{state:'work_disputed',review_state:'pending_resolution'} };
  assert.match(invitationDetail(underReview),/Xem trạng thái đánh giá/);
  assert.doesNotMatch(invitationDetail({...accepted,mission:{state:'work_confirmed'}}),/data-action="review-open"/);
  const hash = notificationLink({review:invitation});
  assert.deepEqual(notificationRoute(hash),{kind:'review',id:invitation,hash});
  assert.equal(notificationLink({review:'javascript:invalid'}),null);
});

test('a work dispute shows a waiting state and a private fixture is labeled', () => {
  const waiting = renderReview({data:evaluation({state:'pending_resolution',deadline:null})});
  assert.match(waiting,/Đánh giá đang chờ giải quyết/);
  assert.doesNotMatch(waiting,/data-review="prepare"|type="radio"/);
  assert.match(renderReview({data:evaluation({is_recipe:true})}),/Đánh giá thử nghiệm/);
});

test('repository checks owner and assignment after a response', async () => {
  const calls = [];
  const client = { async rpc(name,params) {
    calls.push({name,params});
    return {data:evaluation()};
  } };
  const repo = createReviewRepository(client);
  await repo.submit(owner,invitation,5);
  assert.deepEqual(calls,[{name:'lamthem_submit_review',params:{p_owner:owner,p_invitation:invitation,p_stars:5}}]);
  client.rpc = async () => ({data:evaluation({invitation:owner})});
  await assert.rejects(repo.read(owner,invitation),/REVIEW_SESSION_CHANGED/);
});

test('a lost reply after sending recovers the persisted score with a read only', async () => {
  const {window} = new JSDOM('<dialog><div id="body"></div></dialog>');
  const sheet = window.document.querySelector('dialog');
  const body = sheet.firstElementChild;
  const nextTurn = () => new Promise(resolve => setImmediate(resolve));
  let calls = 0, reads = 0, score;
  const controller = createReviews({
    sheet,body,owner:()=>owner,setTitle(){}, connectionMessage:()=> 'Mất kết nối',
    show() { sheet.setAttribute('open',''); },
    repository:()=>({
      read:async () => {
        reads++;
        return evaluation(score ? {state:'submitted',own_stars:score} : {});
      },
      submit:async (_owner,_id,value) => {
        calls++;
        score = value;
        throw new Error('network');
      },
    }),
  });
  controller.open(invitation);
  await nextTurn();
  const radio = body.querySelector('input[value="4"]');
  radio.dispatchEvent(new window.Event('change',{bubbles:true}));
  body.querySelector('[data-review="prepare"]').click();
  const confirm = body.querySelector('[data-review="submit"]');
  confirm.click();
  confirm.click();
  await nextTurn();
  assert.equal(calls,1);
  assert.equal(reads,2);
  assert.match(body.textContent,/Đã gửi đánh giá/);
  assert.doesNotMatch(body.textContent,/Mất kết nối/);
  window.close();
});