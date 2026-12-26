
import { createAuthGateway, readOAuthReturn } from '../services/account-auth.js';
import { action, box, detail, empty, escape, icon, label, makeTable, modules, n, pairs, ref, tag, time, view, vnd } from './views.js';

const root = document.getElementById('stage');
const navigation = document.getElementById('navigation');
const account = document.getElementById('account');
const drawer = document.getElementById('drawer');
const drawerTitle = document.getElementById('drawer-title');
const drawerBody = document.getElementById('drawer-body');
const menu = document.getElementById('menu');
let storageKey = 'lamthem.admin.auth.v1';
const narrow = matchMedia('(max-width: 860px)');
const paged = new Set(['users','jobs','incidents','reviews']);
const dated = new Set(['overview','jobs','incidents','reviews','costs']);
const presets = [['1','Hôm nay'],['7','7 ngày'],['30','30 ngày'],['custom','Tùy chọn']];
const jobStates = ['recruiting','upcoming','working','waiting','completed','cancelled','interrupted','disputed'];
const caseStates = ['new','reviewing','waiting','resolved','closed'];
const reasons = {
  LAMTHEM_ADMIN_DENIED: 'Tài khoản này không có quyền truy cập.',
  LAMTHEM_ADMIN_NOT_FOUND: 'Không tìm thấy hồ sơ phù hợp.',
  LAMTHEM_ADMIN_INPUT: 'Vui lòng kiểm tra thông tin đã nhập.',
  LAMTHEM_ADMIN_CONFLICT: 'Trạng thái đã thay đổi hoặc hành động hiện không được phép.',
  LAMTHEM_ADMIN_STATEMENTS_REQUIRED: 'Hãy lưu lời trình bày của cả hai bên trước khi ra quyết định.',
  '23505': 'Mã hoặc thứ tự này đã được sử dụng. Hãy chọn giá trị khác.',
  '22007': 'Ngày đã nhập chưa hợp lệ.',
  '22023': 'Vui lòng kiểm tra thông tin đã nhập.',
  '22P02': 'Vui lòng kiểm tra định dạng đã nhập.',
};

const permissions = new Set();
const filters = new Map();
const photos = new Set();
let client, auth, session, current, snapshot, generation = 0, identity = 0, drawerGeneration = 0;
let activeDialog, signOutRequested = false;
const has = permission => permissions.has(permission);
const canSee = () => Object.keys(modules).filter(has);

menu.innerHTML = icon('menu');
document.getElementById('time-zone').innerHTML = icon('clock') + '<span>Giờ Việt Nam</span>';
drawer.querySelector('[data-action="close"]').innerHTML = icon('close');

function today() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit' }).format(new Date());
}
function range(days) {
  const to = today();
  const from = new Date(to + 'T12:00:00Z');
  from.setUTCDate(from.getUTCDate()-Number(days)+1);
  return { from:from.toISOString().slice(0,10),to };
}
function scope(module = current) {
  if (!filters.has(module)) filters.set(module,{ ...range(7), period:'7', limit:18, offset:0 });
  return filters.get(module);
}
const attr = (key,value) => `data-${key}="${escape(value)}"`;
const input = (text, key, value = '', options = '') => `<label class="label"><span>${escape(text)}</span>
  <input name="${key}" value="${escape(value)}" ${options}></label>`;
const checkbox = (text, key, checked) => `<label class="label horizontal"><input name="${key}" type="checkbox" ${checked ? 'checked' : ''}>
  <span>${escape(text)}</span></label>`;
const option = (value, text, selected) => `<option value="${escape(value)}"${value===selected ? ' selected' : ''}>${escape(text)}</option>`;
const select = (text, key, values, selected) => `<label class="label"><span>${escape(text)}</span>
  <select name="${key}">${values.map(([value, name]) => option(value,name,selected)).join('')}</select></label>`;
const textarea = (text, key, value = '', maximum = 2000) => `<label class="label"><span>${escape(text)}</span>
  <textarea name="${key}" rows="3" maxlength="${maximum}" minlength="3">${escape(value)}</textarea></label>`;
const cleanLabel = values => [['','Tất cả'],...values.map(value => [value,label(value)])];

async function rpc(name, params) {
  const { data, error } = await client.rpc(name,params);
  if (error) throw error;
  return data;
}
const read = (module, params = {}) => rpc('lamthem_admin_read',{p_module:module,p_filters:params});
const write = (a,id,data,reason,key) => a === 'recruitment_activities'
  ? rpc('lamthem_admin_recruitment_activity_defaults',{p_codes:data.codes,p_reason:reason,p_request_id:key})
  : rpc('lamthem_admin_write',{p_action:a,p_target:id || null,p_data:data,p_reason:reason,p_request_id:key});
const denied = error => ['42501','LAMTHEM_ADMIN_DENIED','PGRST301'].includes(error?.code) || error?.message === 'LAMTHEM_ADMIN_DENIED';
const problem = error => reasons[error?.message] || reasons[error?.code] || 'Có lỗi kết nối. Vui lòng thử lại.';

function clearPhotos() {
  for (const url of photos) URL.revokeObjectURL(url);
  photos.clear();
}
function closeDrawer() {
  drawerGeneration++;
  if (drawer.open) drawer.close();
  drawerBody.replaceChildren();
  activeDialog = null;
  clearPhotos();
}
drawer.addEventListener('close',() => {
  if (drawer.open) return;
  drawerGeneration++;
  activeDialog = null;
  drawerBody.replaceChildren();
  clearPhotos();
});
function showDrawer(title, content, context) {
  clearPhotos();
  activeDialog = context;
  drawerTitle.textContent = title;
  drawerBody.innerHTML = content;
  if (!drawer.open) drawer.showModal();
}

function setMenu(open) {
  document.documentElement.classList.toggle('rail-open',narrow.matches && open);
  document.documentElement.classList.toggle('rail-compact',!narrow.matches && !open);
  menu.setAttribute('aria-expanded',String(open));
}
setMenu(!narrow.matches);
narrow.addEventListener('change',() => setMenu(!narrow.matches));

function renderNavigation() {
  navigation.innerHTML = canSee().map(key => {
    const [title,,symbol] = modules[key];
    return `<button type="button" data-action="module" data-module="${key}" ${current===key ? 'aria-current="page"' : ''}
      title="${title}" aria-label="${title}">${icon(symbol)}<span class="nav-label">${title}</span></button>`;
  }).join('');
  account.innerHTML = session ? `<strong>${escape(session.user?.user_metadata?.full_name || 'Tài khoản Google')}</strong>
    <button type="button" data-action="logout" aria-label="Đăng xuất" title="Đăng xuất">${icon('logout')}<span class="nav-label">Đăng xuất</span></button>` : '';
}

function gate(text, signIn) {
  root.innerHTML = `<section class="box auth"><h1>Quản trị Làm Thêm</h1>
    <p class="hint">${escape(text)}</p>${signIn ? action('Đăng nhập bằng Google','login','','primary') :
    session ? action('Đăng xuất','logout') : ''}</section>`;
}

async function changeSession(value) {
  const marker = ++identity;
  generation++;
  session = value;
  permissions.clear();
  filters.clear();
  current = undefined;
  snapshot = undefined;
  closeDrawer();
  renderNavigation();
  if (!value) { gate('Dành cho tài khoản có quyền quản trị Làm Thêm.',true); return; }
  gate('Đang kiểm tra quyền quản trị…',false);
  try {
    const access = await read('access');
    if (marker !== identity) return;
    for (const permission of access.permissions) permissions.add(permission);
    const requested = location.hash.slice(1);
    await load(has(requested) && modules[requested] ? requested : canSee()[0]);
  } catch (error) {
    if (marker === identity) gate(problem(error),false);
  }
}

async function permissionRefresh() {
  if (!session || !current || document.visibilityState === 'hidden') return;
  const marker = identity;
  try {
    const access = await read('access');
    if (marker !== identity) return;
    if (access.permissions.length !== permissions.size || access.permissions.some(p => !has(p))) {
      await changeSession(session);
    }
  } catch (error) {
    if (marker === identity && denied(error)) {
      await changeSession(session);
    }
  }
}
window.addEventListener('focus',permissionRefresh);
document.addEventListener('visibilitychange',permissionRefresh);
addEventListener('hashchange',() => {
  const page = location.hash.slice(1);
  if (page !== current && Object.hasOwn(modules,page) && has(page)) void load(page);
});

function filterBar() {
  if (!dated.has(current) && !paged.has(current)) return '';
  const f = scope();
  const period = dated.has(current) ? `<div class="dates" aria-label="Khoảng thời gian">${presets.map(([key,name]) =>
    `<button type="button" data-action="period" data-period="${key}" aria-pressed="${String(key===f.period)}">${name}</button>`).join('')}</div>` : '';
  const calendar = dated.has(current) && f.period==='custom'
    ? input('Từ ngày','from',f.from,'type="date" required')+input('Đến ngày','to',f.to,'type="date" required') : '';
  const search = paged.has(current) ? input('Tìm kiếm','q',f.q,'type="search" maxlength="120" placeholder="Tên hoặc mã"') : '';
  const choices = {
    users: () => select('Tài khoản','status',[['','Tất cả'],['active','Hoạt động'],['suspended','Tạm ngưng']],f.status),
    jobs: () => select('Trạng thái','status',cleanLabel(jobStates),f.status)+
      input('Hoạt động','activity',f.activity,'maxlength="120"')+input('Người thuê','requester',f.requester,'maxlength="120"')+
      input('Người làm','worker',f.worker,'maxlength="120"')+checkbox('Có sự cố','dispute',f.dispute),
    incidents: () => select('Trạng thái','status',cleanLabel(caseStates),f.status)+select('Loại sự cố','kind',cleanLabel(['work','interruption','payment']),f.kind),
    reviews: () => select('Vai trò','status',cleanLabel(['worker','requester']),f.status),
  };
  const recipe = ['overview','jobs','incidents','reviews'].includes(current) ? checkbox('Chỉ xem dữ liệu kiểm thử','recipe',f.recipe) : '';
  return `<form class="box filters" id="filters" aria-label="Bộ lọc">
    ${period}${calendar}${search}${choices[current]?.() || ''}${recipe}
    <button class="btn push" type="submit">Áp dụng</button></form>`;
}

function render(content, paginated = false) {
  const [title,sub] = modules[current];
  const f = scope();
  root.setAttribute('aria-busy','false');
  root.innerHTML = `<div class="page-heading"><div><h1>${title}</h1><p class="hint">${sub}</p></div>
    ${action(icon('reload')+' <span>Làm mới</span>','refresh','','btn-icon')}</div>
    ${filterBar()}${f.recipe ? '<p class="notice">Đang xem dữ liệu kiểm thử đã được xác minh.</p>' : ''}
    <div class="status-area" role="status"></div><div id="view">${content}</div>
    ${paginated ? pagination(f,snapshot) : ''}`;
}
function pagination(f,data) {
  return `<div class="actions pagination"><span class="meta">Trang ${Math.floor(f.offset/f.limit)+1} · ${n(data.rows.length)} kết quả</span>
    <div class="actions">${f.offset ? action('Trang trước','page-back') : ''}${data.has_more ? action('Trang sau','page-next') : ''}</div></div>`;
}
async function load(module = current) {
  if (!module || !has(module)) { gate('Tài khoản này chưa được phân quyền vào mô-đun.',false); return; }
  const marker = ++generation;
  const changed = current !== module;
  current = module;
  if (location.hash.slice(1)!==module) history.replaceState(null,'','#'+module);
  if (changed) render(empty('Đang tải dữ liệu…'));
  renderNavigation();
  root.setAttribute('aria-busy','true');
  try {
    const options = scope(module);
    const rs = await read(module,options);
    if (module === 'costs') rs.push = await rpc('lamthem_push_admin', { p_from: options.from, p_to: options.to }).catch(() => null);
    if (marker !== generation) return;
    snapshot = rs;
    render(view(module,rs,has),paged.has(module));
  } catch (error) {
    if (marker !== generation) return;
    snapshot = null;
    if (denied(error)) { await changeSession(session); return; }
    render(`<p class="notice warn" role="alert">${escape(problem(error))}</p>`);
  }
}
function markMessage(text) {
  const node = root.querySelector('.status-area');
  if (node) node.innerHTML = `<p class="notice">${escape(text)}</p>`;
}
function applyFilters(form) {
  const values = Object.fromEntries(new FormData(form));
  const f = scope();
  for (const key of ['recipe','dispute']) f[key] = values[key]==='on';
  for (const key of ['q','status','kind','activity','requester','worker','from','to']) {
    if (key in values) f[key]=values[key];
  }
  f.offset=0;
}

async function detailRead(title, module, args, make, kind) {
  const marker = ++drawerGeneration;
  showDrawer(title,empty('Đang tải dữ liệu…'),{kind,id:args.id,caseKind:args.kind});
  try {
    const data = await read(module,args);
    if (marker !== drawerGeneration) return;
    showDrawer(title,data ? make(data) : empty('Không tìm thấy hồ sơ.'),{kind,id:args.id,caseKind:args.kind,data});
  } catch (error) {
    if (marker !== drawerGeneration) return;
    if (denied(error)) void permissionRefresh();
    showDrawer(title,empty(problem(error)));
  }
}

function userDetail(row) {
  return `<section class="section"><h3>${escape(row.name || 'Chưa có tên')}</h3><div class="long-id">${escape(row.id)}</div>
    ${pairs([['Đăng ký',time(row.registered)],['Hồ sơ',row.complete ? 'Đầy đủ' : 'Chưa đầy đủ'],
      ['Trạng thái Làm Thêm',row.suspended ? 'Tạm ngưng' : 'Hoạt động'],['Sẵn sàng đến',time(row.available_until)],
      ['Ngày có lịch trong tuần',n(row.weekly_days)],['Ngoại lệ sắp tới',n(row.upcoming_exceptions)],
      ['Hoạt động',row.activities?.join(', ') || '—'],['Điểm người làm',n(row.ratings?.worker?.average)],
      ['Điểm người thuê',n(row.ratings?.requester?.average)],['Số việc đã nhận',n(row.assignments)],['Số yêu cầu đã đăng',n(row.jobs_posted)],
      ['Số sự cố',n(row.incidents)]])}
    ${has('suspend') ? `<div class="actions">${action(row.suspended ? 'Kích hoạt lại Làm Thêm' : 'Tạm ngưng Làm Thêm','user-suspend',
      attr('id',row.id),row.suspended ? '' : 'alert')}</div>` : ''}</section>`;
}
function jobDetail(row) {
  return `<section class="section"><h3>${escape(row.activity)}</h3><div class="long-id">${escape(row.id)}</div>
    ${pairs([['Người thuê',row.requester],['Khu vực',row.area],['Trạng thái',label(row.status)],
      ['Phương thức tuyển',label(row.mode)],['Chỗ đã xác nhận',`${n(row.filled)} / ${n(row.headcount)}`],
      ['Thù lao một người',vnd(row.individual_vnd)],['Ngân sách dự kiến',vnd(row.planned_vnd)]])}</section>
    <section class="section"><h3>Khung giờ</h3>${row.slots.length ? `<ul class="case-log">${row.slots.map(slot =>
      `<li>${time(slot.start)} – ${time(slot.end)}</li>`).join('')}</ul>` : empty()}</section>
    <section class="section"><h3>Lời mời và phân công</h3>${pairs(Object.entries(row.invitation_counts).map(([key,count]) => [label(key),n(count)]))}
    ${row.offers_truncated ? '<p class="meta">Hiển thị 100 lời mời gần nhất.</p>' : ''}
    ${row.offers.map(o => `<details class="section"><summary>${escape(o.worker || 'Người làm')} · ${escape(label(o.invitation_status))}</summary>
      ${pairs([['Phân công',label(o.assignment)],['Thanh toán',label(o.payment)],['Ngày gửi',time(o.sent)],['Phản hồi',time(o.decided)]])}
      ${o.events.length ? `<ul class="case-log">${o.events.map(event => `<li>${escape(label(event.kind))} · ${time(event.happened_at)}</li>`).join('')}</ul>` : ''}
      ${has('incidents') && o.incidents.length ? `<div class="actions">${o.incidents.map(kind =>
        action(escape(label(kind)),'incident',attr('id',o.invitation_id)+' '+attr('kind',kind))).join('')}</div>` : ''}</details>`).join('')}</section>`;
}
function caseDetail(row) {
  const modifiable = !['resolved','closed'].includes(row.status);
  const ability = has('casework');
  const parameters = attr('id',row.invitation)+' '+attr('kind',row.kind);
  return `<section class="section"><h3>${escape(label(row.kind))}</h3><div class="long-id">${escape(row.invitation)}</div>
    ${pairs([['Trạng thái',label(row.status)],['Yêu cầu',row.job],['Hoạt động',row.activity],['Người thuê',row.requester],['Người làm',row.worker],
      ['Phụ trách',row.administrator || 'Chưa phân công'],['Ngày báo cáo',time(row.reported_at)],['Quyết định',label(row.decision)]])}</section>
    <section class="section"><h3>Thông tin báo cáo</h3>
      ${row.original?.reason ? `<p>${escape(row.original.reason)}</p>` : ''}
      ${row.original?.initial_reason ? `<p>${escape(row.original.initial_reason)}</p>` : ''}
      ${row.kind==='payment' ? pairs([['Mức thỏa thuận',vnd(row.agreed_vnd)],['Đã báo thanh toán',vnd(row.declared_vnd)],
        ['Mức hai bên cùng khai báo',vnd(row.recorded_agreement_vnd)]]) : ''}
      ${row.reports.map(report => `<p><strong>${escape(label(report.role))}</strong> · ${time(report.at)} · ${escape(label(report.reason))}
        ${report.received_vnd == null ? '' : `· ${vnd(report.received_vnd)}`}<br>${escape(report.note)}</p>`).join('')}</section>
    <section class="section"><h3>Nhật ký xử lý</h3>
      ${row.entries.length || row.decisions.length ? `<ul class="case-log">
        ${row.entries.map(entry => `<li><strong>${escape(label(entry.source))}</strong> · ${escape(entry.author)} · ${time(entry.created_at)}
          <p>${escape(entry.body)}</p>${entry.proposed_vnd == null ? '' : `<small>${vnd(entry.proposed_vnd)}</small>`}</li>`).join('')}
        ${row.decisions.map(entry => `<li><strong>${escape(label(entry.new_state.decision || entry.new_state.status))}</strong> · ${time(entry.happened_at)}
          <p>${escape(entry.reason)}</p></li>`).join('')}</ul>` : empty('Chưa có ghi chép xử lý.')}
      <div class="actions">
        ${ability && row.status!=='closed' ? action('Đổi trạng thái','case-status',parameters) : ''}
        ${ability && modifiable ? action('Ghi vào hồ sơ','case-entry',parameters) : ''}
        ${has('resolve') && ['reviewing','waiting'].includes(row.status) ? action('Ghi quyết định','case-resolve',parameters,'primary') : ''}
        ${has('evidence') && row.assigned_to_me && ['reviewing','waiting'].includes(row.status) ? action('Cấp quyền xem bằng chứng','evidence-grant',parameters) +
          action('Xem bằng chứng','evidence',parameters) : ''}
      </div></section>`;
}
const detailUser = id => detailRead('Hồ sơ người dùng','users',{id},userDetail,'user');
const detailJob = id => detailRead('Chi tiết yêu cầu','jobs',{id},jobDetail,'job');
const detailCase = (id,kind) => detailRead('Hồ sơ sự cố','incidents',{id,kind},caseDetail,'incident');

function edit(title, markup, actionName, id, transform, after, caption = '') {
  drawerGeneration++;
  showDrawer(title,`${caption ? `<p class="notice">${escape(caption)}</p>` : ''}<form class="form" id="operation">
    ${markup}${input('Lý do ghi nhật ký','reason','','required minlength="3" maxlength="500"')}
    <p class="form-error" role="alert" hidden></p><div class="actions">
    <button class="btn primary" type="submit">Xác nhận</button>${action('Quay lại','close')}</div></form>`,
    {operation:{name:actionName,id,transform,after}});
}
async function doOperation(form) {
  const op = activeDialog?.operation;
  if (!op || op.inFlight) return;
  const marker = drawerGeneration;
  const errorBox = form.querySelector('.form-error');
  const button = form.querySelector('[type="submit"]');
  const fields = Object.fromEntries(new FormData(form));
  const data = op.transform(fields);
  const fingerprint = JSON.stringify([data,fields.reason]);
  if (fingerprint!==op.fingerprint) op.key = crypto.randomUUID();
  op.fingerprint = fingerprint;
  op.inFlight = true;
  button.disabled = true;
  errorBox.hidden = true;
  try {
    await write(op.name,op.id,data,fields.reason,op.key);
    if (marker !== drawerGeneration) return;
    closeDrawer();
    await load();
    markMessage('Đã lưu thay đổi.');
    if (op.after) await op.after();
  } catch (error) {
    if (marker !== drawerGeneration) return;
    errorBox.textContent = problem(error);
    errorBox.hidden = false;
    if (denied(error)) void permissionRefresh();
  } finally {
    op.inFlight = false;
    button.disabled = false;
  }
}

function editCase(key,id,kind) {
  const operation = key.replaceAll('-','_');
  const next = () => detailCase(id,kind);
  const existing = activeDialog?.data;
  if (key==='case-status') {
    const choices = existing?.status==='resolved' ? ['closed'] : ['reviewing','waiting'];
    edit('Cập nhật trạng thái',select('Trạng thái','status',choices.map(s=>[s,label(s)]),existing?.status),
      operation,id,f=>({kind,status:f.status}),next);
  } else if (key==='case-entry') {
    const options = ['internal','requester','worker',...(kind==='payment' ? ['financial_proposal'] : [])];
    edit('Bổ sung hồ sơ',select('Nguồn thông tin','source',options.map(s=>[s,label(s)]),'internal')+textarea('Nội dung','body')+
      (kind==='payment' ? input('Số tiền đề xuất hoặc được khai báo (₫)','proposed_vnd','','type="number" min="0" step="1" max="9007199254740991"') : ''),
      operation,id,f=>({kind,source:f.source,body:f.body,proposed_vnd:f.proposed_vnd || null}),next,
      'Ghi rõ nguồn lời trình bày. Có thể lưu mức cùng khai báo khi công việc bị gián đoạn.');
  } else if (key==='case-resolve') {
    const decision = {work:'work_established',interruption:'interruption_established',payment:'documented'}[kind];
    edit('Quyết định xử lý',`<p>${escape(label(decision))}</p>`,operation,id,()=>({kind,decision}),next,
      kind==='payment' ? 'Chỉ ghi nhận việc xử lý hồ sơ. Trạng thái thanh toán do hai bên xác nhận.' :
      'Cần lời trình bày của hai bên. Quyết định có thể mở thời hạn đánh giá theo quy tắc hiện hành.');
  } else {
    edit('Quyền xem bằng chứng',input('Thời hạn (phút)','minutes',15,'type="number" min="1" max="60" required'),
      operation,id,f=>({kind,minutes:f.minutes}),()=>showEvidence(id,kind),'Chỉ áp dụng cho hồ sơ này. Mỗi lần truy cập được ghi nhật ký.');
  }
}

async function showEvidence(id,kind,message) {
  const marker = ++drawerGeneration;
  const selector = `<form class="actions" id="evidence-select" ${attr('id-case',id)} ${attr('kind',kind)}>
    ${input('Mã tin nhắn','message',message,'inputmode="numeric" pattern="[1-9][0-9]{0,18}"')}
    <button class="btn" type="submit">Tìm trong hồ sơ</button></form>`;
  showDrawer('Bằng chứng trao đổi',selector+empty('Đang tải dữ liệu…'));
  try {
    const rows = await rpc('lamthem_admin_evidence_read',{p_invitation:id,p_kind:kind,p_message:message || null});
    if (marker!==drawerGeneration) return;
    showDrawer('Bằng chứng trao đổi',`${selector}${rows.length ? `<ol class="case-log">${rows.map(row => `<li>
      <strong>${escape(label(row.source))}</strong> · ${time(row.created_at)} · #${n(row.id)}
      <p>${escape(row.body)}</p>${row.photo ? `<div>${action('Xem ảnh','evidence-photo',
        attr('id',id)+' '+attr('kind',kind)+' '+attr('message',row.id))}</div>` : ''}</li>`).join('')}</ol>` : empty('Chưa có trao đổi phù hợp.')}
      ${action('Về hồ sơ','incident',attr('id',id)+' '+attr('kind',kind))}`);
  } catch (error) {
    if (marker===drawerGeneration) showDrawer('Bằng chứng trao đổi',selector+empty(problem(error))+
      action('Về hồ sơ','incident',attr('id',id)+' '+attr('kind',kind)));
  }
}
async function showPhoto(button) {
  if (button.disabled) return;
  const marker = drawerGeneration;
  button.disabled = true;
  try {
    const { data, error } = await client.functions.invoke('lamthem-admin-evidence',{
      body:{invitation:button.dataset.id,kind:button.dataset.kind,message:button.dataset.message},
    });
    if (error || !(data instanceof Blob) || data.type!=='application/octet-stream') throw error || new Error();
    if (marker!==drawerGeneration || !button.isConnected) return;
    const url = URL.createObjectURL(new Blob([data],{type:'image/jpeg'}));
    photos.add(url);
    const img = document.createElement('img');
    img.alt = 'Ảnh bằng chứng trong hồ sơ';
    img.src = url;
    button.replaceWith(img);
  } catch {
    if (marker===drawerGeneration && button.isConnected) button.textContent = 'Thử lại tải ảnh';
  } finally { button.disabled = false; }
}
function editCatalog(key,id) {
  const isCategory = key.startsWith('category');
  const editing = key.endsWith('edit');
  const item = editing ? (isCategory ? snapshot?.find(c=>c.id===id) :
    snapshot?.flatMap(c=>c.activities).find(a=>a.id===id)) : null;
  const inputRows = input('Tên tiếng Việt','name_vi',item?.name_vi,'required minlength="2" maxlength="100"')+
    (editing ? '' : input('Mã cố định','code','','required pattern="[a-z][a-z0-9_]{1,39}"'))+
    input('Thứ tự','sort_order',item?.sort_order || '', 'required type="number" min="1" max="30000"')+
    checkbox('Đang hoạt động','active',item?.active ?? true)+textarea('Mô tả','description_vi',item?.description_vi,500)+
    textarea('Ví dụ, mỗi dòng một mục','examples',item?.examples?.join('\n'))+
    textarea('Từ đồng nghĩa, mỗi dòng một mục','synonyms',item?.synonyms?.join('\n'));
  const split = text => text.split('\n').map(s=>s.trim()).filter(Boolean);
  edit(editing ? 'Chỉnh sửa danh mục' : 'Thêm vào danh mục',inputRows,'catalogue',editing ? id : null,f=>({
    kind:isCategory ? 'category' : 'activity', category_id:!editing && !isCategory ? id : null, code:f.code,
    name_vi:f.name_vi,sort_order:f.sort_order,active:f.active==='on',description_vi:f.description_vi,
    examples:split(f.examples),synonyms:split(f.synonyms),
  }));
}
function editSettings() {
  if (!snapshot) return;
  edit('Chỉnh sửa tham số',select('Bán kính mặc định','radius',[1,3,5,10,15,20].map(km => [String(km*1000),km+' km']),String(snapshot.radius))+
    input('Hệ số khoảng cách','coefficient',snapshot.coefficient,'type="number" min="1" max="3" step="0.001" required')+
    input('Tốc độ trung bình (km/h)','speed',snapshot.speed,'type="number" min="1" max="120" step="0.01" required'),
    'settings',null,f=>({radius:f.radius,coefficient:f.coefficient,speed:f.speed}),null,
    'Thay đổi có hiệu lực với lần tìm phù hợp hoặc ước tính mới. Lịch sử được giữ nguyên.');
}
async function editRecruitmentActivities() {
  const title = 'Đổi gợi ý tuyển dụng ban đầu';
  const marker = ++drawerGeneration;
  showDrawer(title,empty('Đang tải dữ liệu…'));
  try {
    const { defaults,activities } = await rpc('lamthem_admin_recruitment_activity_options',{});
    if (marker !== drawerGeneration) return;
    const choices = [['','Chọn hoạt động'], ...activities.map(item => [item.code,item.label])];
    const fields = defaults.map((code,index) =>
      select('Hoạt động '+(index+1),'suggestion_'+index,choices,code)).join('');
    edit(title,fields,'recruitment_activities',null,f=>({
      codes:defaults.map((_,index)=>f['suggestion_'+index]),
    }),null,'Chọn sáu hoạt động khác nhau theo thứ tự hiển thị.');
  } catch (error) {
    if (marker !== drawerGeneration) return;
    if (denied(error)) void permissionRefresh();
    showDrawer(title,empty(problem(error)));
  }
}

async function journal(offset = 0) {
  const f = { ...scope('settings'), ...range(30), offset };
  const version = ++drawerGeneration;
  showDrawer('Nhật ký quản trị',empty('Đang tải dữ liệu…'));
  try {
    const data = await read('journal',f);
    if (version!==drawerGeneration) return;
    const controls = `<div class="actions pagination">${offset ? action('Trang trước','journal-page',attr('offset',offset-f.limit)) : ''}
      ${data.has_more ? action('Trang sau','journal-page',attr('offset',offset+f.limit)) : ''}</div>`;
    showDrawer('Nhật ký quản trị',makeTable('30 ngày gần nhất',['Thời gian','Quản trị viên','Hành động','Thay đổi'],
      data.rows.map(row=>[time(row.happened_at),escape(row.actor),`${escape(label(row.action))}<small>${ref(row.resource_id)}</small>`,
        `<details><summary>${escape(row.reason)}</summary>
        <p><small>Trước</small>${escape(JSON.stringify(row.old_state))}</p>
        <p><small>Sau</small>${escape(JSON.stringify(row.new_state))}</p></details>`]))+controls);
  } catch (error) {
    if (version===drawerGeneration) showDrawer('Nhật ký quản trị',empty(problem(error)));
  }
}

async function login(button) {
  if (!auth || button.disabled) return;
  button.disabled = true;
  try { location.assign(await auth.beginGoogle()); }
  catch (error) { gate(problem(error),true); }
}
async function logout() {
  if (!session || signOutRequested) return;
  signOutRequested=true;
  try {
    await changeSession(null);
    await auth.signOut();
  } catch {
    // Old requests and content are already gone. Retry from a fresh administration session.
    for (const key of [storageKey,storageKey+'-code-verifier',storageKey+'-user']) localStorage.removeItem(key);
    location.reload();
  } finally { signOutRequested=false; }
}

document.addEventListener('submit',event => {
  const form = event.target;
  event.preventDefault();
  if (form.id==='filters') { applyFilters(form); void load(); }
  if (form.id==='operation') void doOperation(form);
  if (form.id==='evidence-select') {
    const { idCase,kind } = form.dataset;
    void showEvidence(idCase,kind,new FormData(form).get('message'));
  }
});
document.addEventListener('change',event => {
  if (event.target.closest('#filters') && ['recipe','dispute','status','kind'].includes(event.target.name)) {
    applyFilters(event.target.form);
    void load();
  }
});
document.addEventListener('click',event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action:key,id,module,period,kind,author,offset } = button.dataset;
  switch (key) {
    case 'menu': setMenu(menu.getAttribute('aria-expanded') !== 'true'); break;
    case 'menu-close': setMenu(false); break;
    case 'login': void login(button); break;
    case 'logout': void logout(); break;
    case 'module':
      closeDrawer(); if (narrow.matches) setMenu(false); void load(module); break;
    case 'close': closeDrawer(); break;
    case 'refresh': void load(); break;
    case 'period': {
      const f = scope();
      applyFilters(root.querySelector('#filters'));
      f.period=period;
      if (period==='custom') render(snapshot ? view(current,snapshot,has) : empty(),snapshot && paged.has(current));
      else { Object.assign(f,range(period)); void load(); }
      break;
    }
    case 'page-back': scope().offset-=scope().limit; void load(); break;
    case 'page-next': scope().offset+=scope().limit; void load(); break;
    case 'user': void detailUser(id); break;
    case 'job': void detailJob(id); break;
    case 'incident': void detailCase(id,kind); break;
    case 'user-suspend': {
      const suspended=!activeDialog?.data?.suspended;
      edit(suspended ? 'Tạm ngưng tài khoản Làm Thêm' : 'Kích hoạt lại tài khoản Làm Thêm','',
        'suspend',id,()=>({suspended}),()=>detailUser(id),'Áp dụng cho việc tuyển mới và trạng thái sẵn sàng của tài khoản này.');
      break;
    }
    case 'case-status': case 'case-entry': case 'case-resolve': case 'evidence-grant': editCase(key,id,kind); break;
    case 'evidence': void showEvidence(id,kind); break;
    case 'evidence-photo': void showPhoto(button); break;
    case 'review-flag':
      edit('Ghi nhận báo cáo về đánh giá',select('Trạng thái','status',[['flagged','Đã ghi nhận'],['reviewed','Đã xem xét']]),
        'review_flag',id,f=>({author,status:f.status}),null,'Điểm đánh giá được giữ nguyên trong quá trình xem xét.');
      break;
    case 'category-new': case 'category-edit': case 'activity-new': case 'activity-edit': editCatalog(key,id); break;
    case 'settings-edit': editSettings(); break;
    case 'recruitment-activities-edit': void editRecruitmentActivities(); break;
    case 'journal': void journal(); break;
    case 'journal-page': void journal(Number(offset)); break;
  }
});
document.addEventListener('keydown',event => {
  if (event.key==='Escape' && narrow.matches && document.documentElement.classList.contains('rail-open')) {
    setMenu(false); menu.focus();
  }
});

async function boot() {
  let config;
  try { config=(await import('../auth-config.js')).default; }
  catch { gate('Môi trường hiện tại chưa kết nối với Làm Thêm.',false); return; }
  const api = new URL(config.url,location.href).href;
  if (config.authNamespace) storageKey += '.' + config.authNamespace;
  client = globalThis.supabase.createClient(api, config.key, {
    auth:{ storageKey,flowType:'pkce',persistSession:true,detectSessionInUrl:false,autoRefreshToken:true },
  });
  auth = createAuthGateway(client,api,location.href,storageKey);
  const returned = readOAuthReturn(location.href);
  if (returned.hasReturn) history.replaceState(null,'',returned.cleanUrl);
  try {
    if (returned.error) throw new Error('oauth');
    const initial = returned.code ? await auth.exchange(returned.code,returned.flowId) : await auth.restore();
    auth.subscribe((event,value) => {
      if (signOutRequested) return;
      if (event==='SIGNED_OUT' || value?.user?.id!==session?.user?.id) void changeSession(value);
      else if (event==='TOKEN_REFRESHED') void permissionRefresh();
    });
    await changeSession(initial);
  } catch { gate('Đăng nhập chưa hoàn tất. Vui lòng thử lại.',true); }
}
void boot();
