import { Buffer } from 'node:buffer';

const BUCKET = 'lamthem-bank-qr';
const MAX_BYTES = 512 * 1024;
const MAX_DIMENSION = 1024;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

class QrError extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

async function readPng(request, png) {
  if (!request.body || request.headers.get('Content-Type') !== 'image/png') throw new QrError('QR_INVALID', 422);
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) throw new QrError('QR_TOO_LARGE', 413);
  const bytes = new Uint8Array(MAX_BYTES);
  const reader = request.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > MAX_BYTES) {
        await reader.cancel().catch(() => {});
        throw new QrError('QR_TOO_LARGE', 413);
      }
      bytes.set(value, size);
      size += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  const header = new DataView(bytes.buffer);
  if (size < 33 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
    || header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452
    || ![header.getUint32(16), header.getUint32(20)].every(dimension => dimension > 0 && dimension <= MAX_DIMENSION)) {
    throw new QrError('QR_INVALID', 422);
  }
  let normalized;
  try {
    const { width, height, data } = png.sync.read(Buffer.from(bytes.subarray(0, size)));
    // Encoding only the pixels discards original ancillary chunks, including text and EXIF.
    normalized = png.sync.write({ width, height, data }, { colorType: 6 });
  } catch {
    throw new QrError('QR_INVALID', 422);
  }
  if (normalized.length > MAX_BYTES) throw new QrError('QR_TOO_LARGE', 413);
  return normalized;
}

export function createBankQrHandler({ png, url, anonKey, serviceKey, allowedOrigin, fetcher = fetch }) {
  const base = url?.replace(/\/$/, '');
  const privateHeaders = { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey };
  const storage = '/storage/v1/object/';
  const call = (path, options) => fetcher(base + path, {
    ...options, redirect: 'error', signal: AbortSignal.timeout(10000),
  });

  async function authorize(authorization, owner, invitation) {
    const response = await call('/rest/v1/rpc/lamthem_payment_qr_access', {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_owner: owner, p_invitation: invitation }),
    });
    if (response.status === 401 || response.status === 403) throw new QrError('QR_FORBIDDEN', response.status);
    if (!response.ok) throw new QrError('QR_UNAVAILABLE', 503);
    const ticket = await response.json();
    if (ticket.owner !== owner || typeof ticket.path !== 'string' || !ticket.path.endsWith('/qr.png')
      || !UUID.test(ticket.path.slice(0, -7)) || (!invitation && ticket.path !== owner + '/qr.png')) {
      throw new QrError('QR_FORBIDDEN', 403);
    }
    return ticket.path;
  }

  return async request => {
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    });
    const origin = request.headers.get('Origin');
    const json = (value, status = 200) => new Response(JSON.stringify(value), {
      status, headers: { ...Object.fromEntries(headers), 'Content-Type': 'application/json' },
    });
    if (origin && origin !== allowedOrigin) return json({ error: 'QR_FORBIDDEN' }, 403);
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'authorization, apikey, x-client-info, content-type, x-payment-owner');
      return new Response(null, { status: 204, headers });
    }
    try {
      if (!['GET', 'POST', 'DELETE'].includes(request.method)) throw new QrError('QR_INVALID', 405);
      if (!base || !serviceKey || !anonKey) throw new QrError('QR_UNAVAILABLE', 503);
      const authorization = request.headers.get('Authorization');
      if (!authorization?.startsWith('Bearer ')) throw new QrError('QR_FORBIDDEN', 401);
      const owner = request.headers.get('x-payment-owner') ?? '';
      const invitation = new URL(request.url).searchParams.get('assignment');
      if (!UUID.test(owner) || (invitation !== null && (!UUID.test(invitation) || request.method !== 'GET'))) {
        throw new QrError('QR_INVALID', 422);
      }
      const path = await authorize(authorization, owner, invitation);
      const object = BUCKET + '/' + path;
      if (request.method === 'GET') {
        const result = await call(storage + 'authenticated/' + object, { headers: privateHeaders });
        if (!result.ok) {
          const detail = await result.json().catch(() => null);
          if (result.status === 404 || String(detail?.statusCode) === '404') throw new QrError('QR_MISSING', 404);
          throw new QrError('QR_UNAVAILABLE', 503);
        }
        headers.set('Content-Type', 'application/octet-stream');
        return new Response(result.body, { headers });
      }
      if (request.method === 'DELETE') {
        const result = await call(storage + BUCKET, {
          method: 'DELETE', headers: { ...privateHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefixes: [path] }),
        });
        if (!result.ok) throw new QrError('QR_UNAVAILABLE', 503);
      } else {
        const bytes = await readPng(request, png);
        const result = await call(storage + object, {
          method: 'POST', headers: { ...privateHeaders, 'Content-Type': 'image/png', 'x-upsert': 'true' },
          body: bytes,
        });
        if (!result.ok) throw new QrError('QR_UNAVAILABLE', 503);
      }
      return json({ owner });
    } catch (error) {
      return error instanceof QrError ? json({ error: error.message }, error.status) : json({ error: 'QR_UNAVAILABLE' }, 503);
    }
  };
}
