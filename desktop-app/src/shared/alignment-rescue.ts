import type {
  AlignmentRescueResult,
  AlignmentRescueStatistics,
  ComparisonProject,
  ComparisonRow,
  PairAlignmentRescue,
} from "./domain";

export const alignmentRescueAlgorithmVersion = "1.0" as const;

function stableHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function alignmentEvidenceFingerprint(row: ComparisonRow) {
  const peptideSignature = (side: "old" | "new") => {
    const protein = side === "old" ? row.oldProtein : row.newProtein;
    return (protein?.peptides ?? [])
      .map(
        (peptide) =>
          `${peptide.key}:${peptide.sequence}:${peptide.start}-${peptide.end}`,
      )
      .sort()
      .join("|");
  };
  const hspSignature = (row.metrics?.hsps ?? [])
    .map(
      (hsp) =>
        `${hsp.id}:${hsp.oldStart}-${hsp.oldEnd}:${hsp.newStart}-${hsp.newEnd}:${hsp.oldAligned}:${hsp.newAligned}:${hsp.selected}`,
    )
    .sort()
    .join("|");
  return stableHash(
    [
      row.oldProtein?.id ?? "",
      row.oldProtein?.sequence ?? "",
      peptideSignature("old"),
      row.newProtein?.id ?? "",
      row.newProtein?.sequence ?? "",
      peptideSignature("new"),
      hspSignature,
    ].join("\n"),
  );
}

export function summarizeSavedAlignment(
  row: ComparisonRow,
  oldAligned: string,
  newAligned: string,
): AlignmentRescueStatistics {
  const length = Math.max(oldAligned.length, newAligned.length);
  let alignedResidues = 0;
  let exactResidues = 0;
  let gaps = 0;
  let pairedOldResidues = 0;
  let pairedNewResidues = 0;
  let oldPosition = 0;
  let newPosition = 0;
  const alignedPairs = new Set<string>();
  for (let index = 0; index < length; index += 1) {
    const oldResidue = oldAligned[index] ?? "-";
    const newResidue = newAligned[index] ?? "-";
    if (oldResidue !== "-") oldPosition += 1;
    if (newResidue !== "-") newPosition += 1;
    if (oldResidue === "-" || newResidue === "-") gaps += 1;
    else {
      alignedResidues += 1;
      pairedOldResidues += 1;
      pairedNewResidues += 1;
      alignedPairs.add(`${oldPosition}:${newPosition}`);
      if (oldResidue === newResidue) exactResidues += 1;
    }
  }
  const sharedPeptidesAligned = row.peptideMetrics.sharedSequences.filter(
    (sequence) => {
      const old = row.oldProtein?.peptides.find(
        (peptide) => peptide.sequence === sequence,
      );
      const next = row.newProtein?.peptides.find(
        (peptide) => peptide.sequence === sequence,
      );
      if (!old || !next || old.end - old.start !== next.end - next.start)
        return false;
      for (let offset = 0; offset <= old.end - old.start; offset += 1) {
        if (!alignedPairs.has(`${old.start + offset}:${next.start + offset}`))
          return false;
      }
      return true;
    },
  ).length;
  return {
    identity: alignedResidues ? (exactResidues / alignedResidues) * 100 : 0,
    alignedResidues,
    exactResidues,
    gaps,
    oldCoverage: row.oldProtein?.length
      ? (pairedOldResidues / row.oldProtein.length) * 100
      : 0,
    newCoverage: row.newProtein?.length
      ? (pairedNewResidues / row.newProtein.length) * 100
      : 0,
    sharedPeptidesAligned,
  };
}

function resultScore(result: AlignmentRescueResult) {
  const statistics = result.statistics;
  return (
    statistics.sharedPeptidesAligned * 1_000_000 +
    Math.min(statistics.oldCoverage, statistics.newCoverage) * 10_000 +
    statistics.identity * 100 +
    statistics.alignedResidues -
    statistics.gaps * 0.01
  );
}

export function appendAlignmentRescueResults(
  project: ComparisonProject,
  pairId: string,
  results: AlignmentRescueResult[],
  timestamp = new Date().toISOString(),
): ComparisonProject {
  const existing = project.alignmentRescue?.pairs[pairId];
  const allResults = [...(existing?.results ?? []), ...results];
  const currentResults = results.filter(
    (result) =>
      result.algorithmVersion === alignmentRescueAlgorithmVersion &&
      result.evidenceFingerprint === results[0]?.evidenceFingerprint,
  );
  const recommended = [...currentResults].sort(
    (left, right) => resultScore(right) - resultScore(left),
  )[0];
  const pair: PairAlignmentRescue = {
    pairId,
    preferredResultId: existing?.preferredResultId ?? "standard",
    recommendedResultId: recommended?.id,
    results: allResults,
    history: [
      ...(existing?.history ?? []),
      {
        id: `alignment-audit:${pairId}:${timestamp}:run`,
        type: "rescue-run",
        timestamp,
        resultIds: results.map((result) => result.id),
        note: "Generated Sensitive BLAST and peptide-anchored alignment alternatives for this pair.",
      },
    ],
  };
  return {
    ...project,
    alignmentRescue: {
      pairs: { ...(project.alignmentRescue?.pairs ?? {}), [pairId]: pair },
    },
  };
}

export function selectPreferredAlignment(
  project: ComparisonProject,
  pairId: string,
  resultId: string,
  timestamp = new Date().toISOString(),
): ComparisonProject {
  const existing = project.alignmentRescue?.pairs[pairId];
  if (!existing) throw new Error("Run alignment rescue for this pair first.");
  if (
    resultId !== "standard" &&
    !existing.results.some((result) => result.id === resultId)
  ) {
    throw new Error("The selected alignment result could not be found.");
  }
  if (existing.preferredResultId === resultId) return project;
  const pair: PairAlignmentRescue = {
    ...existing,
    preferredResultId: resultId,
    history: [
      ...existing.history,
      {
        id: `alignment-audit:${pairId}:${timestamp}:preferred`,
        type: "preferred-alignment-changed",
        timestamp,
        resultIds: resultId === "standard" ? [] : [resultId],
        previousPreferredId: existing.preferredResultId,
        nextPreferredId: resultId,
        note: "Analyst changed the alignment shown first for this pair.",
      },
    ],
  };
  return {
    ...project,
    alignmentRescue: {
      pairs: { ...(project.alignmentRescue?.pairs ?? {}), [pairId]: pair },
    },
  };
}

export function isAlignmentResultCurrent(
  row: ComparisonRow,
  result: AlignmentRescueResult,
) {
  return (
    result.algorithmVersion === alignmentRescueAlgorithmVersion &&
    result.evidenceFingerprint === alignmentEvidenceFingerprint(row)
  );
}
