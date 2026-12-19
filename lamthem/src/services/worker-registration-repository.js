import { readRules } from '../screens/schedule.js';
import { RADIUS_OPTIONS } from './profile-repository.js';

export function createWorkerRegistrationRepository(client) {
  async function rpc(name, owner, fields = {}) {
    const { data, error } = await client.rpc(name, { p_owner: owner, ...fields });
    if (error) throw error;
    return data;
  }

  return {
    async load(owner) {
      const data = await rpc('lamthem_get_worker_registration', owner);
      if (data?.user_id !== owner || !Array.isArray(data.catalogue) || !Array.isArray(data.activities)
        || !RADIUS_OPTIONS.includes(data.radius_m) || !/^[0-9a-f]{64}$/.test(data.revision)) {
        throw new Error('Invalid Làm Thêm registration preferences');
      }
      return {
        catalogue: data.catalogue.map(item => ({
          ...item, label: item.name_vi, category: item.category_name_vi, synonyms: item.synonyms ?? [],
        })),
        suggestions: { popular: data.suggestions?.popular ?? [], defaults: data.suggestions?.defaults ?? undefined },
        revision: data.revision,
        activities: data.activities,
        radius: data.radius_m,
        address: data.label ?? '',
        weekly: readRules({ owner, rules: data.rules }, owner).weekly,
      };
    },
    async save(owner, changes) {
      const data = await rpc('lamthem_save_worker_registration', owner, { p_changes: changes });
      if (data?.owner !== owner) throw new Error('Invalid Làm Thêm registration confirmation');
    },
  };
}
