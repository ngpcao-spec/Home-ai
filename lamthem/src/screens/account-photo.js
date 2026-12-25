import { compressChatPhoto } from '../services/chat-photo.js';

const initial = () => ({ url: '', busy: false, ready: false, message: '', error: false });

export function createAccountPhoto({ picker, getOwner, getRepository, changed }) {
  let state = initial();
  let generation = 0;
  let selection;

  function set(patch) {
    if (state.url && Object.hasOwn(patch, 'url') && state.url !== patch.url) URL.revokeObjectURL(state.url);
    state = { ...state, ...patch };
    changed();
  }

  function operation() {
    const owner = getOwner();
    const started = generation;
    if (!owner || state.busy) return null;
    return { owner, current: () => generation === started && getOwner() === owner };
  }

  function show(photo, message = '') {
    set({ url: photo ? URL.createObjectURL(photo) : '', busy: false, ready: true, error: false, message });
  }

  async function load() {
    const access = operation();
    if (!access || state.ready) return;
    set({ busy: true, message: '', error: false });
    try {
      const photo = await getRepository().load(access.owner);
      if (access.current()) show(photo);
    } catch {
      if (access.current()) set({ busy: false, error: true, message: 'Chưa thể tải ảnh đại diện.' });
    }
  }

  async function upload(file, access) {
    set({ busy: true, message: 'Đang lưu ảnh đại diện…', error: false });
    try {
      const photo = await compressChatPhoto(file);
      if (!access.current()) return;
      await getRepository().save(access.owner, photo);
      if (access.current()) show(photo, 'Đã lưu ảnh đại diện.');
    } catch (error) {
      if (!access.current()) return;
      const message = error.message === 'PHOTO_INVALID' ? 'Không đọc được ảnh. Hãy chọn ảnh khác.'
        : error.message === 'PHOTO_TOO_LARGE' ? 'Ảnh quá lớn. Hãy chọn ảnh nhỏ hơn.'
          : 'Chưa thể lưu ảnh. Vui lòng thử lại.';
      set({ busy: false, error: true, message });
    }
  }

  picker?.addEventListener('change', () => {
    const file = picker.files[0];
    const access = selection;
    selection = null;
    picker.value = '';
    if (file && access?.current() && !state.busy) void upload(file, access);
  });

  return {
    state: () => state,
    load,
    pick() {
      selection = operation();
      if (selection) picker?.click();
    },
    async remove() {
      const access = operation();
      if (!access || !state.url) return;
      set({ busy: true, message: 'Đang xóa ảnh đã tải…', error: false });
      try {
        await getRepository().remove(access.owner);
        if (access.current()) show(null, 'Đã xóa ảnh đã tải.');
      } catch {
        if (access.current()) set({ busy: false, error: true, message: 'Chưa thể xóa ảnh. Vui lòng thử lại.' });
      }
    },
    reset() {
      generation++;
      selection = null;
      if (picker) picker.value = '';
      if (state.url) URL.revokeObjectURL(state.url);
      state = initial();
    },
  };
}