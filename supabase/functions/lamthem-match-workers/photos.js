const candidateKey = /^[0-9a-f]{64}$/;
const participantKey = /^(?:invitation:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|favorite:[0-9a-f]{64})$/;
const photoPath = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/photo\.jpg$/;
const maxPhotoBytes = 420 * 1024;

export function validPhotoBatch(ids) {
  return Array.isArray(ids) && ids.length >= 1 && ids.length <= 8
    && ids.every(id => typeof id === 'string' && candidateKey.test(id));
}

export function validParticipantPhotoBatch(refs) {
  return Array.isArray(refs) && refs.length >= 1 && refs.length <= 8
    && refs.every(ref => typeof ref === 'string' && participantKey.test(ref));
}

export async function readProfilePhotos({ base, fetcher, serverHeaders, signal, owner, ids, paths }) {
  async function download(path) {
    try {
      const photo = await fetcher(base + '/storage/v1/object/authenticated/lamthem-profile-photos/' + path, {
        headers: { ...serverHeaders, 'Cache-Control': 'no-store' }, redirect: 'error', signal,
      });
      if (!photo.ok || photo.headers.get('content-type')?.split(';')[0] !== 'image/jpeg'
        || Number(photo.headers.get('content-length')) > maxPhotoBytes) return null;
      const blob = await photo.blob();
      if (blob.size < 4 || blob.size > maxPhotoBytes) return null;
      const bytes = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
      return blob.slice(0, blob.size, 'image/jpeg');
    } catch {
      return null;
    }
  }

  const form = new FormData();
  form.set('owner', owner);
  const downloads = new Map();
  await Promise.all([...new Set(ids)].map(async id => {
    const path = paths?.[id];
    if (typeof path !== 'string' || !photoPath.test(path)) return;
    if (!downloads.has(path)) downloads.set(path, download(path));
    const blob = await downloads.get(path);
    if (blob) form.set(id, blob, 'photo.jpg');
  }));
  return form;
}
