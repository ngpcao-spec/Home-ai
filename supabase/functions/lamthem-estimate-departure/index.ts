import { createDepartureHandler } from './handler.js';

Deno.serve(createDepartureHandler({
  env: (name: string) => Deno.env.get(name),
  log: (metrics: object) => console.info(JSON.stringify(metrics)),
}));
