async function ownedActivities(result, owner) {
  const { data, error } = await result;
  if (error) throw error;
  if (data?.user_id !== owner || !Array.isArray(data.catalogue) || !Array.isArray(data.activities)
    || !/^[0-9a-f]{64}$/.test(data.revision)) {
    throw new Error('Invalid Làm Thêm activity selection');
  }
  return data;
}

export function createWorkerActivitiesRepository(client) {
  return {
    load(owner) {
      return ownedActivities(client.rpc('lamthem_get_worker_activities', {
        p_expected_user_id: owner,
      }), owner);
    },
    save(owner, revision, activities) {
      return ownedActivities(client.rpc('lamthem_save_worker_activities', {
        p_expected_user_id: owner,
        p_revision: revision,
        p_activities: activities,
      }), owner);
    },
  };
}
