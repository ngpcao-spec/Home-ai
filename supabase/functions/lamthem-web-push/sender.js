const endpointPattern = /^https:\/\/(?:fcm\.googleapis\.com\/fcm\/send\/|updates\.push\.services\.mozilla\.com\/wpush\/v2\/|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.push\.apple\.com\/)[A-Za-z0-9_:-]{8,}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function allowedPushEndpoint(endpoint) {
  return typeof endpoint === 'string' && endpoint.length <= 2048
    && !/[\r\n]/.test(endpoint) && endpointPattern.test(endpoint);
}

function delayFor(attempt, retryAfter, now) {
  const requested = /^\d+$/.test(retryAfter ?? '') ? Number(retryAfter)
    : Math.ceil((Date.parse(retryAfter) - now) / 1000);
  return Number.isFinite(requested) ? Math.max(20, requested) : 30 * (2 ** (attempt - 1));
}

export function createPushSender({ webpush, vapidDetails, fetchImpl = fetch, clock = Date.now }) {
  const authorization = new Map();
  async function send(item) {
    const start = clock();
    let sentAt = null;
    let repliedAt = null;
    const result = (outcome, code, delay = 0) => ({
      id: item.id, lease: item.lease, outcome, code, delay, ms: Math.max(0, Math.round(clock() - start)),
      sent_at: sentAt, replied_at: repliedAt,
    });
    const expires = Date.parse(item.valid_until);
    const ttl = Math.floor((expires - start) / 1000);
    if (!Number.isFinite(ttl) || ttl < 1) return result('stale', 'ttl');
    if (!allowedPushEndpoint(item.endpoint) || !uuid.test(item.id) || !uuid.test(item.binding)) {
      return result('invalid', 'invalid_endpoint');
    }

    let details;
    try {
      const offer = item.kind === 'received' && uuid.test(item.invitation) && Number.isFinite(Date.parse(item.occurred_at))
        ? { invitation: item.invitation, at: item.occurred_at } : {};
      const payload = JSON.stringify({ v: 1, ref: item.id, binding: item.binding, kind: item.kind, expires, ...offer });
      details = webpush.generateRequestDetails({
        endpoint: item.endpoint, keys: { p256dh: item.p256dh, auth: item.auth },
      }, payload, {
        vapidDetails, TTL: ttl, contentEncoding: 'aes128gcm', topic: item.id.replaceAll('-', ''),
        urgency: /^(received|presence_|message)/.test(item.kind) ? 'high' : 'normal',
      });
      const audience = new URL(item.endpoint).origin;
      const cached = authorization.get(audience);
      if (cached && start - cached.issuedAt < 2 * 60 * 60 * 1000) details.headers.Authorization = cached.value;
      else if (details.headers.Authorization) {
        if (authorization.size >= 16) authorization.delete(authorization.keys().next().value);
        authorization.set(audience, { value: details.headers.Authorization, issuedAt: start });
      }
    } catch {
      return result('invalid', 'invalid_keys');
    }
    // Use the library for RFC 8291/8292, not for HTTP. Fetch rejects redirects.
    try {
      sentAt = new Date(clock()).toISOString();
      const response = await fetchImpl(item.endpoint, { method: 'POST', headers: details.headers,
        body: details.body, redirect: 'error', signal: AbortSignal.timeout(5000) });
      repliedAt = new Date(clock()).toISOString();
      const retryAfter = response.headers.get('Retry-After');
      await response.body?.cancel().catch(() => {});
      if (response.ok) return result('accepted', 'http_' + response.status);
      if ([404, 410].includes(response.status)) return result('invalid', 'http_' + response.status);
      if ([408, 429].includes(response.status) || response.status >= 500) {
        const delay = delayFor(item.attempt, retryAfter, clock());
        return delay > 900 || start + delay * 1000 >= expires
          ? result('failed', 'retry_after_expiry') : result('retry', 'http_' + response.status, delay);
      }
      return result('failed', 'http_' + response.status);
    } catch {
      return result('retry', 'transport', delayFor(item.attempt, null, start));
    }
  }
  return {
    async run(batch) {
      const result = [];
      for (let offset = 0; offset < batch.length; offset += 10) {
        result.push(...await Promise.all(batch.slice(offset, offset + 10).map(send)));
      }
      return result;
    },
  };
}
