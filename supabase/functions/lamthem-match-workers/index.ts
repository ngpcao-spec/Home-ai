import { createMatchingHandler } from './handler.js';

const env = (name: string) => Deno.env.get(name);
Deno.serve(createMatchingHandler({ env, log: (metrics: object) => console.info(JSON.stringify(metrics)) }));
