const selector = '[data-participant-photo]';
const batchSize = 8;
const cacheLife = 60_000;
const cacheLimit = 32;

function visitAvatars(node, visit) {
  if (node.nodeType !== 1) return;
  if (node.matches(selector)) visit(node);
  node.querySelectorAll(selector).forEach(visit);
}

export function createParticipantPhotos(root, request) {
  let current;

  root.addEventListener('error', event => {
    if (event.target.matches?.('.participant-image')) event.target.hidden = true;
  }, true);

  function release(session, element) {
    const image = session.images.get(element);
    if (!image) return;
    session.images.delete(element);
    URL.revokeObjectURL(image.src);
    image.remove();
  }

  function stop() {
    if (!current) return;
    const session = current;
    current = null;
    session.abort.abort();
    session.mutations.disconnect();
    session.viewport?.disconnect();
    for (const element of session.images.keys()) release(session, element);
  }

  function draw(session, element, blob) {
    if (!blob || !root.contains(element) || session.images.has(element)) return;
    const image = element.ownerDocument.createElement('img');
    image.className = 'participant-image';
    image.dataset.participantUpload = '';
    image.alt = '';
    image.decoding = 'async';
    image.src = URL.createObjectURL(blob);
    session.images.set(element, image);
    element.append(image);
  }

  async function flush(session) {
    try {
      while (current === session && session.pending.size) {
        const refs = [...session.pending.keys()].slice(0, batchSize);
        const photos = await request(session.owner, refs, session.abort.signal).catch(() => null);
        if (current !== session) return;
        for (const ref of refs) {
          const elements = session.pending.get(ref);
          session.pending.delete(ref);
          if (!photos) continue;
          const blob = photos.get(ref);
          session.cache.set(ref, { blob, until: Date.now() + cacheLife });
          if (session.cache.size > cacheLimit) session.cache.delete(session.cache.keys().next().value);
          for (const element of elements) draw(session, element, blob);
        }
      }
    } finally {
      session.flushing = false;
    }
  }

  function queue(session, element) {
    if (session !== current || !root.contains(element) || session.images.has(element)) return;
    const ref = element.dataset.participantPhoto;
    const known = session.cache.get(ref);
    if (known?.until > Date.now()) {
      draw(session, element, known.blob);
      return;
    }
    session.cache.delete(ref);
    if (!session.pending.has(ref)) session.pending.set(ref, new Set());
    session.pending.get(ref).add(element);
    if (!session.flushing) {
      session.flushing = true;
      queueMicrotask(() => void flush(session));
    }
  }

  function setAccount(owner) {
    if (current?.owner === owner) return;
    stop();
    if (!owner) return;
    const session = { owner, abort: new AbortController(), cache: new Map(), images: new Map(), pending: new Map() };
    current = session;

    if (typeof IntersectionObserver !== 'undefined') {
      session.viewport = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          session.viewport.unobserve(entry.target);
          queue(session, entry.target);
        }
      }, { rootMargin: '64px 0px' });
    }
    const added = element => session.viewport ? session.viewport.observe(element) : queue(session, element);
    const removed = element => {
      if (root.contains(element)) return;
      session.viewport?.unobserve(element);
      release(session, element);
    };
    session.mutations = new MutationObserver(records => {
      for (const record of records) {
        record.removedNodes.forEach(node => visitAvatars(node, removed));
        record.addedNodes.forEach(node => visitAvatars(node, added));
      }
    });
    session.mutations.observe(root, { childList: true, subtree: true });
    root.querySelectorAll(selector).forEach(added);
  }

  return { setAccount };
}
