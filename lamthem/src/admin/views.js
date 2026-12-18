
export const modules = {
  overview: ['Tổng quan', 'Hoạt động Làm Thêm theo thời gian', 'overview'],
  users: ['Người dùng', 'Hồ sơ, hoạt động và trạng thái tài khoản Làm Thêm', 'users'],
  jobs: ['Công việc', 'Theo dõi tuyển dụng, phân công và thanh toán', 'jobs'],
  incidents: ['Sự cố và tranh chấp', 'Xử lý hồ sơ và lưu lại quyết định', 'alert'],
  reviews: ['Đánh giá', 'Theo dõi đánh giá đã công bố theo vai trò', 'star'],
  catalog: ['Danh mục', 'Quản lý nhóm và hoạt động của Làm Thêm', 'catalog'],
  costs: ['Chi phí và hiệu suất', 'Số liệu kỹ thuật thuộc phạm vi Làm Thêm', 'chart'],
  settings: ['Cài đặt', 'Tham số vận hành và nhật ký quản trị', 'settings'],
};

const icons = {
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M15 3.1a4 4 0 0 1 0 7.8"/><circle cx="9" cy="7" r="4"/>',
  jobs: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V4h8v3M3 13h18m-11 0v2h4v-2"/>',
  alert: '<path d="M12 3 2.4 20h19.2L12 3Zm0 6v5m0 3h.01"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  catalog: '<path d="M5 5h14M5 12h14M5 19h14"/><circle cx="9" cy="5" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="9" cy="19" r="2" fill="white"/>',
  chart: '<path d="M4 3v17h16M7 15l4-5 4 2 5-7"/>',
  settings: '<path d="m10 4-.6 2.2-2 .8L5.2 6 3.6 8.8l1.7 1.6v2.4l-1.7 1.4L5 17l2.4-.5 2 .9.6 2.6h3.5l.6-2.7 2.1-.8 2.1.7 1.7-2.8-1.8-1.7v-2.4L20 8.8 18.3 6l-2.2 1-2-.8L13.5 4H10Z"/><circle cx="11.8" cy="12" r="2.5"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  reload: '<path d="M20 10a8 8 0 1 0-1.5 7M20 4v6h-6"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  logout: '<path d="M10 4H4v16h6m4-12 4 4-4 4m-5-4h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="m10 6 6 6-6 6"/>',
};
export const icon = key => `<svg aria-hidden="true" viewBox="0 0 24 24">${icons[key] || icons.overview}</svg>`;

const vietnam = 'Asia/Ho_Chi_Minh';
const numeric = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const usd = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'USD', maximumFractionDigits: 5 });
const dt = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: vietnam });

export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);
export const n = value => value == null ? '—' : numeric.format(value);
export const pct = value => value == null ? '—' : `${n(value)}%`;
export const vnd = value => value == null ? '—' : `${n(value)} ₫`;
export const time = value => value && Number.isFinite(Date.parse(value)) ? dt.format(new Date(value)) : '—';
export const money = value => value == null ? 'Chưa có dữ liệu' : usd.format(value);
export const day = value => String(value || '').slice(5, 10).split('-').reverse().join('/');
export const ref = id => escape(String(id || '').slice(0, 8));
const short = value => `<small>${escape(value)}</small>`;
const labels = {
  new: 'Mới', reviewing: 'Đang xem xét', waiting: 'Đang chờ', resolved: 'Đã xử lý', closed: 'Đã đóng',
  work: 'Hoàn thành công việc', interruption: 'Gián đoạn công việc', payment: 'Thanh toán',
  upcoming: 'Sắp diễn ra', working: 'Đang làm việc', completed: 'Hoàn thành', cancelled: 'Đã hủy',
  interrupted: 'Đã gián đoạn', disputed: 'Đang tranh chấp', interruption_pending: 'Chờ xác nhận gián đoạn',
  recruiting: 'Đang tuyển', confirmed: 'Đã xác nhận', reconfirmed: 'Đã xác nhận có mặt',
  departed: 'Đang trên đường', arrived: 'Đã đến nơi', reported: 'Đã báo hoàn thành',
  scheduled_end: 'Đã qua giờ kết thúc', work_disputed: 'Tranh chấp hoàn thành',
  work_confirmed: 'Đã xác nhận hoàn thành', interruption_disputed: 'Tranh chấp gián đoạn',
  open: 'Đã gửi', accepted: 'Đã nhận việc', refused: 'Đã từ chối', expired: 'Đã hết hạn',
  received: 'Đã xác nhận nhận tiền', declared: 'Đã báo thanh toán', pending: 'Chờ thanh toán',
  worker: 'Người làm', requester: 'Người thuê', internal: 'Ghi chú nội bộ', financial_proposal: 'Đề xuất số tiền',
  flagged: 'Đã ghi nhận', reviewed: 'Đã xem xét',
  auto: 'Tự động', manual: 'Thủ công', favorites: 'Ưu tiên yêu thích',
  parse: 'Phân tích yêu cầu', transcribe: 'Chuyển giọng nói thành văn bản', matching: 'Tìm người phù hợp',
  parse_voice: 'Phân tích yêu cầu từ giọng nói', parse_text: 'Phân tích yêu cầu văn bản',
  lamthem_live_availability_cleanup: 'Dọn vị trí GPS hết hạn', lamthem_mission_reminders: 'Nhắc lịch công việc',
  work_established: 'Xác lập hoàn thành', interruption_established: 'Xác lập gián đoạn', documented: 'Đã lập hồ sơ',
  not_received: 'Chưa nhận được tiền', amount_differs: 'Số tiền không khớp', disagreement: 'Bất đồng thanh toán',
  other: 'Vấn đề khác', in_progress: 'Đang chạy', succeeded: 'Thành công', failed: 'Thất bại',
  membership: 'Thay đổi quyền', suspend: 'Trạng thái tài khoản', catalogue: 'Cập nhật danh mục',
  settings: 'Cập nhật tham số', recruitment_activities: 'Đổi gợi ý tuyển dụng ban đầu',
  case_status: 'Trạng thái hồ sơ', case_entry: 'Bổ sung hồ sơ',
  case_resolve: 'Quyết định xử lý', evidence_grant: 'Mở quyền xem có hạn', evidence_read: 'Xem bằng chứng',
  evidence_photo: 'Xem ảnh bằng chứng', review_flag: 'Ghi nhận đánh giá',
};
export const label = value => labels[value] || value || '—';
export function tag(value, fallback = '') {
  const tone = ['disputed','cancelled','failed','suspended'].includes(value) ? 'bad'
    : ['new','waiting','pending','reviewing','declared','flagged','interruption_pending'].includes(value) ? 'warn' : '';
  return `<span class="tag ${tone}">${escape(fallback || label(value))}</span>`;
}
export const action = (text, key, dataset = '', type = '') => `<button class="btn ${type}" type="button" data-action="${key}" ${dataset}>${text}</button>`;
export const detail = (key, id, more = '') => action('Chi tiết', key, `data-id="${escape(id)}" ${more}`);
export const empty = (text = 'Không có dữ liệu trong phạm vi đã chọn.') => `<p class="empty">${escape(text)}</p>`;
export const pairs = items => `<dl class="pair-list">${items.map(([name, value]) =>
  `<dt>${escape(name)}</dt><dd class="number">${escape(value)}</dd>`).join('')}</dl>`;
export const box = (title, body, caption = '') => `<section class="box"><div class="box-header"><div>
  <h2>${escape(title)}</h2>${caption ? `<p>${escape(caption)}</p>` : ''}</div></div>${body}</section>`;

function metric(title, value, note, symbol, feature = false) {
  return `<article class="box metric${feature ? ' feature' : ''}"><div class="metric-head"><span class="kicker">${escape(title)}</span>
    <span class="metric-icon">${icon(symbol)}</span></div><strong class="number">${escape(value)}</strong>
    <div class="meta">${escape(note)}</div></article>`;
}

function chart(data, lines, unit = '') {
  if (!data.length) return empty();
  const values = lines.flatMap(line => data.map(row => row[line.key])).filter(value => Number.isFinite(value));
  if (!values.some(value => value > 0)) return empty();
  const max = unit === '%' ? 100 : Math.max(1, Math.ceil(Math.max(...values)));
  const colors = ['#28795c', '#bc841d', '#5d85a1'];
  const mx = 540;
  const my = 128;
  const shapes = lines.map(({ key }, index) => {
    const x = position => data.length>1 ? 2+position*(mx-4)/(data.length-1) : mx/2;
    const y = value => my - (Number(value) / max) * (my-13);
    const path = [];
    const dots = [];
    for (let i=0;i<data.length;i++) {
      const value=data[i][key];
      if (!Number.isFinite(value)) continue;
      path.push(`${i && Number.isFinite(data[i-1][key]) ? 'L' : 'M'} ${x(i).toFixed(2)} ${y(value).toFixed(2)}`);
      if (data.length<8 || (i===0 || !Number.isFinite(data[i-1][key])) && (i===data.length-1 || !Number.isFinite(data[i+1][key]))) {
        dots.push(`<circle cx="${x(i)}" cy="${y(value)}" r="2.7" fill="${colors[index]}" stroke="none"/>`);
      }
    }
    return `<path d="${path.join(' ')}" stroke="${colors[index]}"/>${dots.join('')}`;
  }).join('');
  const aria = lines.map(line => `${line.title} ${n(data.at(-1)[line.key])}${unit}`).join(', ');
  return `<p class="meta">${n(max)}${unit}</p><svg class="chart" viewBox="0 0 540 132"
    preserveAspectRatio="none" role="img" aria-label="${escape(aria)}">
    <path class="guide" d="M0 13H540 M0 51H540 M0 90H540 M0 128H540"/>${shapes}</svg>
    <div class="chart-dates"><span>${day(data[0].day)}</span><span>${day(data.at(-1).day)}</span></div>
    <div class="chart-legend">${lines.map((line,index) => `<span class="key ${['','gold','gray'][index]}">${escape(line.title)}</span>`).join('')}</div>`;
}

export function makeTable(title, headings, rows, caption = '') {
  return `<section class="box table-box"><div class="box-header"><div><h2>${escape(title)}</h2>
    ${caption ? `<p>${escape(caption)}</p>` : ''}</div></div>
    ${rows.length ? `<div class="scroll-table" tabindex="0"><table><thead><tr>${headings.map(h =>
    `<th scope="col">${escape(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row =>
    `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` :
    `<div class="box-header">${empty()}</div>`}</section>`;
}
const takeRatings = (r, role) => r?.[role]?.count
  ? `${n(r[role].average)} ★ <small>(${n(r[role].count)})</small>` : '—';

function overview(data) {
  const { users:u, recruitment:r, quality:q, daily:d, payments:p, missions:missions } = data;
  const maxCategory = Math.max(1,...data.categories.map(item => item.n));
  const category = data.categories.length ? `<ul class="distribution">${data.categories.map(item =>
    `<li><span>${escape(item.name)}</span><progress max="${maxCategory}" value="${item.n}" aria-label="${escape(item.name)}"></progress>
      <strong>${n(item.n)}</strong></li>`).join('')}</ul>` : empty();
  const cells = Object.fromEntries(data.map.map(item => [item.cell,item.n]));
  const technical = data.technical;
  const providerCalls = technical?.operations.filter(o=>o.operation!=='matching') || [];
  const m = technical ? [
    ['OpenAI đã ghi nhận',providerCalls.length ? n(providerCalls.reduce((sum,o)=>sum+Number(o.calls),0))+' lượt' : 'Chưa có dữ liệu'],
    ['Chi phí OpenAI ghi nhận',providerCalls.some(o=>o.cost_usd!=null) ? money(providerCalls.reduce((sum,o)=>sum+Number(o.cost_usd || 0),0)) : 'Chưa có dữ liệu'],
    ['Storage đã đo',bytes(technical.storage.reduce((sum,b)=>sum+Number(b.bytes),0))],
    ['Phút tính phí Stringee',technical.stringee_billed_minutes == null ? 'Chưa có dữ liệu' : n(technical.stringee_billed_minutes)],
    ['Cron có lần chạy thành công gần nhất',technical.cron ? n(technical.cron.filter(c=>c.last_status==='succeeded').length)+' / 2' : 'Chưa có dữ liệu'],
  ] : null;

  return `<div class="grid four">
    ${metric('Tổng tài khoản',n(u.accounts),`+${n(u.new_accounts)} tài khoản trong kỳ`,'users',true)}
    ${metric('Yêu cầu tuyển đã xác nhận',n(r.requests),`${n(u.requesters)} người thuê trong kỳ`,'jobs')}
    ${metric('Tỷ lệ tuyển đủ',pct(r.completion_rate),`${n(r.filled)} / ${n(r.seats)} chỗ được lấp đầy`,'chart')}
    ${metric('Sự cố đang mở',n(q.incidents),`${n(q.ratings)} đánh giá công bố trong kỳ`,'alert')}
  </div><div class="grid panels">
    ${box('Hoạt động theo ngày',chart(d,[{key:'registrations',title:'Tài khoản mới'},{key:'requests',title:'Yêu cầu mới'},
      {key:'completed',title:'Phân công hoàn thành'}]),'Mốc ngày theo giờ Việt Nam')}
    ${box('Yêu cầu theo danh mục',category,'Yêu cầu đã xác nhận trong kỳ')}
  </div><div class="grid three">
    ${box('Tuyển dụng',pairs([['Người có hoạt động',n(u.active_workers)],['Sẵn sàng hiện tại',n(u.available_now)],
      ['Lời mời gửi đi',n(r.invited)],['Tỷ lệ chấp nhận',pct(r.acceptance_rate)],['Tỷ lệ từ chối',pct(r.refusal_rate)],
      ['Từ lúc tạo đến tuyển đủ',r.average_minutes == null ? '—' : `${n(r.average_minutes)} phút`],
      ['Không có ứng viên',r.observed_matching ? `${n(r.no_candidates)} / ${n(r.observed_matching)} đã đo` : 'Chưa có dữ liệu']]))}
    ${box('Trạng thái công việc',pairs(['upcoming','working','waiting','completed','cancelled','interrupted','disputed','interruption_pending']
      .map(key => [label(key),n(missions[key] || 0)])), 'Theo yêu cầu có phân công')}
    ${box('Thanh toán trực tiếp',pairs([['Số tiền đã thỏa thuận',vnd(p.agreed)],['Đã báo thanh toán',vnd(p.declared)],
      ['Đã xác nhận nhận tiền',vnd(p.received)],['Chờ thanh toán',n(p.waiting)],['Đang tranh chấp',n(p.disputed)],
      ['Điểm người làm',q.roles.worker ? `${n(q.roles.worker.average)} / 5` : '—'],
      ['Điểm người thuê',q.roles.requester ? `${n(q.roles.requester.average)} / 5` : '—']]),'Số liệu do các bên xác nhận')}
  </div><div class="grid panels">
    ${box('Bản đồ tổng hợp Nha Trang',data.map.length ? `<div class="map" aria-label="Khu vực tương đối">
      ${[[2,'Tây Bắc'],[3,'Đông Bắc'],[0,'Tây Nam'],[1,'Đông Nam']].map(([id, name]) => `<div class="${cells[id] ? 'observed' : ''}">
        <small>${name}</small><strong>${cells[id] ? n(cells[id]) + ' yêu cầu' : '—'}</strong></div>`).join('')}</div>` :
      empty('Chưa có khu vực đủ 3 yêu cầu để hiển thị.'),'Theo 4 vùng, từ 3 yêu cầu mỗi vùng')}
    ${box('Tỷ lệ lấp đầy theo ngày',chart(d,[{key:'coverage',title:'Chỗ đã lấp đầy'}],'%'))}
  </div>
  ${m ? box('Chi phí và vận hành',pairs(m)) : ''}
  ${data.areas.length ? makeTable('Theo khu vực',['Khu vực','Yêu cầu','Đã tuyển đủ','Mức giờ trung vị'],
    data.areas.map(row => [escape(row.area),n(row.n),n(row.full),vnd(row.hourly_median)]),'Từ 3 yêu cầu mỗi khu vực') : ''}`;
}

function jobsTable(data) {
  return makeTable('Danh sách yêu cầu',['Hoạt động','Người thuê','Lịch dự kiến','Chỗ đã xác nhận','Trạng thái',''],
    data.rows.map(row => [
      `<strong>${escape(row.activity)}</strong>${short(row.area || ref(row.id))}`,
      escape(row.requester || '—'),`${time(row.first_start)}${short(time(row.last_end))}`,
      `${n(row.filled)} / ${n(row.headcount)}${short(label(row.mode))}`,
      tag(row.status)+(row.recipe ? ' '+tag('','Dữ liệu kiểm thử') : ''),detail('job',row.id),
    ]));
}

function costs(data) {
  const calls = data.daily_ai.map(r => ({day:r.local_day,calls:Number(r.calls),cost:r.cost_usd == null ? null : Number(r.cost_usd)}));
  const cron = data.cron ?? [];
  const voice = data.voice || {};
  return `<div class="grid three">
    ${metric('Dữ liệu Làm Thêm',bytes(data.database_bytes),'Dung lượng bảng và chỉ mục','catalog',true)}
    ${metric('Ước tính tại điểm xuất phát',money(data.route_api_cost_usd),'Chi phí API định tuyến','jobs')}
    ${metric('Cuộc gọi Stringee ghi nhận',n(voice.recorded_calls), voice.pilot_enabled ? 'Phiên gọi thử đang bật' : 'Phiên gọi thử đang tắt','clock')}
  </div><div class="grid two cost-details">
    ${box('Lượt gọi OpenAI',chart(calls,[{key:'calls',title:'Lượt gọi ghi nhận'}]),'Số liệu riêng Làm Thêm')}
    ${box('Chi phí OpenAI theo ngày',calls.some(r=>r.cost!=null) ? chart(calls,[{key:'cost',title:'USD ước tính'}]) :
      empty('Chưa có chi phí được xác minh cho các mô hình đang dùng.'))}
  </div><div class="grid">
    ${makeTable('Hiệu suất theo tác vụ',['Tác vụ','Mô hình','Lượt gọi / lỗi','Trung bình','Token vào / ra','Âm thanh','Chi phí'],
      data.operations.map(o => [escape(label(o.operation)),escape(o.model || '—'),`${n(o.calls)} / ${n(o.errors)}`,
      `${n(o.average_ms)} ms`,`${n(o.input_tokens)} / ${n(o.output_tokens)}`,o.audio_seconds == null ? '—' : `${n(o.audio_seconds)} giây`,
      escape(money(o.cost_usd))]),'Ghi nhận từ khi chức năng đo được triển khai')}
    <div class="grid two cost-details">
      ${makeTable('Storage riêng của Làm Thêm',['Nội dung','Tệp','Dung lượng đo được'],
        data.storage.map(b => [b.id==='lamthem-chat-photos' ? 'Ảnh trong trò chuyện' : 'Ảnh QR ngân hàng',n(b.objects),
          `${bytes(b.bytes)}${b.missing_sizes ? short(`Thiếu dung lượng ${b.missing_sizes} tệp`) : ''}`]))}
      ${box('Đối chiếu chi phí',pairs([['Chi phí Supabase riêng',money(data.shared_supabase_billing)],
        ['Giây gọi được ghi nhận',n(voice.observed_seconds)],['Phút tính phí Stringee',n(data.stringee_billed_minutes)],
        ['Chi phí Stringee',money(data.stringee_cost_usd)]]))}
    </div>
    ${box('Thông báo Web Push', data.push ? pairs([
      ['Thiết bị đang đăng ký',n(data.push.active)], ['Thông báo đã thử gửi',n(data.push.attempted_deliveries)],
      ['Lượt gửi',n(data.push.attempts)], ['Dịch vụ đã chấp nhận',n(data.push.accepted)],
      ['Gửi thất bại',n(data.push.failed)], ['Thiết bị hết hạn',n(data.push.expired_devices)],
      ['Lượt thử lại',n(data.push.retries)], ['Đã mở từ thông báo',n(data.push.opened)],
      ['Thời gian phản hồi trung bình',data.push.provider_ms == null ? '—' : n(data.push.provider_ms)+' ms'],
    ]) : empty('Chưa có số liệu Web Push.'), 'Số lượt được chấp nhận chưa xác nhận thông báo đã hiển thị.')}
    ${makeTable('Tác vụ định kỳ Làm Thêm',['Tên tác vụ','Lịch','Hoạt động','Lần chạy gần nhất','Kết quả'],
      cron.map(c => [escape(label(c.name)),escape(c.schedule),c.active ? 'Có' : 'Không',time(c.last_started),tag(c.last_status)]),
      data.cron===null ? 'Không truy cập được lịch sử chạy trong môi trường này.' : 'Lần thực thi mới nhất')}
  </div>`;
}
function bytes(value) {
  if (value == null) return '—';
  return value >= 1048576 ? `${n(value/1048576)} MiB` : value >= 1024 ? `${n(value/1024)} KiB` : `${n(value)} B`;
}

function catalog(data, has) {
  const add = has('edit_catalog') ? `<div class="actions">${action(icon('plus')+' Thêm danh mục','category-new','','primary')}</div>` : '';
  const groups = data.map(category => {
    const children = category.activities.map(a => [
      `<strong>${escape(a.name_vi)}</strong>${short(a.code)}`,n(a.sort_order),tag('',a.active ? 'Đang dùng' : 'Đã tắt'),
      escape((a.synonyms || []).join(', ') || '—'),has('edit_catalog') ? action('Sửa','activity-edit',`data-id="${a.id}"`) : '—',
    ]);
    return `<section class="box"><div class="box-header"><div><h2>${escape(category.name_vi)}</h2>
        <p>${n(category.activities.length)} hoạt động · ${category.active ? 'Đang dùng' : 'Đã tắt'}</p></div>
        ${has('edit_catalog') ? `<div class="actions">${action('Sửa danh mục','category-edit',`data-id="${category.id}"`)}
        ${action('Thêm hoạt động','activity-new',`data-id="${category.id}"`)}</div>` : ''}</div>
      ${category.description_vi ? `<p class="hint">${escape(category.description_vi)}</p>` : ''}
      ${makeTable('Hoạt động',['Tên','Thứ tự','Trạng thái','Từ đồng nghĩa',''],children)}</section>`;
  });
  return `<div class="grid">${add}${groups.join('')}</div>`;
}

function settings(data, has) {
  return `<div class="grid two cost-details">
    ${box('Tham số vận hành',pairs([['Bán kính tìm người mặc định',`${n(data.radius/1000)} km`],
     ['Hệ số khoảng cách',n(data.coefficient)],['Tốc độ ước tính',`${n(data.speed)} km/h`]]) +
     (has('edit_settings') ? `<p class="hint">Áp dụng cho các ước tính mới khi người làm báo khởi hành.</p>
       ${action('Chỉnh sửa tham số','settings-edit','','primary')}` : ''))}
    ${box('Quy tắc hoạt động',pairs([['Múi giờ',data.timezone],['Đóng trò chuyện',`${n(data.chat_hours)} giờ`],
      ['Hạn đánh giá',`${n(data.review_hours)} giờ`],['Lưu trữ đề xuất',`${n(data.retention_days_proposed)} ngày`],
      ['Phiên gọi thử Stringee',data.audio_enabled ? 'Đang bật' : 'Đang tắt'],['Tìm toàn thành phố','Đang tắt']]),
      'Các quy tắc và dịch vụ cần được phê duyệt riêng')}
    ${has('edit_settings') ? box('Gợi ý tuyển dụng ban đầu',action('Chỉnh sửa gợi ý','recruitment-activities-edit'),
      'Bổ sung khi chưa đủ dữ liệu thực tế') : ''}
  </div>${has('journal') ? `<div class="grid"><section class="box"><div class="box-header"><div><h2>Nhật ký quản trị</h2>
    <p>Hành động, người thực hiện, lý do và thay đổi đã ghi.</p></div>${action('Mở nhật ký','journal')}</div></section></div>` : ''}`;
}

export function view(module, data, has) {
  switch (module) {
    case 'overview': return overview(data);
    case 'jobs': return jobsTable(data);
    case 'users': return makeTable('Hồ sơ Làm Thêm',['Người dùng','Ngày đăng ký','Hoạt động','Sẵn sàng','Điểm người làm','Điểm người thuê','Công việc','Sự cố','Trạng thái',''],
      data.rows.map(row => [
        `<strong>${escape(row.name || 'Chưa có tên')}</strong>${short(ref(row.id))}`,time(row.registered),
        escape(row.activities?.slice(0,3).join(', ') || '—'),
        row.available_until ? tag('','Sẵn sàng ngay') : row.weekly_days ? `${n(row.weekly_days)} ngày/tuần` : '—',
        takeRatings(row.ratings,'worker'),takeRatings(row.ratings,'requester'),`${n(row.assignments)} nhận · ${n(row.jobs_posted)} đăng`,
        n(row.incidents),row.suspended ? tag('suspended','Tạm ngưng') : tag('','Hoạt động'),
        detail('user',row.id),
      ]));
    case 'incidents': return makeTable('Hồ sơ sự cố',['Loại sự cố','Người thuê / Người làm','Hoạt động','Ngày báo cáo','Phụ trách','Trạng thái',''],
      data.rows.map(row => [`<strong>${escape(label(row.kind))}</strong>${short(ref(row.invitation))}`,
        `${escape(row.requester)}${short(row.worker)}`,escape(row.activity || '—'),time(row.reported_at),
        escape(row.administrator || 'Chưa phân công'),tag(row.status),
        detail('incident',row.invitation,`data-kind="${escape(row.kind)}"`)]));
    case 'reviews': return makeTable('Đánh giá đã công bố',['Người được đánh giá','Vai trò','Điểm','Người đánh giá','Công bố','Xử lý báo cáo',''],
      data.rows.map(row => [
        `<strong>${escape(row.subject || '—')}</strong>${short(ref(row.job_id))}`,tag(row.subject_role),`${n(row.stars)} ★`,
        escape(row.author || '—'),time(row.publish_at),row.recipe ? tag('','Dữ liệu kiểm thử') : tag(row.status,''),
        has('flag_review') && !row.recipe ? action('Ghi nhận','review-flag',`data-id="${row.invitation_id}" data-author="${row.author_id}"`) : '—',
      ]));
    case 'catalog': return catalog(data,has);
    case 'costs': return costs(data);
    case 'settings': return settings(data,has);
    default: return '';
  }
}
