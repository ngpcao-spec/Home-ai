Deno.serve(request => {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (request.headers.get('Origin') === 'https://ngpcao-spec.github.io') {
    headers.set('Access-Control-Allow-Origin', 'https://ngpcao-spec.github.io');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
    headers.set('Vary', 'Origin');
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

  // Cached clients can still record departures. This retired endpoint has no side effects.
  return Response.json({ error: 'LAMTHEM_DEPARTURE_ROUTE_RETIRED' }, { status: 410, headers });
});
