const photoBatchSize = 8;

function applyPhoto(element, url) {
  if (!url || element.querySelector('[data-uploaded-match-photo]')) return;
  const image = element.ownerDocument.createElement('img');
  image.dataset.uploadedMatchPhoto = '';
  image.alt = '';
  image.decoding = 'async';
  image.src = url;
  element.append(image);
}

export function createMatchingPhotos(body, load) {
  let current;
  let observer;

  function reset() {
    observer?.disconnect();
    if (!current) return;
    current.controller.abort();
    for (const url of current.urls.values()) URL.revokeObjectURL(url);
    current = null;
  }

  async function flush(gallery) {
    if (gallery.loading) return;
    gallery.loading = true;
    try {
      while (current === gallery && gallery.queue.size) {
        const ids = [...gallery.queue].slice(0, photoBatchSize);
        for (const id of ids) {
          gallery.queue.delete(id);
          gallery.requested.add(id);
        }
        const photos = await load(gallery.criteria, ids, gallery.controller.signal).catch(() => null);
        if (current !== gallery || !photos) return;
        for (const [id, photo] of photos) gallery.urls.set(id, URL.createObjectURL(photo));
        for (const element of body.querySelectorAll('[data-match-photo]')) {
          applyPhoto(element, gallery.urls.get(element.dataset.matchPhoto));
        }
      }
    } finally {
      gallery.loading = false;
    }
  }

  function show(state) {
    if (state.result?.status !== 'ok') {
      reset();
      return;
    }
    if (current?.result !== state.result) {
      reset();
      current = {
        result: state.result,
        criteria: { owner: state.editor.owner, job: state.request.id, mode: state.mode, radius: state.radius, expand: state.expand },
        controller: new AbortController(), queue: new Set(), requested: new Set(), urls: new Map(), loading: false,
      };
    }

    const gallery = current;
    observer?.disconnect();
    gallery.queue.clear();
    const toLoad = [];
    for (const element of body.querySelectorAll('[data-match-photo]')) {
      const id = element.dataset.matchPhoto;
      if (gallery.urls.has(id)) applyPhoto(element, gallery.urls.get(id));
      else if (!gallery.requested.has(id)) toLoad.push(element);
    }
    if (!toLoad.length) return;

    function enqueue(elements) {
      if (current !== gallery) return;
      for (const element of elements) {
        const id = element.dataset.matchPhoto;
        if (body.contains(element) && !gallery.requested.has(id)) gallery.queue.add(id);
      }
      void flush(gallery);
    }

    if (typeof IntersectionObserver === 'undefined') {
      enqueue(toLoad);
      return;
    }
    observer = new IntersectionObserver(entries => {
      const entering = [];
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting) entering.push(target);
        else if (body.contains(target)) gallery.queue.delete(target.dataset.matchPhoto);
      }
      enqueue(entering);
    }, { root: body, rootMargin: '64px 0px' });
    for (const element of toLoad) observer.observe(element);
  }

  return { show, reset };
}
