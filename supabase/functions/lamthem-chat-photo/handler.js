const BUCKET = 'lamthem-chat-photos';
const PHOTO_BYTES = 480 * 1024;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const DIGIT_ID = /^[1-9][0-9]{0,18}$/;
const SQL_ERRORS = {
  LAMTHEM_CHAT_FORBIDDEN: 403, LAMTHEM_RECRUITMENT_FORBIDDEN: 403, LAMTHEM_CHAT_CLOSED: 409,
  LAMTHEM_CHAT_KEY_CONFLICT: 409, LAMTHEM_CHAT_PHOTO_MISSING: 422, LAMTHEM_CHAT_PHOTO_INVALID: 422,
};

class PhotoError extends Error {
  constructor(code, status) {
    super(code);
    this.status = status;
  }
}

async function readBounded(stream, limit) {
  if (!stream) throw new PhotoError('PHOTO_INVALID', 422);
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new PhotoError('PHOTO_TOO_LARGE', 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function normalizePhoto(jpeg, bytes) {
  try {
    const { width, height, data } = jpeg.decode(bytes, {
      formatAsRGBA: true, useTArray: true, tolerantDecoding: false, maxResolutionInMP: 1.44, maxMemoryUsageInMB: 40,
    });
    if (width < 1 || height < 1 || width > 1200 || height > 1200) throw new Error('Unexpected dimensions');
    // Passing only pixels and dimensions discards EXIF, comments and every original JPEG segment.
    for (const quality of [80, 65, 48]) {
      const output = jpeg.encode({ width, height, data }, quality).data;
      if (output.length <= PHOTO_BYTES) return output;
    }
  } catch {
    throw new PhotoError('PHOTO_INVALID', 422);
  }
  throw new PhotoError('PHOTO_TOO_LARGE', 413);
}

const validPath = (invitation, path) => typeof path === 'string' && path.startsWith(invitation + '/')
  && /^[a-f0-9]{64}\.jpg$/.test(path.slice(invitation.length + 1));

export function createChatPhotoHandler({ jpeg, url, anonKey, serviceKey, allowedOrigin, fetcher = fetch }) {
  const project = url?.replace(/\/$/, '');
  const serviceHeaders = { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey };
  const call = (address, options) => fetcher(project + address, { ...options, redirect: 'error', signal: AbortSignal.timeout(10000) });

  async function rpc(name, fields, authorization) {
    const headers = authorization ? { apikey: anonKey, Authorization: authorization } : serviceHeaders;
    const response = await call('/rest/v1/rpc/' + name, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
    });
    if (response.ok) return response.json();
    const detail = await response.json().catch(() => null);
    if (Object.hasOwn(SQL_ERRORS, detail?.message)) throw new PhotoError(detail.message, SQL_ERRORS[detail.message]);
    if (response.status === 401) throw new PhotoError('SESSION_REQUIRED', 401);
    if (response.status === 403) throw new PhotoError('LAMTHEM_CHAT_FORBIDDEN', 403);
    throw new PhotoError('PHOTO_UNAVAILABLE', 503);
  }

  async function upload(request, authorization) {
    const owner = request.headers.get('x-chat-owner') ?? '';
    const invitation = request.headers.get('x-chat-invitation') ?? '';
    const key = request.headers.get('x-chat-key') ?? '';
    if (![owner, invitation, key].every(value => UUID.test(value) && value === value.toLowerCase())) {
      throw new PhotoError('PHOTO_INVALID', 422);
    }
    if (Number(request.headers.get('Content-Length')) > PHOTO_BYTES) throw new PhotoError('PHOTO_TOO_LARGE', 413);
    const raw = await readBounded(request.body, PHOTO_BYTES);
    if (raw[0] !== 0xff || raw[1] !== 0xd8 || raw.at(-2) !== 0xff || raw.at(-1) !== 0xd9) {
      throw new PhotoError('PHOTO_INVALID', 422);
    }
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)), value =>
      value.toString(16).padStart(2, '0')).join('');
    const common = { p_invitation: invitation, p_key: key, p_digest: digest };
    const ticket = await rpc('lamthem_chat_photo_prepare', { p_owner: owner, ...common }, authorization);
    if (ticket.owner !== owner) throw new PhotoError('LAMTHEM_CHAT_FORBIDDEN', 403);
    if (ticket.message) return ticket;
    const path = ticket.path;
    if (!validPath(invitation, path)) throw new PhotoError('PHOTO_UNAVAILABLE', 503);
    const image = normalizePhoto(jpeg, raw);
    const object = await call('/storage/v1/object/' + BUCKET + '/' + path, {
      method: 'POST',
      headers: { ...serviceHeaders, 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'x-upsert': 'false' },
      body: image,
    });
    if (!object.ok && object.status !== 409) {
      const error = await object.json().catch(() => null);
      if (String(error?.statusCode) !== '409' && error?.error !== 'Duplicate' && error?.code !== 'KeyAlreadyExists') {
        throw new PhotoError('PHOTO_UNAVAILABLE', 503);
      }
    }
    const result = await rpc('lamthem_chat_photo_publish', { p_actor: owner, ...common });
    if (result.owner !== owner) throw new PhotoError('PHOTO_UNAVAILABLE', 503);
    if (result.discarded === true) {
      // Only a committed, permanently discarded upload may be removed. A lost response may hide a published message.
      await call('/storage/v1/object/' + BUCKET, {
        method: 'DELETE', headers: { ...serviceHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] }),
      }).catch(() => {});
      throw new PhotoError('LAMTHEM_CHAT_CLOSED', 409);
    }
    return result;
  }

  async function download(request, authorization, headers) {
    let fields;
    try { fields = JSON.parse(new TextDecoder().decode(await readBounded(request.body, 2048))); }
    catch (error) { if (error instanceof PhotoError) throw error; throw new PhotoError('PHOTO_INVALID', 422); }
    const { owner, invitation, message } = fields ?? {};
    if (typeof owner !== 'string' || !UUID.test(owner) || typeof invitation !== 'string' || !UUID.test(invitation)
      || typeof message !== 'string' || !DIGIT_ID.test(message)) throw new PhotoError('PHOTO_INVALID', 422);
    const location = await rpc('lamthem_chat_photo_location', { p_owner: owner, p_invitation: invitation, p_message: message }, authorization);
    if (location.owner !== owner || !validPath(invitation, location.path)) throw new PhotoError('LAMTHEM_CHAT_FORBIDDEN', 403);
    const image = await call('/storage/v1/object/authenticated/' + BUCKET + '/' + location.path, { headers: serviceHeaders });
    if (!image.ok) throw new PhotoError('PHOTO_UNAVAILABLE', 503);
    const data = await readBounded(image.body, PHOTO_BYTES);
    return new Response(data, { headers: { ...headers, 'Content-Type': 'application/octet-stream' } });
  }

  return async request => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Origin' };
    const origin = request.headers.get('Origin');
    if (origin && origin !== allowedOrigin) return Response.json({ error: 'ORIGIN_NOT_ALLOWED' }, { status: 403, headers });
    Object.assign(headers, {
      'Access-Control-Allow-Origin': allowedOrigin,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-chat-owner, x-chat-invitation, x-chat-key',
    });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return Response.json({ error: 'METHOD_NOT_ALLOWED' }, { status: 405, headers });
    const authorization = request.headers.get('Authorization');
    if (!authorization || !/^Bearer [A-Za-z0-9_.-]+$/.test(authorization)) {
      return Response.json({ error: 'SESSION_REQUIRED' }, { status: 401, headers });
    }
    try {
      if (!project || !anonKey || !serviceKey) throw new PhotoError('PHOTO_UNAVAILABLE', 503);
      const type = request.headers.get('Content-Type')?.split(';')[0].trim();
      if (type === 'image/jpeg') return Response.json(await upload(request, authorization), { headers });
      if (type === 'application/json') return await download(request, authorization, headers);
      throw new PhotoError('PHOTO_INVALID', 415);
    } catch (error) {
      const safe = error instanceof PhotoError ? error : new PhotoError('PHOTO_UNAVAILABLE', 503);
      return Response.json({ error: safe.message }, { status: safe.status, headers });
    }
  };
}
