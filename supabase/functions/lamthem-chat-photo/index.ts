import jpeg from 'npm:jpeg-js@0.4.4';
import { createChatPhotoHandler } from './handler.js';

Deno.serve(createChatPhotoHandler({
  jpeg,
  url: Deno.env.get('SUPABASE_URL'),
  anonKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  allowedOrigin: Deno.env.get('LAMTHEM_CHAT_ORIGIN') ?? 'https://ngpcao-spec.github.io',
}));
