const motif = [[0, 659.25], [0.18, 880], [0.44, 783.99], [0.68, 1046.5]];
const repeatMs = 2000;
const ringingLimitMs = 20_000;

export function createOfferSound({
  contextType = globalThis.AudioContext ?? globalThis.webkitAudioContext,
  now = () => performance.now(), schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  let context;
  let output;
  let timer;
  let generation = 0;

  async function unlock() {
    if (!contextType) return false;
    try {
      context ??= new contextType();
      if (context.state !== 'running') await context.resume();
      return context.state === 'running';
    } catch {
      return false;
    }
  }

  function stop() {
    generation++;
    cancel(timer);
    if (output) {
      output.disconnect();
      output = null;
    }
  }

  function play(repeat = false) {
    stop();
    if (context?.state !== 'running') return false;
    const current = generation;
    const deadline = now() + ringingLimitMs;
    output = context.createGain();
    output.gain.value = 0.29;
    output.connect(context.destination);
    const voice = output;

    function phrase() {
      if (current !== generation) return;
      const remaining = deadline - now();
      if (remaining <= 0 || context.state !== 'running') {
        stop();
        return;
      }
      const start = context.currentTime;
      for (const [offset, frequency] of motif) {
        const note = start + offset;
        if (offset * 1000 >= remaining) break;
        const end = Math.min(note + 0.24, start + remaining / 1000);
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        envelope.gain.setValueAtTime(0, note);
        envelope.gain.linearRampToValueAtTime(0.4, Math.min(note + 0.028, end));
        envelope.gain.linearRampToValueAtTime(0, end);
        oscillator.connect(envelope);
        envelope.connect(voice);
        oscillator.start(note);
        oscillator.stop(end);
        oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
      }
      timer = schedule(repeat ? phrase : stop, repeat ? Math.min(repeatMs, remaining) : 950);
    }
    phrase();
    return true;
  }

  return { supported: Boolean(contextType), ready: () => context?.state === 'running', unlock, play, stop };
}
