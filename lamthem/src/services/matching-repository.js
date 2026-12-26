export function createMatchingRepository(client) {
  async function owned(response, owner) {
    const { data, error } = await response;
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_MATCH_OWNER');
    return data;
  }
  const rpc = (name, owner, data = {}) => owned(client.rpc(name, { p_owner: owner, ...data }), owner);
  const coordinates = position => ({ p_latitude: position?.latitude ?? null, p_longitude: position?.longitude ?? null });

  async function profilePhotos(owner, body, ids, signal) {
    const { data, error } = await client.functions.invoke('lamthem-match-workers', {
      body: { owner, ...body }, signal, timeout: 10000,
    });
    if (error) throw error;
    if (!(data instanceof FormData) || data.get('owner') !== owner) throw new Error('INVALID_MATCH_PHOTOS');
    const photos = new Map();
    for (const id of ids) {
      const photo = data.get(id);
      if (photo instanceof Blob && photo.type === 'image/jpeg' && photo.size > 0 && photo.size <= 420 * 1024) {
        photos.set(id, photo);
      }
    }
    return photos;
  }

  return {
    async search(owner, job, criteria) {
      const data = await owned(client.functions.invoke('lamthem-match-workers', {
        body: { owner, job, ...criteria }, timeout: 22000,
      }), owner);
      if (typeof data.result?.status !== 'string') throw new Error('INVALID_MATCH_RESULT');
      return data.result;
    },
    photos: (owner, job, { mode, radius, expand }, ids, signal) =>
      profilePhotos(owner, { job, mode, radius, expand, photo_ids: ids }, ids, signal),
    participantPhotos: (owner, refs, signal) =>
      profilePhotos(owner, { participants: refs }, refs, signal),
    setJobLocation: (owner, job, revision, position) => rpc('lamthem_set_match_job_location', owner, {
      p_job_id: job, p_revision: revision, ...coordinates(position),
    }),
    async profile(owner, job, candidate, { mode, radius, expand }) {
      const data = await rpc('lamthem_match_worker_profile', owner, {
        p_job_id: job, p_candidate: candidate, p_mode: mode, p_radius: radius, p_expand: expand,
      });
      if (data.status === 'unavailable') return null;
      if (data.status !== 'ok' || data.profile?.id !== candidate || !Array.isArray(data.profile.activities)) {
        throw new Error('INVALID_MATCH_PROFILE');
      }
      return data.profile;
    },
    reference: owner => rpc('lamthem_match_reference', owner),
    saveReference: (owner, label, position) => rpc('lamthem_set_match_reference', owner, {
      p_label: label, ...coordinates(position),
    }),
    favorites: owner => rpc('lamthem_match_favorites', owner),
    setFavorite: (owner, job, candidate, favorite) => rpc('lamthem_set_match_favorite', owner, {
      p_job_id: job, p_candidate: candidate, p_favorite: favorite,
    }),
  };
}
