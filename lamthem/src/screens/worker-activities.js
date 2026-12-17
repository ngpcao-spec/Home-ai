import { icon } from '../components/icons.js';
import { jadeThumbnail } from '../components/jade-illustrations.js';
import { formatHourlyMinimum, parseHourlyMinimum, searchActivityCatalogue } from '../domain/worker-activities.js';
import { escapeHtml } from '../utils/html.js';

const title = 'Công việc và mức lương';

function rateCard(item, draft) {
  const id = escapeHtml(item.id);
  const name = escapeHtml(item.name_vi);
  const glyph = item.category_code === 'food' ? 'utensils' : item.category_code === 'home' ? 'sparkles' : 'briefcase';
  return `<li class="rate-card">
    <div class="rate-card-heading">
      <span class="rate-glyph">${jadeThumbnail(item.category_code) || icon(glyph)}</span>
      <h3>${name}</h3>
      <button class="icon-button rate-remove" type="button" data-rates-action="remove" data-id="${id}"
        aria-label="Bỏ ${name}">${icon('close')}</button>
    </div>
    <label class="field">
      Mức lương tối thiểu
      <span class="rate-currency">
        <input name="rate-${id}" type="text" inputmode="numeric" autocomplete="off" maxlength="26"
          value="${escapeHtml(draft.rate)}" placeholder="Không yêu cầu" data-activity-rate="${id}"
          aria-label="Mức lương tối thiểu cho ${name}" aria-describedby="worker-rate-guidance">
        <span aria-hidden="true">₫/giờ</span>
      </span>
    </label>
    <button class="rate-toggle" type="button" role="switch" data-rates-action="toggle" data-id="${id}"
      aria-label="Nhận việc ${name}" aria-checked="${draft.active}" ${!item.available && !draft.active ? 'disabled' : ''}>
      <span class="rate-switch-track" aria-hidden="true"></span>
      <span data-rate-toggle-label>${draft.active ? 'Đang nhận việc' : 'Tạm tắt'}</span>
    </button>
    ${item.available ? '' : '<p class="rate-archived">Công việc đang tạm ngừng trong danh mục.</p>'}
  </li>`;
}

function editMarkup(selection, saved = false) {
  const selected = selection.catalogue.filter(item => selection.drafts.has(item.id));
  return `<form class="sheet-form worker-activity-form" data-worker-rates="edit" novalidate>
    <div class="sheet-callout rate-guidance">
      ${icon('coins')}
      <div id="worker-rate-guidance"><strong>Mức lương tối thiểu mỗi giờ</strong>
        <p>Để trống nếu bạn muốn nhận mọi mức lương.</p>
      </div>
    </div>
    <fieldset class="worker-rate-fields">
      ${selected.length ? `<ul class="rate-list" role="list">${selected.map(item => rateCard(item, selection.drafts.get(item.id))).join('')}</ul>`
        : '<p class="card rate-empty">Bạn chưa chọn công việc nào.</p>'}
      <button class="button outline" type="button" data-rates-action="picker"
        ${selection.catalogue.some(item => item.available && !selection.drafts.has(item.id)) ? '' : 'disabled'}>
        ${icon('plus')} Thêm công việc
      </button>
    </fieldset>
    <div class="rate-feedback">
      <p class="form-error" role="alert"></p>
      <p class="rate-success" role="status">${saved ? 'Đã lưu công việc và mức lương.' : ''}</p>
      <button class="button outline reload-rates" type="button" data-rates-action="retry" hidden>Tải lại danh sách</button>
    </div>
    <button class="button primary" type="submit">Lưu thay đổi</button>
  </form>`;
}

function catalogueMarkup(items, checked) {
  if (!items.length) return '<p class="card rate-empty" role="status">Không tìm thấy công việc phù hợp.</p>';
  const groups = new Map();
  for (const item of items) {
    if (!groups.has(item.category_name_vi)) groups.set(item.category_name_vi, []);
    groups.get(item.category_name_vi).push(item);
  }
  return [...groups].map(([name, entries]) => `<section class="rate-catalogue-group">
    <div class="jade-category-heading">${jadeThumbnail(entries[0].category_code)}<h3>${escapeHtml(name)}</h3></div>
    <div class="card rate-catalogue-options">${entries.map(item => `<label class="rate-catalogue-option">
      <input type="checkbox" data-rates-choice="${escapeHtml(item.id)}" ${checked.has(item.id) ? 'checked' : ''}>
      <span>${escapeHtml(item.name_vi)}</span>
    </label>`).join('')}</div>
  </section>`).join('');
}

function adoptSnapshot(selection, snapshot) {
  selection.catalogue = snapshot.catalogue;
  selection.revision = snapshot.revision;
  selection.drafts = new Map(snapshot.activities.map(item => [item.activity_id, {
    active: item.active,
    rate: formatHourlyMinimum(item.min_hourly_vnd),
  }]));
}

export function createWorkerActivitiesEditor({ sheet, body, showSheet, load, save, connectionMessage }) {
  let selection;

  const visible = current => current && selection === current && sheet.open && body.querySelector('[data-worker-rates]');
  const updatePickerButton = () => {
    const button = body.querySelector('[data-rates-action="add"]');
    const count = selection.checked.size;
    button.textContent = count ? `Thêm ${count} công việc` : 'Thêm công việc';
    button.disabled = count === 0;
  };

  function renderPickerResults(query) {
    const results = body.querySelector('.rate-catalogue-results');
    const unselected = selection.catalogue.filter(item => item.available && !selection.drafts.has(item.id));
    results.innerHTML = catalogueMarkup(searchActivityCatalogue(unselected, query), selection.checked);
    results.scrollTop = 0;
  }

  function openPicker() {
    selection.checked = new Set();
    showSheet('Chọn công việc', `<section class="sheet-form rate-picker" data-worker-rates="picker">
      <label class="field">Tìm công việc
        <input type="search" maxlength="100" autocomplete="off" placeholder="Ví dụ: Phục vụ, phụ bếp" data-rates-search>
      </label>
      <div class="rate-catalogue-results"></div>
      <div class="rate-picker-actions">
        <button class="button outline" type="button" data-rates-action="back">Quay lại</button>
        <button class="button primary" type="button" data-rates-action="add" disabled>Thêm công việc</button>
      </div>
    </section>`);
    renderPickerResults('');
  }

  function renderEditor({ saved = false, focus } = {}) {
    showSheet(title, editMarkup(selection, saved));
    if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
  }

  async function open(owner) {
    const current = { owner };
    selection = current;
    showSheet(title, '<p class="account-message" data-worker-rates role="status">Đang tải danh mục công việc…</p>');
    try {
      const snapshot = await load(owner);
      if (!visible(current)) return;
      adoptSnapshot(current, snapshot);
      renderEditor();
    } catch (error) {
      if (!visible(current)) return;
      const message = connectionMessage(error, 'Không thể tải danh mục công việc lúc này.');
      showSheet(title, `<div class="sheet-form" data-worker-rates>
        <p class="account-message" role="alert">${escapeHtml(message)}</p>
        <button class="button outline" type="button" data-rates-action="retry">Thử lại</button>
      </div>`);
    }
  }

  async function saveSelection(form) {
    const current = selection;
    if (!visible(current) || current.saving) return;
    const message = form.querySelector('.form-error');
    const retry = form.querySelector('.reload-rates');
    form.querySelector('[aria-invalid="true"]')?.removeAttribute('aria-invalid');
    message.textContent = '';
    form.querySelector('.rate-success').textContent = '';
    retry.hidden = true;

    const entries = [];
    for (const [id, draft] of current.drafts) {
      const parsed = parseHourlyMinimum(draft.rate);
      if (parsed.error) {
        const field = form.elements.namedItem(`rate-${id}`);
        message.textContent = parsed.error;
        field.setAttribute('aria-invalid', 'true');
        field.focus();
        return;
      }
      entries.push({ activity_id: id, min_hourly_vnd: parsed.value, active: draft.active });
    }

    const fields = form.querySelector('fieldset');
    const submit = form.querySelector('[type="submit"]');
    current.saving = true;
    fields.disabled = submit.disabled = true;
    submit.textContent = 'Đang lưu…';
    try {
      const snapshot = await save(current.owner, current.revision, entries);
      if (!visible(current)) return;
      adoptSnapshot(current, snapshot);
      renderEditor({ saved: true, focus: '[type="submit"]' });
    } catch (error) {
      if (!visible(current)) return;
      const refresh = error?.code === '40001'
        || error?.message === 'LAMTHEM_ACTIVITY_UNAVAILABLE';
      message.textContent = refresh ? 'Danh sách đã thay đổi. Hãy tải lại trước khi lưu.'
        : connectionMessage(error, 'Không thể lưu công việc. Vui lòng thử lại.');
      retry.hidden = !refresh;
    } finally {
      current.saving = false;
      fields.disabled = submit.disabled = false;
      submit.textContent = 'Lưu thay đổi';
    }
  }

  body.addEventListener('click', event => {
    const button = event.target.closest('[data-rates-action]');
    if (!button || !visible(selection) || selection.saving) return;
    const { ratesAction, id } = button.dataset;
    if (ratesAction === 'picker') openPicker();
    if (ratesAction === 'back') renderEditor({ focus: '[data-rates-action="picker"]' });
    if (ratesAction === 'retry') void open(selection.owner);
    if (ratesAction === 'remove') {
      selection.drafts.delete(id);
      renderEditor({ focus: '[data-rates-action="picker"]' });
    }
    if (ratesAction === 'add') {
      for (const choice of selection.checked) selection.drafts.set(choice, { active: true, rate: '' });
      renderEditor({ focus: '[data-rates-action="picker"]' });
    }
    if (ratesAction === 'toggle') {
      const draft = selection.drafts.get(id);
      draft.active = !draft.active;
      const item = selection.catalogue.find(entry => entry.id === id);
      button.disabled = !item.available && !draft.active;
      button.setAttribute('aria-checked', String(draft.active));
      button.querySelector('[data-rate-toggle-label]').textContent = draft.active ? 'Đang nhận việc' : 'Tạm tắt';
      body.querySelector('.rate-success').textContent = '';
    }
  });

  body.addEventListener('input', ({ target }) => {
    if (!visible(selection)) return;
    if (target.hasAttribute('data-rates-search')) renderPickerResults(target.value);
    if (target.dataset.activityRate) {
      selection.drafts.get(target.dataset.activityRate).rate = target.value;
      target.removeAttribute('aria-invalid');
      body.querySelector('.form-error').textContent = '';
      body.querySelector('.rate-success').textContent = '';
    }
  });

  body.addEventListener('focusout', ({ target }) => {
    const draft = selection?.drafts?.get(target.dataset.activityRate);
    if (!draft || !visible(selection)) return;
    const parsed = parseHourlyMinimum(target.value);
    if (parsed.error) return;
    draft.rate = formatHourlyMinimum(parsed.value);
    target.value = draft.rate;
  });

  body.addEventListener('change', ({ target }) => {
    if (!visible(selection) || !target.dataset.ratesChoice) return;
    if (target.checked) selection.checked.add(target.dataset.ratesChoice);
    else selection.checked.delete(target.dataset.ratesChoice);
    updatePickerButton();
  });

  body.addEventListener('submit', event => {
    if (event.target.dataset.workerRates !== 'edit') return;
    event.preventDefault();
    void saveSelection(event.target);
  });

  sheet.addEventListener('close', () => {
    if (!sheet.open) selection = null;
  });
  return { open, reset: () => { selection = null; } };
}
