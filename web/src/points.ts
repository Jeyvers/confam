// Reviewer points, like Google Maps Local Guides. Points are worked out from the reviews a person
// has written (never stored as a number), so they can't be edited directly. Only published reviews count.

export const POINTS = { review: 10, proof: 5, oldName: 15, detailed: 5 };
export const MAX_PROOFS = 4, MAX_OLD_NAMES = 3, DETAILED_CHARS = 150;

export function pointsFor(r: { proofs: number; oldNames: number; textLength: number }) {
  return POINTS.review
    + POINTS.proof * Math.min(r.proofs, MAX_PROOFS)
    + POINTS.oldName * Math.min(r.oldNames, MAX_OLD_NAMES)
    + (r.textLength >= DETAILED_CHARS ? POINTS.detailed : 0);
}

const LEVELS: [number, string][] = [
  [0, "New reviewer"],
  [50, "Careful buyer"],
  [150, "Trusted reviewer"],
  [300, "Market guide"],
  [600, "Confam legend"],
];
export function level(points: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1][0]) i++;
  const [from, name] = LEVELS[i];
  const next = LEVELS[i + 1];
  return {
    n: i + 1, name,
    next: next ? { at: next[0], name: next[1], left: next[0] - points } : null,
    progress: next ? (points - from) / (next[0] - from) : 1,
  };
}
