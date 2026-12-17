export function createInvitationRepository(client) {
  async function call(name, owner, fields = {}) {
    const { data, error } = await client.rpc(name, { p_owner: owner, ...fields });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_INVITATION_OWNER');
    return data;
  }

  async function departure(owner, action, invitation, position) {
    const { data, error } = await client.functions.invoke('lamthem-estimate-departure', {
      body: { owner, action, invitation, position, consent: action === 'estimate' ? true : undefined }, timeout: 14000,
    });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_DEPARTURE_OWNER');
    return data;
  }

  return {
    wave: (owner, job, criteria, confirmation) => call('lamthem_invitation_wave', owner, {
      p_job_id: job, p_mode: criteria.mode, p_radius: criteria.radius, p_expand: criteria.expand,
      p_selected: criteria.selected, p_expected: confirmation?.candidates ?? null, p_key: confirmation?.key ?? null,
    }),
    progress: (owner, job) => call('lamthem_mission_recruitment_progress', owner, { p_job_id: job }),
    stop: (owner, job) => call('lamthem_stop_recruitment', owner, { p_job_id: job }),
    inbox: (owner, accepted, before = null) => call('lamthem_mission_inbox', owner, {
      p_accepted: accepted, p_before: before,
    }),
    detail: (owner, id) => call('lamthem_mission_invitation_detail', owner, { p_invitation: id }),
    respond: (owner, id, accept) => call('lamthem_respond_invitation', owner, { p_invitation: id, p_accept: accept }),
    calendar: (owner, first, last) => call('lamthem_invitation_calendar', owner, { p_first: first, p_last: last }),
    notifications: owner => call('lamthem_notification_center', owner),
    upcoming: owner => call('lamthem_mission_upcoming', owner),
    reconfirm: (owner, id) => call('lamthem_reconfirm_presence', owner, { p_invitation: id }),
    missionAction: (owner, id, action) => call('lamthem_mission_action', owner, { p_invitation: id, p_action: action }),
    missionResolution: (owner, id, action, reason) => call('lamthem_mission_resolution', owner, {
      p_invitation: id, p_action: action, p_reason: reason,
    }),
    departureAvailable: async owner => (await departure(owner, 'availability')).available === true,
    estimateDeparture: (owner, id, { latitude, longitude }) => departure(owner, 'estimate', id, { latitude, longitude }),
    subscribeDeparture(job, receive) {
      const channel = client.channel('lamthem-departure:' + job, { config: { private: true } })
        .on('broadcast', { event: 'estimate' }, ({ payload, meta }) => {
          if (!meta?.replayed) receive(payload);
        }).subscribe();
      return () => { void client.removeChannel(channel); };
    },
  };
}
