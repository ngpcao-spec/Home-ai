const candidateKey = /^[0-9a-f]{64}$/;
const photoPath = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/photo\.jpg$/;
const maxPhotoBytes = 420 * 1024;

export function validPhotoBatch(ids) {
  return Array.isArray(ids) && ids.length >= 1 && ids.length <= 8
    && ids.every(id => typeof id === 'string' && candidateKey.test(id));
}

export async function readMatchingPhotos({ base, fetcher, serverHeaders, signal, owner, ids, paths }) {
  const form = new FormData();
  form.set('owner', owner);
  await Promise.all([...new Set(ids)].map(async id => {
    const path = paths?.[id];
    if (typeof path !== 'string' || !photoPath.test(path)) return;
    try {
      const photo = await fetcher(base + '/storage/v1/object/authenticated/lamthem-profile-photos/' + path, {
        headers: { ...serverHeaders, 'Cache-Control': 'no-store' }, redirect: 'error', signal,
      });
      if (!photo.ok || photo.headers.get('content-type')?.split(';')[0] !== 'image/jpeg'
        || Number(photo.headers.get('content-length')) > maxPhotoBytes) return;
      const blob = await photo.blob();
      if (blob.size < 4 || blob.size > maxPhotoBytes) return;
      const bytes = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return;
      form.set(id, blob.slice(0, blob.size, 'image/jpeg'), 'photo.jpg');
    } catch {
      // One unavailable portrait must not affect other matching results.
    }
  }));
  return form;
}
