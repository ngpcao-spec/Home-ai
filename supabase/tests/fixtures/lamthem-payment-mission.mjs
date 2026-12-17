import { randomUUID } from 'node:crypto';

// Fixtures are loaded by the isolated PostgreSQL and browser harnesses.
export async function paymentMission(db, { requester, workers, pay = 35000, mode = 'hourly',
  days = 1, hours = 4, daysAgo = 2, description = 'RECETTE P12 · Phục vụ nhà hàng', lifecycle = 'confirmed' }) {
  const job = randomUUID();
  const wave = randomUUID();
  await db.query(
    `with times as (
       select (((now() at time zone $1)::date - $2::integer - n)::timestamp + time '18:00') at time zone $1 as starts
       from generate_series(0,$3::integer-1) n
     ), slots as (
       select starts,starts+make_interval(hours=>$4::integer) as ends from times
     )
     insert into lamthem.jobs(id,requester_id,description,activity_id,headcount,timing,mode,pay_type,pay_vnd,
       requirements,notes,draft_slots,state,version,last_request_key,last_request_hash)
     select $5,$6,$7,(select id from lamthem.activities where code='restaurant_service'),$8,'planned','manual',
       $9,$10,jsonb_build_object('text',''),'',
       jsonb_agg(jsonb_build_object('day',to_char(starts at time zone $1,'YYYY-MM-DD'),
         'start',to_char(starts at time zone $1,'HH24:MI'),'end',to_char(ends at time zone $1,'HH24:MI')) order by starts),
       'confirmed',1,$5,decode('01','hex') from slots`,
    ['Asia/Ho_Chi_Minh',daysAgo,days,hours,job,requester,description,workers.length,mode,pay],
  );
  await db.query("insert into lamthem.job_locations values($1,'Nha Trang','Địa chỉ mẫu tại Nha Trang','')",[job]);
  await db.query(`insert into lamthem.job_slots select j.id,
    ((s->>'day')||'T'||(s->>'start')||':00+07:00')::timestamptz,
    ((s->>'day')||'T'||(s->>'end')||':00+07:00')::timestamptz
    from lamthem.jobs j,jsonb_array_elements(j.draft_slots) s where j.id=$1`,[job]);
  await db.query('insert into lamthem.invitation_recruitments(job_id,job_revision,terms) values($1,1,lamthem.invitation_terms($1))',[job]);
  await db.query("insert into lamthem.invitation_waves values ($1,$2,decode('01','hex'),'{}')",[job,wave]);
  const ids = [];
  for (const worker of workers) {
    const invitation = randomUUID();
    await db.query(
      "insert into lamthem.invitations(id,job_id,wave_key,worker_id,radius,distance_m,state,sent_at,expires_at,decided_at) "
      + "select $1,$2,$3,$4,'5000',1500,'accepted',min(starts_at)-interval '2h',min(starts_at)-interval '5 minutes',"
      + "min(starts_at)-interval '10 minutes' from lamthem.job_slots where job_id=$2",[invitation,job,wave,worker],
    );
    // Real phase 9 transitions are tested separately. Insert complete historical timelines here without changing the clock.
    await db.query('insert into lamthem.recruitment_assignments(invitation_id,confirmed_at,arrived_at,work_started_at,work_reported_at,'
      + 'work_confirmed_at,interruption_at,interruption_by,interruption_reason,interruption_decision,interruption_resolved_at,cancelled_at) '
      + "select $1,min(starts_at)-interval '10 minutes',min(starts_at),min(starts_at),"
      + "case when $4 in ('confirmed','reported') then max(ends_at) end,"
      + "case when $4='confirmed' then max(ends_at)+interval '1 second' end,"
      + "case when $4='interrupted' then min(starts_at)+interval '1 hour' end,"
      + "case when $4='interrupted' then $3::uuid end,"
      + "case when $4='interrupted' then 'Gián đoạn thử nghiệm' end,"
      + "case when $4='interrupted' then 'agreed' end,"
      + "case when $4='interrupted' then min(starts_at)+interval '90 minutes' end,null "
      + "from lamthem.job_slots where job_id=$2",[invitation,job,worker,lifecycle]);
    await db.query('insert into lamthem.match_bookings(worker_id,job_id,starts_at,ends_at) '
      + 'select $1,job_id,starts_at,ends_at from lamthem.job_slots where job_id=$2',[worker,job]);
    ids.push(invitation);
  }
  return { job, ids };
}
