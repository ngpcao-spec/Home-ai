// Each request has one common endpoint. A matrix therefore bills only the required pairs.
const batchSize = 350;
const modes = ['Scooter', 'Car', 'Pedestrian'];
const regions = ['ap-southeast-1', 'ap-southeast-5'];

function routeGroups(queries) {
  const groups = new Map();
  for (const query of queries) {
    const endpoint = query.direction === 'outbound' ? query.from : query.to;
    const key = JSON.stringify([query.direction, endpoint, query.depart_now ? null : query.departure]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(query);
  }
  return [...groups.values()];
}

function matrixRequest(group, travelMode) {
  const first = group[0];
  const outbound = first.direction === 'outbound';
  return {
    Origins: (outbound ? [first] : group).map(leg => ({ Position: leg.from })),
    Destinations: (outbound ? group : [first]).map(leg => ({ Position: leg.to })),
    TravelMode: travelMode,
    ...(first.depart_now ? { DepartNow: true } : { DepartureTime: first.departure }),
  };
}

export function createAmazonMatchingRouter({ key, region, travelMode, maxPairs, fetcher = fetch }) {
  if (!key || !regions.includes(region) || !modes.includes(travelMode) || !Number.isSafeInteger(maxPairs) || maxPairs < 1) return null;
  const endpoint = new URL('https://routes.geo.' + region + '.amazonaws.com/v2/route-matrix');
  endpoint.searchParams.set('key', key);
  return {
    async estimate(queries, signal) {
      const seconds = new Map();
      let requests = 0;
      let pairs = 0;
      for (const group of routeGroups(queries.slice(0, maxPairs))) {
        for (let offset = 0; offset < group.length; offset += batchSize) {
          if (signal.aborted) return { seconds, requests, pairs };
          const batch = group.slice(offset, offset + batchSize);
          requests += 1;
          pairs += batch.length;
          try {
            const response = await fetcher(endpoint, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(matrixRequest(batch, travelMode)),
              signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
            });
            if (!response.ok) return { seconds, requests, pairs };
            const data = await response.json();
            if (!Array.isArray(data?.RouteMatrix)) return { seconds, requests, pairs };
            const outbound = batch[0].direction === 'outbound';
            for (const [index, leg] of batch.entries()) {
              const cell = outbound ? data.RouteMatrix[0]?.[index] : data.RouteMatrix[index]?.[0];
              if (!cell || cell.Error || (cell.Status && cell.Status !== 'Ok')) continue;
              if (Number.isFinite(cell.Duration) && cell.Duration >= 0) seconds.set(leg.key, cell.Duration);
            }
          } catch {
            // Completed estimates still apply. Unavailable pairs stay unverified.
            return { seconds, requests, pairs };
          }
        }
      }
      return { seconds, requests, pairs };
    },
  };
}
