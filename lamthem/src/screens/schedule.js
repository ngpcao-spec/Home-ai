import { WEEKDAYS, longDate, weekdayIndex, timeRange, isTime, isDay, todayInVietnam } from '../domain/calendar.js';
import { icon } from '../components/icons.js';

const weekdayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const presets = [
  { label: 'Sáng', glyph: 'sun', start: '06:00', end: '12:00', ranges: [['06:00', '08:00'], ['08:00', '10:00'], ['10:00', '12:00']] },
  { label: 'Chiều', glyph: 'sunset', start: '12:00', end: '18:00', ranges: [['12:00', '14:00'], ['14:00', '16:00'], ['16:00', '18:00']] },
  { label: 'Tối', glyph: 'moon', start: '18:00', end: '24:00', ranges: [['18:00', '22:00'], ['22:00', '24:00']] },
];

function weekdays(active = -1) {
  return '<div class="jade-weekdays" aria-label="Chọn ngày trong tuần">' + weekdayLabels.map((label, index) =>
    `<button type="button" data-action="edit-week" data-value="${index + 1}" aria-label="${WEEKDAYS[index]}"
      aria-pressed="${index === active}">${label}</button>`).join('') + '</div>';
}

function slotChoices() {
  return presets.map(({ label, glyph, start, end, ranges }) => `<fieldset class="jade-slot-group">
    <legend class="sr-only">${label}</legend>
    <div class="jade-slot-heading">${icon(glyph)}
      <span><strong>${label}</strong><small>${start} – ${end}</small></span>
    </div>
    <div class="jade-slot-options">${ranges.map(([from, to]) =>
      `<button type="button" class="jade-slot-preset" data-start="${from}" data-end="${to}" aria-pressed="false">
        ${icon('check')}<span>${from} – ${to}</span></button>`).join('')}</div>
  </fieldset>`).join('');
}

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
  showSheet('Lịch rảnh hằng tuần', '<section class="jade-weekly"><h3>Chọn ngày trong tuần</h3>' +
    WEEKDAYS.map((label,i) => `<button type="button" class="lt-week" data-action="edit-week" data-value="${i+1}">
      <strong>${label}</strong><span>${weekly[i].map(timeRange).join(', ') || 'Thêm giờ'} ›</span>
    </button>`).join('') + '</section>');
}

export function editDay({showSheet, body, key, schedule, save, reload}) {
  const dated = isDay(key);
  const index = dated ? weekdayIndex(key) : Number(key)-1;
  const before = dated ? schedule.exceptions[key] : schedule.weekly[index];
  const initial = before ?? schedule.weekly[index];
  const title = dated ? longDate(key) + '/' + key.slice(0,4) : 'Lịch rảnh';
  const custom = initial.some(slot => !presets.some(group => group.ranges.some(([start, end]) => start === slot.start && end === slot.end)));
  showSheet(title, `<form class="lt-edit jade-schedule-editor">
    ${dated ? '' : '<section class="jade-weekly"><h3>Chọn ngày trong tuần</h3>' + weekdays(index) + '</section>'}
    <section class="jade-schedule-options"><h3>Chọn khung giờ rảnh${dated ? '' : ' (' + weekdayLabels[index] + ')'}</h3>${slotChoices()}</section>
    <details class="jade-custom-slots" ${custom ? 'open' : ''}>
      <summary class="jade-slot-summary">
        ${icon('calendar')}<span><span>Khung giờ đã chọn</span><strong data-slot-summary aria-live="polite"></strong></span>
        <span class="jade-slot-edit">Giờ tùy chỉnh ${icon('chevronDown')}</span>
      </summary>
      <div class="jade-custom-fields">
        <p>${dated ? 'Chỉ thay đổi ngày này. Lịch các tuần khác vẫn giữ nguyên.' : 'Lặp lại mỗi tuần, trừ những ngày có lịch riêng.'} Giờ Việt Nam. Chọn 00:00 ở ô Đến để kết thúc lúc nửa đêm.</p>
        <div class="lt-rows"></div>
        <button class="button outline" type="button" name="add">${icon('plus')} Thêm khung giờ</button>
      </div>
    </details>
    <p role="alert" class="form-error"></p>
    <button class="button primary" type="submit">Lưu lịch</button>
    ${dated ? '<button type="button" class="text-button" name="block">Bận cả ngày</button>' : ''}
    ${dated && before !== undefined ? '<button type="button" class="text-button" name="restore">Dùng lại lịch hằng tuần</button>' : ''}
  </form>`);
  const form = body.querySelector('.lt-edit');
  const rows = form.querySelector('.lt-rows');
  const note = form.querySelector('[role=alert]');
  const summary = form.querySelector('[data-slot-summary]');
  let suggested;
  function inputs() {
    return Array.from(rows.children, row => {
      const [start, end] = row.querySelectorAll('input');
      return { row, start: start.value, end: end.value === '00:00' ? '24:00' : end.value };
    });
  }
  function add({start='08:00',end='12:00'} = {}) {
    const row = body.ownerDocument.createElement('div');
    row.className = 'lt-range';
    row.innerHTML = `<label>Từ<input type="time" required value="${start}"></label>
      <label>Đến<input type="time" required value="${end === '24:00' ? '00:00' : end}"></label>
      <button type="button" class="text-button" aria-label="Xóa khung giờ">Xóa</button>`;
    row.querySelector('button').onclick = () => { row.remove(); update(); };
    rows.append(row);
    update();
    return row;
  }
  function update() {
    form.querySelector('[type=submit]').disabled = dated && !rows.children.length;
    note.textContent = rows.children.length ? '' : dated ? 'Thêm giờ hoặc chọn Bận cả ngày.' : 'Lưu để xóa giờ rảnh của thứ này.';
    const selected = inputs().filter(slot => isTime(slot.start) && (isTime(slot.end) || slot.end === '24:00') && slot.start < slot.end);
    summary.textContent = selected.map(timeRange).join(' · ') || 'Chưa chọn giờ';
    for (const button of form.querySelectorAll('.jade-slot-preset')) {
      button.setAttribute('aria-pressed', String(selected.some(slot => slot.start === button.dataset.start && slot.end === button.dataset.end)));
    }
  }
  initial.forEach(add);
  if (!initial.length && !dated) suggested = add();
  update();
  form.addEventListener('input', () => { suggested = null; update(); });
  form.addEventListener('invalid', () => { form.querySelector('details').open = true; }, true);
  form.querySelector('.jade-schedule-options').addEventListener('click', event => {
    const button = event.target.closest('.jade-slot-preset');
    if (!button) return;
    const { start, end } = button.dataset;
    const selected = inputs();
    const existing = selected.find(slot => slot.start === start && slot.end === end);
    if (existing) existing.row.remove();
    else {
      if (selected.some(slot => slot.row !== suggested && start < slot.end && end > slot.start)) {
        note.textContent = 'Khung giờ này trùng với giờ đã chọn. Bạn có thể chỉnh giờ trong phần Giờ tùy chỉnh.';
        return;
      }
      suggested?.remove();
      add({ start, end });
    }
    suggested = null;
    update();
  });
  form.elements.add.onclick = () => {
    suggested = null;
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
      const slots = sortedSlots(inputs().map(({start, end}) => ({start, end})));
      if (slots.length || !dated) void send(slots.length ? slots : null);
    } catch (error) { note.textContent = error.message; }
  };
}
