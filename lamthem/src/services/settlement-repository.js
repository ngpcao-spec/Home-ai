const QR_MAX_BYTES = 512 * 1024;
const QR_MAX_DIMENSION = 1024;

export async function prepareBankQr(file) {
  if (!file?.size || file.size > 12 * 1024 * 1024 || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
    throw new Error('QR_INVALID');
  }
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = imageUrl;
    await image.decode();
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    if (!longest || image.naturalWidth * image.naturalHeight > 24_000_000) throw new Error('QR_INVALID');
    const scale = Math.min(1, QR_MAX_DIMENSION / longest);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const imageBlob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!imageBlob || imageBlob.size > QR_MAX_BYTES) throw new Error('QR_TOO_LARGE');
    return imageBlob;
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function createSettlementRepository(client) {
  async function rpc(name, owner, values) {
    const { data, error } = await client.rpc('lamthem_payment_' + name, { p_owner: owner, ...values });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('PAYMENT_SESSION_CHANGED');
    return data;
  }

  async function bankQr(method, owner, { invitation, image } = {}) {
    const address = 'lamthem-bank-qr' + (invitation ? '?assignment=' + encodeURIComponent(invitation) : '');
    const headers = { 'x-payment-owner': owner };
    if (image) headers['Content-Type'] = 'image/png';
    const { data, error } = await client.functions.invoke(address, { method, headers, body: image });
    if (error) {
      const detail = await error.context?.json().catch(() => null);
      if (method === 'GET' && !invitation && detail?.error === 'QR_MISSING') return null;
      throw new Error(detail?.error ?? 'QR_UNAVAILABLE');
    }
    if (method !== 'GET') {
      if (data?.owner !== owner) throw new Error('PAYMENT_SESSION_CHANGED');
      return null;
    }
    if (!(data instanceof Blob) || data.size > QR_MAX_BYTES) throw new Error('QR_INVALID');
    return new Blob([data], { type: 'image/png' });
  }

  return {
    async detail(owner, id) { return (await rpc('read', owner, { p_invitation: id })).payment; },
    async team(owner, id) { return (await rpc('read', owner, { p_job: id })).summary; },
    async income(owner, before) { return (await rpc('read', owner, { p_before: before ?? null })).income; },
    async change(owner, id, action, args = {}) {
      const result = await rpc('write', owner, { p_invitation: id, p_action: action, ...args });
      return result.payment;
    },
    qr(owner, invitation) { return bankQr('GET', owner, { invitation }); },
    uploadQr(owner, image) { return bankQr('POST', owner, { image }); },
    deleteQr(owner) { return bankQr('DELETE', owner); },
  };
}
