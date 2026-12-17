import { createEvidenceHandler } from './handler.js';

Deno.serve(createEvidenceHandler({
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigin: 'https://ngpcao-spec.github.io',
}));
