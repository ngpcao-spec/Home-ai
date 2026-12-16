export function createInvitationRepository(client) {
  async function call(name, owner, fields = {}) {
    const { data, error } = await client.rpc(name, { p_owner: owner, ...fields });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_INVITATION_OWNER');
    return data;
  }

  return {
    wave: (owner, job, criteria, confirmation) => call('lamthem_invitation_wave', owner, {
      p_job_id: job, p_mode: criteria.mode, p_radius: criteria.radius, p_expand: criteria.expand,
      p_selected: criteria.selected, p_expected: confirmation?.candidates ?? null, p_key: confirmation?.key ?? null,
    }),
    progress: (owner, job) => call('lamthem_invitation_progress', owner, { p_job_id: job }),
    stop: (owner, job) => call('lamthem_stop_recruitment', owner, { p_job_id: job }),
    inbox: (owner, accepted, before = null) => call('lamthem_invitation_inbox', owner, {
      p_accepted: accepted, p_before: before,
    }),
    detail: (owner, id) => call('lamthem_invitation_inbox', owner, { p_invitation: id }),
    respond: (owner, id, accept) => call('lamthem_respond_invitation', owner, { p_invitation: id, p_accept: accept }),
    calendar: (owner, first, last) => call('lamthem_invitation_calendar', owner, { p_first: first, p_last: last }),
    notifications: owner => call('lamthem_invitation_notifications', owner),
  };
}
