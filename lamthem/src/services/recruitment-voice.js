const maxMilliseconds = 30_000;
const acceptedTypes = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export function canRecordRecruitmentVoice() {
  return Boolean(navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder);
}

export async function recordRecruitmentVoice({ listening, finished }) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const release = () => stream.getTracks().forEach(track => track.stop());
  if (!listening()) {
    release();
    return null;
  }

  try {
    const mimeType = acceptedTypes.find(type => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
    const chunks = [];
    let canceled = false;
    let timer;
    const stop = () => {
      clearTimeout(timer);
      if (recorder.state !== 'inactive') recorder.stop();
      release();
    };
    recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data); });
    recorder.addEventListener('stop', () => {
      release();
      if (!canceled && listening()) finished(new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type }));
    }, { once: true });
    recorder.addEventListener('error', () => {
      clearTimeout(timer);
      canceled = true;
      release();
      if (listening()) finished(null);
    }, { once: true });
    recorder.start();
    timer = setTimeout(stop, maxMilliseconds);
    return { stop, cancel() { canceled = true; stop(); } };
  } catch (error) {
    release();
    throw error;
  }
}
