import png from 'npm:pngjs@7.0.0';
import { createBankQrHandler } from './handler.js';

Deno.serve(createBankQrHandler({
  png: png.PNG,
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigin: 'https://ngpcao-spec.github.io',
}));
