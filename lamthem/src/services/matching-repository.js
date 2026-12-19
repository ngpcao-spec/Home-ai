export function createMatchingRepository(client) {
  async function owned(response, owner) {
    const { data, error } = await response;
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_MATCH_OWNER');
    return data;
  }
  const rpc = (name, owner, data = {}) => owned(client.rpc(name, { p_owner: owner, ...data }), owner);
  const coordinates = position => ({ p_latitude: position?.latitude ?? null, p_longitude: position?.longitude ?? null });

  return {
    async search(owner, job, criteria) {
      const data = await owned(client.functions.invoke('lamthem-match-workers', {
        body: { owner, job, ...criteria }, timeout: 22000,
      }), owner);
      if (typeof data.result?.status !== 'string') throw new Error('INVALID_MATCH_RESULT');
      return data.result;
    },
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
