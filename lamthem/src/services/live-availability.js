export function currentPosition(location) {
  return new Promise((resolve, reject) => {
    if (!location) {
      reject(new Error('NO_GEOLOCATION'));
      return;
    }
    location.getCurrentPosition(({ coords, timestamp }) => {
      const latitude = coords.latitude;
      const longitude = coords.longitude;
      if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
        || !Number.isFinite(longitude) || Math.abs(longitude) > 180 || !Number.isFinite(timestamp)) {
        reject(new Error('INVALID_POSITION'));
        return;
      }
      resolve({ latitude, longitude, locatedAt: new Date(timestamp).toISOString() });
    }, reject, { maximumAge: 0, timeout: 12000 });
  });
}

export function createLiveAvailabilityRepository(client) {
  async function request(name, owner, params = {}) {
    const { data, error } = await client.rpc(name, { p_owner: owner, ...params });
    if (error) throw error;
    if (!data || data.owner !== owner || (data.until !== null && typeof data.until !== 'string')) {
      throw new Error('INVALID_AVAILABILITY');
    }
    const until = data.until === null ? null : Date.parse(data.until);
    if (until !== null && !Number.isFinite(until)) throw new Error('INVALID_AVAILABILITY');
    return until;
  }

  return {
    load: owner => request('lamthem_get_live_availability', owner),
    save(owner, until, position) {
      return request('lamthem_set_live_availability', owner, {
        p_until: until === null ? null : new Date(until).toISOString(),
        p_latitude: position?.latitude ?? null,
        p_longitude: position?.longitude ?? null,
        p_located_at: position?.locatedAt ?? null,
      });
    },
  };
}
