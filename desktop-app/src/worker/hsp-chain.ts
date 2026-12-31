import type { BlastDirection, BlastHsp, PairMetrics } from "../shared/domain";

export function intervalUnionLength(intervals: Array<[number, number]>) {
  const ordered = intervals
    .map(
      ([start, end]) => [Math.min(start, end), Math.max(start, end)] as const,
    )
    .sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  let length = 0;
  let currentStart = -1;
  let currentEnd = -1;
  for (const [start, end] of ordered) {
    if (start > currentEnd + 1) {
      if (currentStart >= 0 && currentEnd >= currentStart)
        length += currentEnd - currentStart + 1;
      currentStart = start;
      currentEnd = end;
    } else {
      currentEnd = Math.max(currentEnd, end);
    }
  }
  if (currentStart >= 0 && currentEnd >= currentStart)
    length += currentEnd - currentStart + 1;
  return length;
}

function canFollow(left: BlastHsp, right: BlastHsp) {
  return left.oldEnd < right.oldStart && left.newEnd < right.newStart;
}

export function selectHspChain(hsps: BlastHsp[]): BlastHsp[] {
  const ordered = [...hsps].sort(
    (left, right) =>
      left.oldEnd - right.oldEnd ||
      left.newEnd - right.newEnd ||
      right.bitScore - left.bitScore ||
      left.id.localeCompare(right.id),
  );
  const scores = ordered.map((hsp) => hsp.bitScore);
  const previous = ordered.map(() => -1);

  for (let right = 0; right < ordered.length; right += 1) {
    for (let left = 0; left < right; left += 1) {
      if (
        canFollow(ordered[left], ordered[right]) &&
        scores[left] + ordered[right].bitScore > scores[right]
      ) {
        scores[right] = scores[left] + ordered[right].bitScore;
        previous[right] = left;
      }
    }
  }

  let cursor = scores.reduce(
    (best, score, index) =>
      score > (scores[best] ?? Number.NEGATIVE_INFINITY) ? index : best,
    0,
  );
  const selected = new Set<number>();
  while (cursor >= 0 && ordered[cursor]) {
    selected.add(cursor);
    cursor = previous[cursor];
  }
  return ordered.map((hsp, index) => ({
    ...hsp,
    selected: selected.has(index),
  }));
}

export function aggregateHsps(
  hsps: BlastHsp[],
  oldLength: number,
  newLength: number,
  direction: BlastDirection,
): PairMetrics | undefined {
  if (!hsps.length) return undefined;
  const chained = selectHspChain(hsps);
  const selected = chained.filter((hsp) => hsp.selected);
  const alignedLength = selected.reduce(
    (sum, hsp) => sum + hsp.alignedLength,
    0,
  );
  const primary = [...selected].sort(
    (left, right) => right.bitScore - left.bitScore,
  )[0];
  return {
    identity: alignedLength
      ? (selected.reduce((sum, hsp) => sum + hsp.identicalResidues, 0) /
          alignedLength) *
        100
      : 0,
    positiveSimilarity: alignedLength
      ? (selected.reduce((sum, hsp) => sum + hsp.positiveResidues, 0) /
          alignedLength) *
        100
      : 0,
    oldCoverage: oldLength
      ? (intervalUnionLength(
          selected.map((hsp) => [hsp.oldStart, hsp.oldEnd]),
        ) /
          oldLength) *
        100
      : 0,
    newCoverage: newLength
      ? (intervalUnionLength(
          selected.map((hsp) => [hsp.newStart, hsp.newEnd]),
        ) /
          newLength) *
        100
      : 0,
    alignedLength,
    bitScore: selected.reduce((sum, hsp) => sum + hsp.bitScore, 0),
    eValue: Math.min(...selected.map((hsp) => hsp.eValue)),
    primaryHspId: primary?.id,
    selectedHspIds: selected.map((hsp) => hsp.id),
    hsps: chained,
    metricDirection: direction,
  };
}
