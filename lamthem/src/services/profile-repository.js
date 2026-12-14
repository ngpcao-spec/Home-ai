export const RADIUS_OPTIONS = [1000, 3000, 5000, 10000, 15000, 20000];

export function normalizeProfileInput(values) {
  const phoneInput = String(values.phone ?? '').replace(/[\s().-]/g, '');
  const phone = /^0\d{9}$/.test(phoneInput) ? `+84${phoneInput.slice(1)}` : phoneInput;
  const radius = Number(values.radius);
  if (phone && !/^\+[1-9]\d{7,14}$/.test(phone)) {
    return { error: 'Số điện thoại chưa hợp lệ. Ví dụ: +84901234567.', field: 'phone' };
  }
  if (!RADIUS_OPTIONS.includes(radius)) {
    return { error: 'Hãy chọn phạm vi di chuyển trong danh sách.', field: 'radius' };
  }
  return {
    values: {
      p_display_name: String(values.name ?? '').trim(),
      p_phone: phone || null,
      p_city: String(values.city ?? '').trim(),
      p_area: String(values.area ?? '').trim(),
      p_radius_m: radius,
    },
  };
}

export function googleAvatar(value) {
  if (typeof value !== 'string' || value.length > 1024) return null;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && /^lh[3-6]\.googleusercontent\.com$/.test(url.hostname)
      && !url.username && !url.password && !url.port) return url.href;
  } catch {
    // A generated initial is used if the provider has no supported photo.
  }
  return null;
}

async function ownedProfile(result, owner) {
  const { data, error } = await result;
  if (error) throw error;
  if (data?.user_id !== owner) throw new Error('Unexpected Làm Thêm profile owner');
  return data;
}

export function createProfileRepository(client) {
  return {
    load(owner) {
      return ownedProfile(client.rpc('lamthem_get_profile'), owner);
    },
    update(profile, values) {
      return ownedProfile(client.rpc('lamthem_update_profile', {
        ...values,
        p_expected_user_id: profile.user_id,
        p_version: profile.version,
      }), profile.user_id);
    },
  };
}
