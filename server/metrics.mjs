export function num(v, fallback = 0) {
  if (v === null || v === undefined || v === '' || v === '--') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function round(v, d = 2) {
  const f = 10 ** d;
  return Math.round((num(v) + Number.EPSILON) * f) / f;
}

// Reports with no attributed sales use 999 for paid traffic and 0 for no spend.
// Other views with their own zero-sales fallback retain it at the call site.
export function adCostPercent(spend,sales) {
  return sales > 0 ? round((spend / sales) * 100, 1) : (spend > 0 ? 999 : 0);
}
export function ratePercent(part,total,fallback=0) {
  return total > 0 ? round((part / total) * 100, 2) : fallback;
}
