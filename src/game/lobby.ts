/** Small pure helpers behind the home lobby panels. */

/** Korean big-number units for combat power: exact below 100,000, then 만 / 억 / 조 / 경. */
export function fmtPower(n: number) {
  const v = Math.max(0, Math.round(n));
  if (v < 100_000) return v.toLocaleString();
  const units: [number, string][] = [[1e16, '경'], [1e12, '조'], [1e8, '억'], [1e4, '만']];
  for (const [u, name] of units) if (v >= u) return `${(v / u).toFixed(v / u >= 100 ? 0 : 1).replace(/\.0$/, '')}${name}`;
  return v.toLocaleString();
}

/** The main quest "더 높은 곳을 향해": reach floor 50, then every next 50 floors of the Tower of Trials. */
export function mainQuestTarget(highest: number) {
  return Math.max(50, Math.ceil((highest + 1) / 50) * 50);
}
