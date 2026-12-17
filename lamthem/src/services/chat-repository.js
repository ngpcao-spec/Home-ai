function sessionError() {
  return new Error('Không xác thực được phiên nhắn tin.');
}

export function createChatRepository(client) {
  async function call(name, owner, fields = {}) {
    const { data, error } = await client.rpc('lamthem_chat_' + name, { p_owner: owner, ...fields });
    if (error) throw error;
    if (data?.owner !== owner) throw sessionError();
    return data;
  }

  async function photo(body, options) {
    const { data, error } = await client.functions.invoke('lamthem-chat-photo', { body, ...options });
    if (error) {
      const detail = await error.context?.json?.().catch(() => null);
      throw new Error(detail?.error || 'PHOTO_UNAVAILABLE');
    }
    return data;
  }

  return {
    history: (owner, invitation, { before = null, after = null } = {}) => call('history', owner, {
      p_invitation: invitation, p_before: before, p_after: after,
    }),
    send: (owner, invitation, key, text) => call('send_text', owner, {
      p_invitation: invitation, p_key: key, p_body: text,
    }),
    markRead: (owner, invitation, id) => call('mark_read', owner, { p_invitation: invitation, p_last: id }),
    unread: owner => call('unread', owner),
    broadcast: (owner, job, confirmation = null) => call('broadcast', owner, {
      p_job: job, p_key: confirmation?.key ?? null, p_body: confirmation?.text ?? null, p_audience: confirmation?.audience ?? null,
    }),
    async upload(owner, invitation, key, image) {
      const data = await photo(image, {
        headers: { 'Content-Type': 'image/jpeg', 'x-chat-owner': owner, 'x-chat-invitation': invitation, 'x-chat-key': key },
      });
      if (data?.owner !== owner || !data.message) throw sessionError();
      return data;
    },
    async download(owner, invitation, message, signal) {
      const data = await photo({ owner, invitation, message }, { signal });
      if (!(data instanceof Blob) || data.size === 0 || data.size > 480 * 1024) throw new Error('PHOTO_INVALID');
      return new Blob([data], { type: 'image/jpeg' });
    },
    subscribe(owner, message, status) {
      let stopped = false;
      let channel;
      void client.realtime.setAuth().then(() => {
        if (stopped) return;
        channel = client.channel('lamthem-chat-user:' + owner, { config: { private: true } })
          .on('broadcast', { event: 'message' }, ({ payload }) => {
            if (!stopped) message(payload);
          }).subscribe(state => { if (!stopped) status(state); });
      }).catch(() => { if (!stopped) status('CHANNEL_ERROR'); });
      return () => {
        stopped = true;
        if (channel) void client.removeChannel(channel).catch(() => {});
      };
    },
  };
}
