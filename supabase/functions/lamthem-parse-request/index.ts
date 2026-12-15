import { createRequestAssistHandler } from './handler.js';

Deno.serve(createRequestAssistHandler({
  env: (name: string) => Deno.env.get(name),
  log: (metrics: object) => console.info(JSON.stringify(metrics)),
}));
