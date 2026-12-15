import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { daySchedule, weekdayIndex } from '../lamthem/src/domain/calendar.js';
import { editDay, readRules, sortedSlots, showWeek } from '../lamthem/src/screens/schedule.js';

const day = '2099-12-15';
const key = String(weekdayIndex(day)+1);
const morning = {start:'08:00',end:'12:00'};
const afternoon = {start:'12:00',end:'14:00'};
const read = rules => readRules({owner:'a',rules},'a');

test('Exceptions replace a weekday without affecting other weeks or reservations',()=>{
  const agenda = (rules, accepted=[]) => daySchedule(day,{...read({[key]:[morning],...rules}),accepted,available:[]},[]);
  assert.deepEqual(agenda({[day]:[]}),[]);
  assert.equal(agenda({[day]:[afternoon]})[0].start,'12:00');
  assert.deepEqual(agenda({},[{day,start:'09:00',end:'11:00'}]).map(s=>s.type),['available','booked','available']);
  assert.equal(agenda({[day]:[]},[{day,...morning}])[0].type,'booked');
  assert.equal(agenda({})[0].start,'08:00');
});
test('Owner, chronology, adjacency and overlaps',()=>{
  assert.throws(()=>readRules({owner:'b',rules:{}},'a'));
  assert.deepEqual(sortedSlots([afternoon,morning]),[morning,afternoon]);
  assert.throws(()=>sortedSlots([morning,morning]));
  assert.throws(()=>sortedSlots([{start:'12:00',end:'12:00'}]));
  assert.throws(()=>sortedSlots([{start:'13:00',end:'12:00'}]));
});
function editor(k,rules,save,reload) {
  const body = new JSDOM('<body></body>').window.document.body;
  const showSheet = (_,html)=>{body.innerHTML=html};
  const schedule = read(rules);
  showWeek(showSheet,schedule.weekly);
  assert.equal(body.querySelectorAll('button').length,7);
  editDay({key:k,schedule,body,showSheet,save,reload});
  return body.querySelector('form');
}
test('First weekly save, midnight, deletion, block and restore send distinct mutations',()=>{
  const calls=[];
  const save=(...args)=>calls.push(args.slice(0,3));
  const first=editor(key,{},save);
  first.querySelectorAll('input')[1].value='00:00';
  first.requestSubmit();
  const second=editor(key,{[key]:[morning]},save);
  second.querySelector('.lt-range button').click();
  second.requestSubmit();
  editor(day,{[key]:[morning]},save).elements.block.click();
  editor(day,{[day]:[]},save).elements.restore.click();
  assert.deepEqual(calls,[[key,null,[{start:'08:00',end:'24:00'}]],[key,[morning],null],[day,null,[]],[day,[],null]]);
});
test('Conflict offers reload without re-submitting',async()=>{
  let reloaded=false;
  const form=editor(key,{},async()=>{throw {code:'40001'}},()=>{reloaded=true});
  form.requestSubmit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(form.querySelector('[type=submit]').disabled,true);
  form.querySelector('[role=alert] button').click();
  assert.ok(reloaded);
});
