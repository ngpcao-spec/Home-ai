import { createMatchingHandler } from './handler.js';
import { createAmazonMatchingRouter } from './routing.js';

const env = (name: string) => Deno.env.get(name);
const routing = createAmazonMatchingRouter({
  key: env('LAMTHEM_MATCH_ROUTE_KEY'),
  region: env('LAMTHEM_MATCH_ROUTE_REGION'),
  travelMode: env('LAMTHEM_MATCH_TRAVEL_MODE'),
  maxPairs: Number(env('LAMTHEM_MATCH_ROUTE_PAIR_LIMIT')),
});
Deno.serve(createMatchingHandler({ env, routing, log: (metrics: object) => console.info(JSON.stringify(metrics)) }));
