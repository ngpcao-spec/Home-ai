export function createSavedNeedsRepository(client) {
  async function rpc(name, owner, parameters = {}) {
    const { data, error } = await client.rpc('lamthem_' + name, { p_owner: owner, ...parameters });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('Invalid Làm Thêm saved need owner');
    return data;
  }

  return {
    list: (owner, before) => rpc('list_saved_needs', owner, {
      p_before: before?.updated_at ?? null,
      p_before_id: before?.id ?? null,
    }),
    save: (owner, need) => rpc('save_need', owner, {
      p_id: need.id, p_revision: need.revision, p_name: need.name, p_template: need.template,
    }),
    remove: (owner, need) => rpc('remove_need', owner, { p_id: need.id, p_revision: need.revision }),
  };
}
