import { WEEKDAYS, longDate, weekdayIndex, timeRange, isTime, isDay, todayInVietnam } from '../domain/calendar.js';

export function sortedSlots(slots) {
  const ordered = slots.slice().sort((a,b) => a.start.localeCompare(b.start));
  for (const [i, slot] of ordered.entries()) {
    if (!isTime(slot.start) || !(isTime(slot.end) || slot.end === '24:00') || slot.start >= slot.end)
      throw new Error('Giờ kết thúc phải sau giờ bắt đầu. Nếu qua đêm, hãy chia lịch tại 00:00.');
    if (i && ordered[i-1].end > slot.start) throw new Error('Các khung giờ không được trùng nhau.');
  }
  return ordered;
}

export function readRules(data, owner) {
  if (!owner || data?.owner !== owner || !data.rules || typeof data.rules !== 'object' || Array.isArray(data.rules))
    throw new Error('Invalid schedule');
  const weekly = WEEKDAYS.map(() => []);
  const exceptions = {};
  for (const [key, slots] of Object.entries(data.rules)) {
    if (/^[1-7]$/.test(key)) weekly[Number(key)-1] = sortedSlots(slots);
    else if (isDay(key)) exceptions[key] = sortedSlots(slots);
    else throw new Error('Invalid day');
  }
  return {weekly, exceptions};
}

export function showWeek(showSheet, weekly) {
  showSheet('Lịch rảnh hằng tuần', '<p>Áp dụng cho tất cả công việc · Giờ Việt Nam</p>' +
    WEEKDAYS.map((label,i) => `<button class="lt-week" data-action="edit-week" data-value="${i+1}">
      <strong>${label}</strong><span>${weekly[i].map(timeRange).join(', ') || 'Thêm giờ'} ›</span>
    </button>`).join(''));
}

export function editDay({showSheet, body, key, schedule, save, reload}) {
  const dated = isDay(key);
  const index = dated ? weekdayIndex(key) : Number(key)-1;
  const before = dated ? schedule.exceptions[key] : schedule.weekly[index];
  const initial = before ?? schedule.weekly[index];
  const title = dated ? longDate(key) + '/' + key.slice(0,4) : WEEKDAYS[index] + ' hằng tuần';
  showSheet(title, `<form class="lt-edit">
    <p>${dated ? 'Chỉ thay đổi ngày này. Lịch các tuần khác vẫn giữ nguyên.' : 'Lặp lại mỗi tuần, trừ những ngày có lịch riêng.'} Giờ Việt Nam. Chọn 00:00 ở ô Đến để kết thúc lúc nửa đêm.</p>
    <div class="lt-rows"></div>
    <button class="button outline" type="button" name="add">＋ Thêm khung giờ</button>
    <p role="alert" class="form-error"></p>
    <button class="button primary" type="submit">Lưu lịch</button>
    ${dated ? '<button type="button" class="text-button" name="block">Bận cả ngày</button>' : ''}
    ${dated && before !== undefined ? '<button type="button" class="text-button" name="restore">Dùng lại lịch hằng tuần</button>' : ''}
  </form>`);
  const form = body.querySelector('.lt-edit');
  const rows = form.querySelector('.lt-rows');
  const note = form.querySelector('[role=alert]');
  function add({start='08:00',end='12:00'} = {}) {
    const row = body.ownerDocument.createElement('div');
    row.className = 'lt-range';
    row.innerHTML = `<label>Từ<input type="time" required value="${start}"></label>
      <label>Đến<input type="time" required value="${end === '24:00' ? '00:00' : end}"></label>
      <button type="button" class="text-button" aria-label="Xóa khung giờ">Xóa</button>`;
    row.querySelector('button').onclick = () => { row.remove(); update(); };
    rows.append(row);
    update();
  }
  function update() {
    form.querySelector('[type=submit]').disabled = dated && !rows.children.length;
    note.textContent = rows.children.length ? '' : dated ? 'Thêm giờ hoặc chọn Bận cả ngày.' : 'Lưu để xóa giờ rảnh của thứ này.';
  }
  initial.forEach(add);
  if (!initial.length && !dated) add();
  update();
  form.elements.add.onclick = () => {
    add();
    rows.lastElementChild.querySelector('input').focus();
  };
  let busy = false;
  async function send(slots) {
    if (busy) return;
    if (dated && key < todayInVietnam()) { note.textContent = 'Ngày này đã qua.'; return; }
    busy = true;
    for (const el of form.elements) el.disabled = true;
    note.textContent = 'Đang lưu…';
    try {
      await save(key, !dated && !before.length ? null : before ?? null, slots, form);
    } catch (error) {
      if (error.code === '40001') {
        note.textContent = 'Lịch đã thay đổi trên thiết bị khác. ';
        const retry = body.ownerDocument.createElement('button');
        retry.type = 'button';
        retry.className = 'text-button';
        retry.textContent = 'Tải lại lịch';
        retry.onclick = reload;
        note.append(retry);
        return;
      }
      busy = false;
      for (const el of form.elements) el.disabled = false;
      update();
      note.textContent = 'Không thể lưu lịch. Vui lòng thử lại.';
    }
  }
  if (dated) form.elements.block.onclick = () => send([]);
  if (form.elements.restore) form.elements.restore.onclick = () => send(null);
  form.onsubmit = event => {
    event.preventDefault();
    try {
      const slots = sortedSlots(Array.from(rows.children, row => {
        const [a,b] = row.querySelectorAll('input');
        return {start:a.value,end:b.value === '00:00' ? '24:00' : b.value};
      }));
      if (slots.length || !dated) void send(slots.length ? slots : null);
    } catch (error) { note.textContent = error.message; }
  };
}
