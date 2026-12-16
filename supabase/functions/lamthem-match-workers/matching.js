export const searchRadii = ['1000', '3000', '5000', '10000', '15000', '20000', 'nha_trang'];
export const searchModes = ['auto', 'manual', 'favorites'];
export const pageSize = 30;

export function automaticSelection(eligible, remaining) {
  const selection = eligible.slice(0, Math.min(eligible.length, remaining * 2));
  if (selection.length && selection.every(candidate => candidate.rating !== null)) {
    const newcomer = eligible.find(candidate => candidate.rating === null);
    if (newcomer) selection[selection.length - 1] = newcomer;
  }
  return selection;
}

export function decideWorkers(snapshot, { page, expanded }) {
  const eligible = snapshot.candidates;
  const selection = snapshot.mode === 'auto' ? automaticSelection(eligible, snapshot.remaining) : [];
  const selected = new Set(selection.map(candidate => candidate.id));
  const pages = Math.max(1, Math.ceil(eligible.length / pageSize));
  const currentPage = Math.min(page, pages);
  const candidates = eligible.slice((currentPage - 1) * pageSize, currentPage * pageSize)
    .map(({ id, name, avatar, rating, review_count, distance_m, favorite }) => ({
      id, name, avatar, rating, review_count, distance_m, favorite, planned_selection: selected.has(id),
    }));
  const result = {
    status: 'ok', mode: snapshot.mode, activity: snapshot.activity, remaining: snapshot.remaining,
    eligible_count: eligible.length, page: currentPage, pages,
    candidates, planned_count: selection.length,
    needs_expansion: snapshot.mode === 'favorites' && !expanded && eligible.length < snapshot.remaining,
    unverified: {
      locations: snapshot.counts.unknown_location,
      requirements: snapshot.counts.requirements_unknown,
    },
  };
  return { result, metrics: {
    ...snapshot.counts, eligible: eligible.length, sql_ms: snapshot.sql_ms,
  } };
}
