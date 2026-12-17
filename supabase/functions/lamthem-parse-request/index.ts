import { createRequestAssistHandler } from './handler.js';

declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };

type AssistMeasurement = {
  operation: string;
  model: string;
  outcome: string;
  duration_ms?: number;
  input_tokens?: number;
  output_tokens?: number;
  audio_seconds?: number;
};

async function record(metrics: AssistMeasurement) {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key || metrics.duration_ms == null) return;
  await fetch(url + '/rest/v1/rpc/lamthem_record_assist_metrics', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
    headers: { Authorization: 'Bearer ' + key, apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_operation: metrics.operation,
      p_model: metrics.model,
      p_ok: ['partial_suggestion', 'complete_suggestion', 'transcribed'].includes(metrics.outcome),
      p_duration: metrics.duration_ms,
      p_input: metrics.input_tokens,
      p_output: metrics.output_tokens,
      p_audio: metrics.audio_seconds,
    }),
  }).then(response => response.body?.cancel()).catch(() => {});
}

Deno.serve(createRequestAssistHandler({
  env: (name: string) => Deno.env.get(name),
  log(metrics: AssistMeasurement) {
    console.info(JSON.stringify(metrics));
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(record(metrics));
  },
}));
