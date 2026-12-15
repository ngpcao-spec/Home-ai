export const searchRadii = ['1000', '3000', '5000', '10000', '15000', '20000', 'nha_trang'];
export const searchModes = ['auto', 'manual', 'favorites'];
export const pageSize = 30;

const validPoint = point => Array.isArray(point) && point.length === 2
  && Number.isFinite(point[0]) && Math.abs(point[0]) <= 180
  && Number.isFinite(point[1]) && Math.abs(point[1]) <= 90;
const samePoint = (from, to) => from[0] === to[0] && from[1] === to[1];
const routeKey = ({ from, to, departure, depart_now }) => JSON.stringify([from, to, departure, depart_now]);
const timestamp = value => typeof value === 'string' ? Date.parse(value) : NaN;
const hasRouteData = leg => validPoint(leg.from) && validPoint(leg.to) && Number.isFinite(timestamp(leg.deadline))
  && (leg.depart_now === true || (leg.depart_now === false && Number.isFinite(timestamp(leg.departure))));

export function automaticSelection(eligible, remaining) {
  const selection = eligible.slice(0, Math.min(eligible.length, remaining * 2));
  if (selection.length && selection.every(candidate => candidate.rating !== null)) {
    const newcomer = eligible.find(candidate => candidate.rating === null);
    if (newcomer) selection[selection.length - 1] = newcomer;
  }
  return selection;
}

export async function decideWorkers(snapshot, routing, { page, expanded, now, signal }) {
  const legs = new Map();
  const checkable = [];
  let routeUnverified = 0;
  let departureUnverified = 0;
  for (const candidate of snapshot.candidates) {
    if (candidate.departure_pending) {
      departureUnverified += 1;
      continue;
    }
    if (!Array.isArray(candidate.legs) || !candidate.legs.length || !candidate.legs.every(hasRouteData)) {
      routeUnverified += 1;
      continue;
    }
    checkable.push(candidate);
    for (const leg of candidate.legs) {
      const key = routeKey(leg);
      if (!legs.has(key)) legs.set(key, leg);
    }
  }

  const durations = new Map();
  const queries = [];
  for (const [key, leg] of legs) {
    if (samePoint(leg.from, leg.to)) durations.set(key, 0);
    else queries.push({ ...leg, key });
  }
  const started = performance.now();
  const routeResult = queries.length && routing
    ? await routing.estimate(queries, signal)
    : { seconds: new Map(), requests: 0, pairs: 0 };
  const routeMs = performance.now() - started;
  for (const [key, seconds] of routeResult.seconds) durations.set(key, seconds);

  const eligible = [];
  let routeConflict = 0;
  for (const candidate of checkable) {
    let tooFar = false;
    let unknown = false;
    let etaSeconds = null;
    for (const leg of candidate.legs) {
      const duration = durations.get(routeKey(leg));
      const departure = leg.depart_now ? now() : timestamp(leg.departure);
      if (!Number.isFinite(duration) || duration < 0 || !Number.isFinite(departure)) {
        unknown = true;
        continue;
      }
      if (duration * 1000 + departure > timestamp(leg.deadline)) tooFar = true;
      if (leg.show_eta) etaSeconds = duration;
    }
    if (tooFar) {
      routeConflict += 1;
    } else if (unknown) {
      routeUnverified += 1;
    } else {
      const { id, name, avatar, rating, review_count, distance_m, favorite } = candidate;
      eligible.push({ id, name, avatar, rating, review_count, distance_m, favorite, eta_seconds: etaSeconds });
    }
  }

  const selection = snapshot.mode === 'auto' ? automaticSelection(eligible, snapshot.remaining) : [];
  const selected = new Set(selection.map(candidate => candidate.id));
  const pages = Math.max(1, Math.ceil(eligible.length / pageSize));
  const currentPage = Math.min(page, pages);
  const candidates = eligible.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    .map(candidate => ({ ...candidate, planned_selection: selected.has(candidate.id) }));
  const result = {
    status: 'ok', mode: snapshot.mode, activity: snapshot.activity, remaining: snapshot.remaining,
    eligible_count: eligible.length, page: currentPage, pages,
    candidates, planned_count: selection.length,
    needs_expansion: snapshot.mode === 'favorites' && !expanded && eligible.length < snapshot.remaining,
    unverified: {
      locations: snapshot.counts.unknown_location,
      requirements: snapshot.counts.requirements_unknown,
      routes: routeUnverified,
      departures: departureUnverified,
    },
  };
  return { result, metrics: {
    ...snapshot.counts, route_conflict: routeConflict, route_unverified: routeUnverified + departureUnverified,
    route_departure_unknown: departureUnverified, eligible: eligible.length,
    sql_ms: snapshot.sql_ms, route_ms: Math.round(routeMs * 100) / 100,
    route_requests: routeResult.requests, route_pairs: routeResult.pairs,
  } };
}
