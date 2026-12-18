import { recruitmentPayload } from '../domain/recruitment.js';

export function createRecruitmentRepository(client) {
  async function owned(result, owner) {
    const { data, error } = await result;
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('Invalid Làm Thêm recruitment owner');
    return data;
  }

  const rpc = (name, owner, fields = {}) => owned(client.rpc('lamthem_' + name, { p_owner: owner, ...fields }), owner);

  return {
    catalogue: owner => rpc('recruitment_catalogue', owner),
    async suggestions(owner) {
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 2400);
      try {
        const call = client.rpc('lamthem_recruitment_suggestions', { p_owner: owner }).abortSignal(controller.signal);
        return await owned(call, owner);
      } finally {
        clearTimeout(deadline);
      }
    },
    list: (owner, before) => rpc('list_recruitment', owner, {
      p_before: before?.updated_at ?? null, p_before_id: before?.id ?? null,
    }),
    load: (owner, id) => rpc('get_recruitment', owner, { p_job_id: id }),
    save: (owner, request, key, confirm) => rpc('save_recruitment', owner, {
      p_job_id: request.id, p_revision: request.revision, p_key: key,
      p_input: recruitmentPayload(request), p_confirm: confirm,
    }),
    parse: (owner, text, source) => owned(client.functions.invoke('lamthem-parse-request', {
      body: { owner, text, ...(source && { source }) }, timeout: 33000,
    }), owner),
    transcribe(owner, audio) {
      const body = new FormData();
      body.set('file', audio, 'lamthem-audio');
      body.set('owner', owner);
      return owned(client.functions.invoke('lamthem-parse-request', { body, timeout: 33000 }), owner);
    },
  };
}
