export function createInvitationRepository(client) {
  async function call(name, owner, fields = {}) {
    const { data, error } = await client.rpc(name, { p_owner: owner, ...fields });
    if (error) throw error;
    if (data?.owner !== owner) throw new Error('INVALID_INVITATION_OWNER');
    return data;
  }

  return {
    subscribe(owner, receive, connected) {
      let stopped = false;
      let channel;
      void client.realtime.setAuth().then(() => {
        if (stopped) return;
        channel = client.channel('lamthem-offer-user:' + owner, { config: { private: true } });
        for (const event of ['offer', 'closed', 'worker_refused', 'worker_accepted']) {
          channel.on('broadcast', { event }, ({ payload }) => {
            if (!stopped) receive(event, payload);
          });
        }
        channel.subscribe(status => {
          if (!stopped && status === 'SUBSCRIBED') connected?.();
        });
      }).catch(() => {});
      return () => {
        stopped = true;
        if (channel) void client.removeChannel(channel).catch(() => {});
      };
    },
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
    estimateDeparture: (owner, id, position) => call('lamthem_estimate_departure_eta', owner, {
      p_invitation: id, p_latitude: position?.latitude ?? null, p_longitude: position?.longitude ?? null,
    }),
  };
}
