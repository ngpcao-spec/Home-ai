
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { paymentMission } from './fixtures/lamthem-payment-mission.mjs';

const id = number => '00000000-0000-4000-8001-' + String(number).padStart(12,'0');
const seedDate = new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Ho_Chi_Minh'});
export const users = {
  supervisor:{id:id(1),session:id(101),name:'Nguyễn Anh',role:'supervisor'},
  evidence:{id:id(2),session:id(102),name:'Hà Minh',role:'evidence'},
  observer:{id:id(3),session:id(103),name:'Phạm Bình',role:'observer'},
  home:{id:id(4),session:id(104),name:'Tài khoản HOME AI'},
  requester:{id:id(5),session:id(105),name:'Trần Phương'},
  worker:{id:id(6),session:id(106),name:'Lê Minh'},
  other:{id:id(7),session:id(107),name:'Nguyễn Thảo'},
  third:{id:id(8),session:id(108),name:'Bùi Quang'},
  fourth:{id:id(9),session:id(109),name:'Vũ Linh'},
};

export const contact = (db, user, sql, params = [], options = {}) => transaction(db,user,
  options.role || (user ? 'authenticated' : 'anon'),async connection=> (await connection.query(sql,params)).rows);
async function transaction(connection,user,role,work) {
  if (!['anon','authenticated','service_role'].includes(role)) throw new Error('Invalid fixture role');
  await connection.query('begin; set local role '+role);
  try {
    await connection.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
      [user?.id ?? '',JSON.stringify({sub:user?.id,is_anonymous:!user || user.anonymous,session_id:user?.session,
        user_metadata:{role:'supervisor'},app_metadata:{role:'home_ai_admin'}})]);
    const result=await work(connection);
    await connection.query('commit');
    return result;
  } catch (error) {
    await connection.query('rollback');
    throw error;
  }
}
export async function rpc(db,user,fn,params = [],options={}) {
  const placeholders=params.map((_,index)=>'$'+(index+1)).join(',');
  return (await contact(db,user,'select public.'+fn+'('+placeholders+') as value',params,options))[0]?.value;
}

export async function seedAdmin(db) {
  for (const user of Object.values(users)) {
    await db.query("insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data) values($1,$2,$3,'{}')",
      [user.id,user.id+'@example.invalid',{role:user===users.home ? 'admin' : 'authenticated'}]);
    await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[user.session,user.id]);
    await db.query("insert into lamthem.profiles(user_id,display_name,city,area,created_at) values($1,$2,'Nha Trang','Lộc Thọ',clock_timestamp()-make_interval(days=>$3))",
      [user.id,user.name,Number(user.id.at(-1)) % 7]);
    if (user.role) await db.query('select lamthem.admin_set_membership($1,$2,$3,true,$4)',[users.supervisor.id,user.id,user.role,'Habilitation fictive isolée']);
  }
  await db.query('select lamthem.admin_set_membership($1,$1,$2,true,$3)',[users.supervisor.id,'evidence','Recette navigateur isolée']);
  await db.query("select lamthem.admin_set_membership($1,$2,'reviewer',true,'Recette de revue en environnement isolé')",[users.supervisor.id,users.evidence.id]);
  const a = (await db.query("select id from lamthem.activities where code='restaurant_service'")).rows[0].id;
  const category = (await db.query("select id from lamthem.categories where code='food'")).rows[0].id;
  await db.query('insert into lamthem.worker_activities(worker_id,activity_id,min_hourly_vnd) values($1,$3,30000),($2,$3,35000)',[users.worker.id,users.other.id,a]);
  await db.query("insert into lamthem.live_availability values($1,clock_timestamp(),clock_timestamp()+interval '2 hours',12.25,109.19,clock_timestamp())",[users.worker.id]);
  const mission = opts => paymentMission(db,{requester:users.requester.id,description:'Công việc mẫu',...opts});
  const work = await mission({workers:[users.worker.id,users.other.id],daysAgo:6,lifecycle:'reported'});
  const other = await mission({workers:[users.fourth.id],daysAgo:9,lifecycle:'reported'});
  const receipt = await mission({workers:[users.worker.id],daysAgo:5,lifecycle:'confirmed'});
  const partial = await mission({workers:[users.other.id],daysAgo:4,lifecycle:'confirmed'});
  const recipe = await mission({workers:[users.third.id],daysAgo:7,lifecycle:'confirmed'});
  const upcoming = await mission({workers:[users.third.id],daysAgo:-3,days:2,lifecycle:'active'});
  // Put the first slot in the past and the second in the future. Both participants have reserved time.
  const interruption = await mission({workers:[users.third.id,users.fourth.id],daysAgo:3,days:2,lifecycle:'interrupted'});
  const future = "date_trunc('hour',clock_timestamp())+interval '5 days'";
  await db.query("update lamthem.job_slots set starts_at="+future+",ends_at="+future+
    "+interval '4 hours' where job_id=$1 and starts_at=(select max(starts_at) from lamthem.job_slots where job_id=$1)",[interruption.job]);
  await db.query("update lamthem.match_bookings b set starts_at="+future+",ends_at="+future+
    "+interval '4 hours' where b.job_id=$1 and b.starts_at=(select max(starts_at) from lamthem.match_bookings where job_id=$1)",[interruption.job]);
  for (const a of [work.ids[0],other.ids[0]]) {
    await db.query("update lamthem.recruitment_assignments set work_disputed_at=clock_timestamp(),work_dispute_reason='Cần đối chiếu thời gian làm việc.' where invitation_id=$1",[a]);
  }
  await db.query("update lamthem.recruitment_assignments set interruption_decision='disputed',interruption_dispute_reason='Hai bên chưa thống nhất.' where invitation_id=$1",[interruption.ids[0]]);
  await db.query("update lamthem.recruitment_assignments set departed_at=arrived_at-interval '2 minutes',departure_eta_state='estimated',departure_eta_minutes=2,departure_eta_at=arrived_at,departure_eta_coefficient=1.3,departure_eta_speed_kmh=25 where invitation_id=$1",[receipt.ids[0]]);
  await db.query("update lamthem.jobs j set created_at=clock_timestamp()-make_interval(days=>x.day,hours=>1) from unnest($1::uuid[],array[0,1,2,3,4,5,6]) x(job,day) where j.id=x.job",
    [[work.job,other.job,receipt.job,partial.job,recipe.job,upcoming.job,interruption.job]]);
  await db.query("insert into lamthem.match_job_locations(job_id,job_revision,latitude,longitude) select id,version,12.254,109.191 from lamthem.jobs on conflict do nothing");
  await db.query('insert into lamthem.review_recipe_jobs(job_id,private_invitation_id) values($1,$2)',[recipe.job,recipe.ids[0]]);
  await db.query('insert into lamthem.payment_recipe_jobs(job_id) values($1)',[recipe.job]);
  const [published,unpublished] = [receipt.ids[0],partial.ids[0]];
  await db.query("insert into lamthem.reviews values($1,$2,$3,'worker',5,clock_timestamp()-interval '1h',clock_timestamp(),false),"
    +"($1,$3,$2,'requester',4,clock_timestamp()-interval '1h',clock_timestamp(),false),"
    +"($4,$2,$5,'worker',1,clock_timestamp(),clock_timestamp()+interval '1 day',false),"
    +"($6,$2,$7,'worker',1,clock_timestamp()-interval '1h',clock_timestamp(),true)",
    [published,users.requester.id,users.worker.id,unpublished,users.other.id,recipe.ids[0],users.third.id]);
  await db.query("insert into lamthem.payments(invitation_id,amount_vnd,method,declared_by,declared_at,received_by,received_at) "
    +"values($1,140000,'cash',$2,clock_timestamp()-interval '1h',$3,clock_timestamp()),"
    +"($4,140000,'cash',$2,clock_timestamp()-interval '1h',$5,clock_timestamp())",
    [published,users.requester.id,users.worker.id,recipe.ids[0],users.third.id]);
  await db.query("insert into lamthem.payments(invitation_id,amount_vnd,method,declared_by,declared_at,issue_at) "
    +"values($1,140000,'bank_transfer',$2,clock_timestamp()-interval '1h',clock_timestamp())",[unpublished,users.requester.id]);
  await db.query("insert into lamthem.payment_reports values($1,$2,clock_timestamp(),'amount_differs','Đã nhận một phần',100000)",[unpublished,users.other.id]);
  const [p1,p2] = (await db.query("insert into lamthem.chat_messages(invitation_id,sender_id,client_key,body,photo_path,photo_digest) "
    +"values($1,$3,$4,'Tôi có mặt đúng giờ.',null,null),"
    +"($1,$3,$5,null,$1::uuid::text||'/'||repeat('a',64)||'.jpg',repeat('b',64)),"
    +"($2,$6,$7,'Trao đổi của người lao động khác.',null,null) returning id",
    [work.ids[0],work.ids[1],users.worker.id,randomUUID(),randomUUID(),users.other.id,randomUUID()])).rows;
  await db.query("insert into storage.objects(bucket_id,name,metadata) values('lamthem-chat-photos','fixture.jpg','{\"size\":23000}')");
  await db.query("insert into lamthem.admin_match_latest values($1,clock_timestamp(),0),($2,clock_timestamp(),2)",[work.job,other.job]);
  await db.query("select public.lamthem_record_assist_metrics('parse_text','gpt-6-luna',true,120,45,80,null),"
    +"public.lamthem_record_assist_metrics('transcribe','gpt-transcribe',true,1220,null,null,7.25)");
  await db.query("create schema cron; create table cron.job(jobid int,jobname text,active bool,schedule text);"
    +"create table cron.job_run_details(jobid int,runid bigint,start_time timestamptz,end_time timestamptz,status text);"
    +"insert into cron.job values(8,'home_ai_test',true,'* * * * *'),(10,'lamthem_live_availability_cleanup',true,'*/5 * * * *'),(11,'lamthem_mission_reminders',true,'* * * * *');"
    +"insert into cron.job_run_details values(10,915,clock_timestamp()-interval '5 min',clock_timestamp()-interval '4 min 59 seconds','succeeded'),"
    +"(11,916,clock_timestamp()-interval '1 min',clock_timestamp()-interval '59 seconds','succeeded')");
  return { a,category,work,other,partial,receipt,recipe,upcoming,interruption,message:p1.id,photo:p2.id };
}

export async function verifyAdministration({db,open,fixture}) {
  const {supervisor,evidence,observer,home,worker,other,requester}=users;
  const [one,two,three]=await Promise.all([open(),open(),open()]);
  const {work,other:foreign,receipt,partial,recipe,interruption,a,category,photo}=fixture;
  const today=seedDate.format(new Date());
  const window={from:'2020-01-01',to:'2020-02-01'};
  const read=(who,what,filters={},client=one)=>rpc(client,who,'lamthem_admin_read',[what,filters]);
  const write=(who,what,target,data,reason='Contrôle isolé',key=randomUUID(),client=one)=>
    rpc(client,who,'lamthem_admin_write',[what,target,data,reason,key]);
  const mustReject=(promise,code='42501')=>assert.rejects(promise,{code});
  const checks=[];
  async function check(description,fn) { await fn(); checks.push(description); console.log('OK '+description); }

  await check('Admin authentifié et rôle minimal',async()=>{
    assert.ok((await read(supervisor,'access')).permissions.includes('suspend'));
    assert.deepEqual((await read(observer,'access')).permissions,['overview']);
    assert.ok(!('technical' in await read(observer,'overview')));
    await mustReject(read(observer,'settings'));
    await mustReject(read(supervisor,'access',{},two).then(async()=>{
      return read({...supervisor,session:home.session},'access',{},two);
    }));
  });
  await check('Anonyme, utilisateur ordinaire et administrateur HOME AI refusés',async()=>{
    for(const actor of [null,worker,home,{...supervisor,anonymous:true}]) await mustReject(read(actor,'overview'));
    await mustReject(contact(one,worker,'select * from lamthem.admin_incidents'));
    await mustReject(contact(one,worker,'update lamthem.admin_journal set reason=$1',['tempéré']));
    await mustReject(contact(one,supervisor,"select lamthem.admin_set_membership($1,$2,'supervisor',true,'test')",[supervisor.id,worker.id]));
  });
  await check('Périodes Vietnam, agrégats et données de recette',async()=>{
    const baseline=await read(supervisor,'overview');
    assert.equal(baseline.users.accounts,Object.keys(users).length);
    assert.equal(baseline.recruitment.requests,6);
    assert.equal(baseline.recruitment.seats,8);
    assert.equal(baseline.recruitment.no_candidates,1);
    assert.equal(baseline.quality.ratings,2);
    assert.equal(baseline.payments.received,140000);
    assert.equal(baseline.map[0].n,6);
    const historic=await read(supervisor,'overview',window);
    assert.equal(historic.recruitment.requests,0);
    assert.equal(historic.users.new_accounts,0);
    const testing=await read(supervisor,'overview',{recipe:true});
    assert.equal(testing.recruitment.requests,1);
    assert.equal(testing.payments.received,140000);
    assert.equal(testing.quality.ratings,1);
    assert.equal((await read(supervisor,'overview',{from:today,to:today})).recruitment.requests,1);
    assert.equal(await db.query("select count(*) from lamthem.admin_recipe_jobs where job_id=$1",[recipe.job]).then(r=>r.rows[0].count),'1');
  });
  await check('Pagination, recherche, consultation et projection privée',async()=>{
    const first=await read(supervisor,'users',{limit:3});
    const second=await read(supervisor,'users',{limit:3,offset:3});
    assert.ok(first.has_more && first.rows.length===3 && !first.rows.some(a=>second.rows.some(b=>b.id===a.id)));
    assert.equal((await read(supervisor,'users',{q:'Lê Minh'})).rows[0].id,worker.id);
    const selected=await read(supervisor,'users',{id:worker.id});
    assert.ok(selected.available_until);
    assert.ok(!('latitude' in selected || 'address' in selected || 'phone' in selected || 'qr' in selected));
    const job=await read(supervisor,'jobs',{id:work.job});
    assert.equal(job.offers.length,2);
    assert.equal(job.slots.length,1);
    assert.equal(job.offers.find(o=>o.invitation_id===work.ids[0]).assignment,'work_disputed');
    assert.equal((await read(supervisor,'jobs',{q:work.job,requester:'Trần',worker:'Minh',activity:'nhà hàng',dispute:true})).rows.length,1);
    assert.ok(!JSON.stringify(job).includes('Địa chỉ mẫu'));
  });
  await check('Suspension ciblée, répétition, réactivation et réservations conservées',async()=>{
    const token=randomUUID();
    const args=['suspend',worker.id,{suspended:true},'Test de suspension',token];
    const writes=await Promise.all([write(supervisor,...args,one),write(supervisor,...args,two)]);
    assert.deepEqual(writes,[{suspended:true},{suspended:true}]);
    assert.equal((await db.query("select count(*) from lamthem.admin_journal where request_id=$1",[token])).rows[0].count,'1');
    await mustReject(write(supervisor,'suspend',worker.id,{suspended:false},'Autre test',token),'55000');
    await mustReject(contact(three,worker,"update lamthem.live_availability set ends_at=clock_timestamp()+interval '3 hours' where user_id=$1",[worker.id]));
    assert.equal((await db.query('select count(*) from auth.sessions where user_id=$1',[worker.id])).rows[0].count,'1');
    assert.equal((await db.query('select count(*) from lamthem.match_bookings where worker_id=$1',[worker.id])).rows[0].count,'2');
    assert.equal((await read(supervisor,'users',{id:worker.id})).available_until,null);
    await write(supervisor,'suspend',worker.id,{suspended:false});
    assert.ok((await read(supervisor,'users',{id:worker.id})).available_until);
    await contact(three,worker,"update lamthem.live_availability set ends_at=clock_timestamp()+interval '3 hours' where user_id=$1",[worker.id]);
  });
  await check('Notes publiées exclusivement, rôles séparés et signalement non destructif',async()=>{
    const published=await read(supervisor,'reviews');
    assert.equal(published.rows.length,2);
    assert.ok(published.rows.every(row=>row.invitation_id===receipt.ids[0]));
    assert.deepEqual(published.rows.map(row=>row.subject_role).sort(),['requester','worker']);
    await mustReject(write(supervisor,'review_flag',partial.ids[0],{author:requester.id,status:'flagged'}),'P0002');
    await write(supervisor,'review_flag',receipt.ids[0],{author:requester.id,status:'flagged'});
    assert.equal((await read(supervisor,'reviews',{status:'worker'})).rows[0].status,'flagged');
    assert.equal((await db.query("select stars from lamthem.reviews where invitation_id=$1 and author_id=$2",[receipt.ids[0],requester.id])).rows[0].stars,5);
  });
  await check('Incident et accès précis aux messages et photos avec journal',async()=>{
    const invitation=work.ids[0];
    assert.equal((await read(evidence,'incidents',{id:invitation,kind:'work'})).status,'new');
    await mustReject(rpc(one,evidence,'lamthem_admin_evidence_read',[invitation,'work',null]));
    await write(supervisor,'case_status',invitation,{kind:'work',status:'reviewing'});
    await mustReject(write(evidence,'evidence_grant',invitation,{kind:'work',minutes:10}),'55000');
    await write(evidence,'case_status',invitation,{kind:'work',status:'reviewing'});
    await write(evidence,'evidence_grant',invitation,{kind:'work',minutes:10});
    await mustReject(rpc(one,observer,'lamthem_admin_evidence_read',[invitation,'work',null]));
    await mustReject(rpc(one,evidence,'lamthem_admin_evidence_read',[foreign.ids[0],'work',null]));
    const rows=await rpc(one,evidence,'lamthem_admin_evidence_read',[invitation,'work',null]);
    assert.equal(rows.length,2);
    assert.ok(rows.every(r=>!Object.hasOwn(r,'photo_path')));
    await mustReject(rpc(one,evidence,'lamthem_admin_chat_asset',[invitation,'work',fixture.message]),'P0002');
    assert.ok((await rpc(one,evidence,'lamthem_admin_chat_asset',[invitation,'work',photo])).startsWith(invitation+'/'));
    await mustReject(contact(one,evidence,"select * from storage.objects where bucket_id='lamthem-chat-photos'").then(rows=>{
      assert.deepEqual(rows,[]);
      return contact(one,evidence,'select * from lamthem.chat_messages');
    }));
    const audit=(await read(supervisor,'journal')).rows.map(row=>row.action);
    for(const action of ['evidence_grant','evidence_read','evidence_photo']) assert.ok(audit.includes(action));
    await db.query('update lamthem.admin_evidence_grants set expires_at=statement_timestamp() where administrator=$1',[evidence.id]);
    await mustReject(rpc(one,evidence,'lamthem_admin_chat_asset',[invitation,'work',photo]));
    await write(evidence,'evidence_grant',invitation,{kind:'work',minutes:10});
    await db.query("select lamthem.admin_set_membership($1,$2,'evidence',false,'Révocation test')",[supervisor.id,evidence.id]);
    await mustReject(rpc(one,evidence,'lamthem_admin_evidence_read',[invitation,'work',null]));
    await db.query("select lamthem.admin_set_membership($1,$2,'evidence',true,'Renouvellement test')",[supervisor.id,evidence.id]);
    await mustReject(rpc(one,evidence,'lamthem_admin_evidence_read',[invitation,'work',null]));
  });

  const addStatements=async (invitation,kind)=>{
    for (const source of ['worker','requester']) await write(supervisor,'case_entry',invitation,{kind,source,body:'Lời trình bày đã ghi nhận từ bên liên quan.'});
  };
  await check('Résolution contradictoire, délai des évaluations et concurrence',async()=>{
    const invitation=work.ids[0];
    const progress=await rpc(one,worker,'lamthem_review',[worker.id,invitation]);
    assert.equal(progress.state,'pending_resolution');
    const data={kind:'work',decision:'work_established'};
    await mustReject(write(supervisor,'case_resolve',invitation,data),'55000');
    await addStatements(invitation,'work');
    const actions=await Promise.allSettled([
      write(supervisor,'case_resolve',invitation,data,'Rapport de réalisation motivé',randomUUID(),one),
      write(supervisor,'case_resolve',invitation,data,'Autre opération concurrente',randomUUID(),two),
    ]);
    assert.equal(actions.filter(a=>a.status==='fulfilled').length,1);
    assert.equal(actions.find(a=>a.status==='rejected').reason.code,'55000');
    const result=actions.find(a=>a.status==='fulfilled').value;
    const first=await rpc(one,worker,'lamthem_review',[worker.id,invitation]);
    assert.equal(first.state,'open');
    assert.equal(Date.parse(first.deadline)-Date.parse(result.review_opened_at),48*3600000);
    const original=(await read(supervisor,'incidents',{id:invitation,kind:'work'})).original;
    assert.match(original.reason,/Cần đối chiếu/);
    assert.equal((await db.query('select count(*) from lamthem.payments where invitation_id=$1',[invitation])).rows[0].count,'0');
    assert.equal((await db.query('select count(*) from lamthem.reviews where invitation_id=$1',[invitation])).rows[0].count,'0');
    assert.equal((await db.query('select work_confirmed_at from lamthem.recruitment_assignments where invitation_id=$1',[work.ids[1]])).rows[0].work_confirmed_at,null);
    assert.equal((await rpc(one,worker,'lamthem_review',[worker.id,invitation])).deadline,first.deadline);
  });
  await check('Interruption résolue, seuls les créneaux futurs concernés sont libérés',async()=>{
    const [invitation,together]=interruption.ids;
    await write(supervisor,'case_status',invitation,{kind:'interruption',status:'reviewing'});
    await addStatements(invitation,'interruption');
    const r=await write(supervisor,'case_resolve',invitation,{kind:'interruption',decision:'interruption_established'});
    assert.equal(r.released_slots,1);
    assert.ok(r.review_opened_at);
    const rows=(await db.query("select worker_id,count(*)::int n from lamthem.match_bookings where job_id=$1 group by worker_id order by worker_id",[interruption.job])).rows;
    assert.deepEqual(rows,[{worker_id:users.third.id,n:1},{worker_id:users.fourth.id,n:2}]);
    const untouched=(await db.query('select interruption_resolved_at from lamthem.recruitment_assignments where invitation_id=$1',[together])).rows[0];
    assert.ok(new Date(untouched.interruption_resolved_at)<new Date(r.at));
    assert.equal((await db.query('select count(*) from lamthem.payments where invitation_id=$1',[invitation])).rows[0].count,'0');
  });
  await check('Désaccord financier et proposition déclarative',async()=>{
    const invitation=partial.ids[0];
    const r=await read(supervisor,'incidents',{id:invitation,kind:'payment'});
    assert.equal(r.reports[0].received_vnd,100000);
    assert.equal(r.declared_vnd,140000);
    await write(supervisor,'case_status',invitation,{kind:'payment',status:'reviewing'});
    await write(supervisor,'case_entry',invitation,{kind:'payment',source:'financial_proposal',body:'Bản ghi đề xuất giữa hai bên',proposed_vnd:100000});
    await write(supervisor,'case_resolve',invitation,{kind:'payment',decision:'documented'});
    assert.equal((await db.query('select amount_vnd,received_at from lamthem.payments where invitation_id=$1',[invitation])).rows[0].amount_vnd,'140000');
    assert.equal((await db.query('select received_at from lamthem.payments where invitation_id=$1',[invitation])).rows[0].received_at,null);
  });
await check('Montant vu par les deux parties après interruption, hors règlement',async()=>{
    const i=interruption.ids[0];
    const participant=users.third;
    await rpc(one,participant,'lamthem_payment_write',[participant.id,i,'issue',null,'interrupted','Thảo luận khoản cần thanh toán',80000]);
    await write(supervisor,'case_status',i,{kind:'payment',status:'reviewing'});
    await write(supervisor,'case_entry',i,{kind:'payment',source:'worker',body:'Người làm đồng ý mức này',proposed_vnd:80000});
    await write(supervisor,'case_entry',i,{kind:'payment',source:'requester',body:'Người thuê đề xuất mức khác',proposed_vnd:60000});
    assert.equal((await read(supervisor,'incidents',{id:i,kind:'payment'})).recorded_agreement_vnd,null);
    await write(supervisor,'case_entry',i,{kind:'payment',source:'requester',body:'Người thuê đồng ý mức của người làm',proposed_vnd:80000});
    const agreement=await read(supervisor,'incidents',{id:i,kind:'payment'});
    assert.equal(agreement.recorded_agreement_vnd,80000);
    assert.equal(agreement.agreed_vnd,280000);
    assert.equal((await db.query('select received_at from lamthem.payments where invitation_id=$1',[i])).rows[0].received_at,null);
  });
  await check('Catalogue existant, libellés, synonymes, ordre et désactivation',async()=>{
    const catalogue=await read(supervisor,'catalog');
    assert.equal(catalogue.length,13);
    const food=catalogue.find(c=>c.id===category);
    const restaurant=food.activities.find(x=>x.id===a);
    const payload={kind:'activity',name_vi:restaurant.name_vi,active:true,sort_order:2,description_vi:'Phục vụ bàn',
      examples:['Mang món tới bàn'],synonyms:['Chạy bàn']};
    await write(supervisor,'catalogue',a,payload);
    let business=await rpc(one,requester,'lamthem_recruitment_catalogue',[requester.id]);
    assert.ok(business.catalogue.find(x=>x.code==='restaurant_service').synonyms.includes('Chạy bàn'));
    assert.equal((await read(supervisor,'catalog')).find(c=>c.id===category).activities.find(x=>x.code==='dishwashing').sort_order,1);
    await write(supervisor,'catalogue',a,{...payload,active:false});
    business=await rpc(one,requester,'lamthem_recruitment_catalogue',[requester.id]);
    assert.ok(!business.catalogue.some(x=>x.code==='restaurant_service'));
    assert.equal((await read(supervisor,'jobs',{id:work.job})).activity,restaurant.name_vi);
    await write(supervisor,'catalogue',a,payload);
    const categoryEdit={kind:'category',name_vi:'Nhà hàng và ẩm thực',active:true,sort_order:1,description_vi:'Nhóm nhà hàng',examples:[],synonyms:['Ẩm thực']};
    await write(supervisor,'catalogue',category,categoryEdit);
    assert.equal((await read(supervisor,'catalog'))[0].name_vi,'Nhà hàng và ẩm thực');
    const created=await write(supervisor,'catalogue',null,{...categoryEdit,sort_order:15,code:'fixture_new',name_vi:'Nhóm mới'});
    assert.equal(created.code,'fixture_new');
  });
  await check('Paramètres validés, persistance des estimations et journaux',async()=>{
    const r=await read(supervisor,'settings');
    assert.deepEqual([r.radius,r.coefficient,r.speed],[5000,1.3,25]);
    await mustReject(write(supervisor,'settings',null,{radius:5000,coefficient:-1,speed:25}),'22023');
    await write(supervisor,'settings',null,{radius:10000,coefficient:1.5,speed:28});
    assert.equal((await rpc(one,requester,'lamthem_recruitment_catalogue',[requester.id])).default_radius_m,10000);
    assert.equal((await db.query('select departure_eta_minutes,departure_eta_coefficient from lamthem.recruitment_assignments where invitation_id=$1',[receipt.ids[0]])).rows[0].departure_eta_minutes,2);
    assert.ok((await read(supervisor,'journal')).rows.some(x=>x.action==='settings' && x.old_state.coefficient===1.3 && x.new_state.coefficient===1.5));
  });
  await check('Mesures techniques disponibles, factures inconnues et deux Cron',async()=>{
    const result=await read(supervisor,'costs');
    assert.equal(result.operations.find(o=>o.operation==='parse_text').input_tokens,45);
    assert.equal(result.operations.find(o=>o.operation==='transcribe').audio_seconds,7.25);
    assert.equal(result.storage.find(o=>o.id==='lamthem-chat-photos').bytes,23000);
    assert.equal(result.route_api_cost_usd,0);
    assert.equal(result.shared_supabase_billing,null);
    assert.equal(result.stringee_billed_minutes,null);
    assert.equal(result.voice.pilot_enabled,false);
    assert.equal(result.cron.length,2);
    assert.ok(result.cron.every(c=>c.last_status==='succeeded' && !('command' in c)));
    await mustReject(rpc(one,worker,'lamthem_record_assist_metrics',['parse_text','gpt-6-luna',true,1,1,1,null]));
  });
  await check('Révocation en session et retrait du journal côté client',async()=>{
    await db.query("select lamthem.admin_set_membership($1,$2,'observer',false,'Retrait en session')",[supervisor.id,observer.id]);
    await mustReject(read(observer,'overview'));
    await mustReject(contact(one,supervisor,"update lamthem.admin_journal set reason='modification'"));
    await mustReject(contact(one,supervisor,"delete from lamthem.admin_review_flags"));
    assert.equal((await db.query('select count(*) from public.home_ai_fixture')).rows[0].count,'2');
  });
  return checks;
}
