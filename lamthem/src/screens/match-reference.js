import { currentPosition } from '../services/live-availability.js';
import { escapeHtml as html } from '../utils/html.js';

const title = 'Địa chỉ tham chiếu';
function form(label, feedback = '') {
  return '<form class="sheet-form" data-match-reference><p class="recruitment-note">Dùng để tìm công việc đã lên lịch. Hãy đến địa chỉ này để xác nhận vị trí. Địa chỉ chỉ hiển thị cho bạn.</p>'
    + '<label class="field">Địa chỉ tham chiếu<input name="address" maxlength="240" required autocomplete="off" value="' + html(label || '') + '"></label>'
    + '<p class="form-error" role="status">' + html(feedback) + '</p>'
    + '<button class="button primary" type="submit">Lưu bằng vị trí hiện tại</button>'
    + (label ? '<button class="button outline" type="button" data-match-reference-remove>Bỏ địa chỉ tham chiếu</button>' : '') + '</form>';
}

export function createReferenceLocationEditor({ sheet, body, showSheet, repository, owner }) {
  async function open() {
    const actor = owner();
    showSheet(title, '<p role="status" data-reference-loading>Đang tải địa chỉ…</p>');
    const loading = body.querySelector('[data-reference-loading]');
    const current = () => sheet.open && owner() === actor && body.contains(loading);
    try {
      const value = await repository().reference(actor);
      if (current()) showSheet(title, form(value.label));
    } catch {
      if (current()) showSheet(title, form('', 'Chưa thể tải địa chỉ tham chiếu.'));
    }
  }

  async function save(view, remove) {
    const actor = owner();
    const controls = [...view.querySelectorAll('button, input')];
    if (controls.some(element => element.disabled) || !actor) return;
    const note = view.querySelector('[role="status"]');
    note.textContent = 'Đang lưu…';
    const label = remove ? null : view.elements.address.value.trim();
    if (label === '') { note.textContent = 'Hãy nhập địa chỉ tham chiếu.'; return; }
    controls.forEach(element => { element.disabled = true; });
    const current = () => body.contains(view) && sheet.open && owner() === actor;
    try {
      const position = remove ? null : await currentPosition(navigator.geolocation);
      if (!current()) return;
      const value = await repository().saveReference(actor, label, position);
      if (current()) showSheet(title, form(value.label, remove ? 'Đã bỏ địa chỉ tham chiếu.' : 'Đã lưu địa chỉ tham chiếu.'));
    } catch {
      if (current()) note.textContent = 'Chưa thể lưu. Vui lòng kiểm tra quyền truy cập vị trí và thử lại.';
    } finally {
      controls.forEach(element => { element.disabled = false; });
    }
  }
  body.addEventListener('submit', event => {
    if (!event.target.matches('[data-match-reference]')) return;
    event.preventDefault();
    void save(event.target, false);
  });
  body.addEventListener('click', event => {
    const button = event.target.closest('[data-match-reference-remove]');
    if (button) void save(button.form, true);
  });
  return { open };
}
