import type { ComparisonRow, PeptideEvidence, ProteinGroup } from "./domain";
import { buildRefinedAlignment } from "@shared/refined-alignment";

export const defaultSharedPeptideThreshold = 1;

export type PeptideDatabaseSummary = {
  oldTotal: number;
  newTotal: number;
  oldUnique: number;
  newUnique: number;
};

export type ReviewDecisionSummary = {
  exactMatch: number;
  equivalent: number;
  unique: number;
  unreviewed: number;
  needsReview: number;
};

export function summarizeReviewDecisions(
  rows: ComparisonRow[],
): ReviewDecisionSummary {
  const summary: ReviewDecisionSummary = {
    exactMatch: 0,
    equivalent: 0,
    unique: 0,
    unreviewed: 0,
    needsReview: 0,
  };
  for (const row of rows) {
    if (row.reviewStatus === "exact-match") summary.exactMatch += 1;
    else if (row.reviewStatus === "equivalent") summary.equivalent += 1;
    else if (row.reviewStatus === "unique") summary.unique += 1;
    else if (row.peptideMetrics.sharedDetectedCount > 0) {
      if (row.reviewStatus === "needs-review") summary.needsReview += 1;
      else summary.unreviewed += 1;
    }
  }
  return summary;
}

function detectedPeptideSequences(proteins: ProteinGroup[]) {
  return new Set(
    proteins.flatMap((protein) =>
      protein.peptides.map((peptide) => peptide.sequence),
    ),
  );
}

export function summarizeDetectedPeptides(
  oldProteins: ProteinGroup[],
  newProteins: ProteinGroup[],
): PeptideDatabaseSummary {
  const oldSequences = detectedPeptideSequences(oldProteins);
  const newSequences = detectedPeptideSequences(newProteins);
  return {
    oldTotal: oldSequences.size,
    newTotal: newSequences.size,
    oldUnique: [...oldSequences].filter(
      (sequence) => !newSequences.has(sequence),
    ).length,
    newUnique: [...newSequences].filter(
      (sequence) => !oldSequences.has(sequence),
    ).length,
  };
}

export const assessmentOrder = [
  "exact",
  "likely-equivalent",
  "related",
  "sequence-related",
  "unique",
] as const;

export type Assessment = ComparisonRow["classification"];

export const assessmentLabels: Record<Assessment, string> = {
  exact: "Exact",
  "likely-equivalent": "Likely equivalent",
  related: "Related",
  "sequence-related": "Sequence-related only",
  unique: "Potentially unique",
};

const assessmentRanks = new Map<Assessment, number>(
  assessmentOrder.map((assessment, index) => [assessment, index]),
);

export type NormalizedComparisonSides = {
  oldProtein?: ProteinGroup;
  newProtein?: ProteinGroup;
  oldCoverage?: number;
  newCoverage?: number;
  evidenceBasis: "old" | "new";
};

export function normalizeComparisonSides(
  row: ComparisonRow,
): NormalizedComparisonSides {
  return {
    oldProtein: row.oldProtein,
    newProtein: row.newProtein,
    oldCoverage: row.metrics?.oldCoverage,
    newCoverage: row.metrics?.newCoverage,
    evidenceBasis:
      row.metrics?.metricDirection === "new-to-old" ? "new" : "old",
  };
}

export function getOldProteinGroupKey(row: ComparisonRow) {
  const { oldProtein } = normalizeComparisonSides(row);
  return oldProtein?.id ?? `missing-old:${row.id}`;
}

export function getNewProteinGroupKey(row: ComparisonRow) {
  const { newProtein } = normalizeComparisonSides(row);
  return newProtein?.id ?? `missing-new:${row.id}`;
}

export function compareAssessmentRank(left: Assessment, right: Assessment) {
  return (
    (assessmentRanks.get(left) ?? Number.MAX_SAFE_INTEGER) -
    (assessmentRanks.get(right) ?? Number.MAX_SAFE_INTEGER)
  );
}

export function compareBestCandidate(
  left: ComparisonRow,
  right: ComparisonRow,
) {
  const assessment = compareAssessmentRank(
    left.classification,
    right.classification,
  );
  if (assessment !== 0) return assessment;
  if (
    left.peptideMetrics.sharedContainmentPercent !==
    right.peptideMetrics.sharedContainmentPercent
  ) {
    return (
      right.peptideMetrics.sharedContainmentPercent -
      left.peptideMetrics.sharedContainmentPercent
    );
  }
  return left.id.localeCompare(right.id, undefined, { numeric: true });
}

export type PeptideCrosswalkRow = {
  id: string;
  sequence: string;
  oldEvidence: PeptideEvidence[];
  newEvidence: PeptideEvidence[];
};

function peptideEvidenceBySequence(protein?: ProteinGroup) {
  const evidence = new Map<string, PeptideEvidence[]>();
  for (const peptide of protein?.peptides ?? []) {
    const entries = evidence.get(peptide.sequence) ?? [];
    entries.push(peptide);
    evidence.set(peptide.sequence, entries);
  }
  for (const entries of evidence.values()) {
    entries.sort((left, right) => left.start - right.start);
  }
  return evidence;
}

export function buildPeptideCrosswalk(
  oldProtein?: ProteinGroup,
  newProtein?: ProteinGroup,
): PeptideCrosswalkRow[] {
  const oldBySequence = peptideEvidenceBySequence(oldProtein);
  const newBySequence = peptideEvidenceBySequence(newProtein);
  const sequences = new Set([...oldBySequence.keys(), ...newBySequence.keys()]);

  return [...sequences]
    .sort((left, right) => left.localeCompare(right))
    .map((sequence) => ({
      id: sequence,
      sequence,
      oldEvidence: oldBySequence.get(sequence) ?? [],
      newEvidence: newBySequence.get(sequence) ?? [],
    }));
}

export function countSharedDetectedPeptides(
  oldProtein?: ProteinGroup,
  newProtein?: ProteinGroup,
) {
  return buildPeptideCrosswalk(oldProtein, newProtein).filter(
    (peptide) =>
      peptide.oldEvidence.length > 0 && peptide.newEvidence.length > 0,
  ).length;
}

export type AlignmentChangeType =
  "match" | "substitution" | "only-old" | "only-new";

export type NormalizedAlignmentColumn = {
  oldResidue: string;
  newResidue: string;
  type: AlignmentChangeType;
  oldPosition?: number;
  newPosition?: number;
  oldPeptide: boolean;
  newPeptide: boolean;
};

export type NormalizedAlignmentRun = {
  type: AlignmentChangeType;
  start: number;
  end: number;
  columns: NormalizedAlignmentColumn[];
};

export type NormalizedAlignment = {
  columns: NormalizedAlignmentColumn[];
  runs: NormalizedAlignmentRun[];
  counts: Record<AlignmentChangeType, number>;
};

function createPeptidePositionSet(protein?: ProteinGroup) {
  const positions = new Set<number>();
  for (const peptide of protein?.peptides ?? []) {
    for (let position = peptide.start; position <= peptide.end; position += 1) {
      positions.add(position);
    }
  }
  return positions;
}

export function buildNormalizedAlignment(
  row: ComparisonRow,
): NormalizedAlignment {
  const { oldProtein, newProtein } = normalizeComparisonSides(row);
  const refined = buildRefinedAlignment(row);
  return buildAlignmentFromStrings(
    refined.oldAligned,
    refined.newAligned,
    oldProtein,
    newProtein,
  );
}

function explicitlyUnaligned(oldSequence: string, newSequence: string) {
  return {
    oldAligned: oldSequence + "-".repeat(newSequence.length),
    newAligned: "-".repeat(oldSequence.length) + newSequence,
  };
}

export function buildBlastHspAlignment(
  row: ComparisonRow,
): NormalizedAlignment {
  const { oldProtein, newProtein } = normalizeComparisonSides(row);
  const oldSequence = oldProtein?.sequence ?? "";
  const newSequence = newProtein?.sequence ?? "";
  const selected = (row.metrics?.hsps ?? [])
    .filter((hsp) => hsp.selected)
    .sort(
      (left, right) =>
        left.oldStart - right.oldStart || left.newStart - right.newStart,
    );
  if (!selected.length) {
    const unaligned = explicitlyUnaligned(oldSequence, newSequence);
    return buildAlignmentFromStrings(
      unaligned.oldAligned,
      unaligned.newAligned,
      oldProtein,
      newProtein,
    );
  }
  const oldParts: string[] = [];
  const newParts: string[] = [];
  let oldCursor = 0;
  let newCursor = 0;
  for (const hsp of selected) {
    const unaligned = explicitlyUnaligned(
      oldSequence.slice(oldCursor, hsp.oldStart - 1),
      newSequence.slice(newCursor, hsp.newStart - 1),
    );
    oldParts.push(unaligned.oldAligned, hsp.oldAligned);
    newParts.push(unaligned.newAligned, hsp.newAligned);
    oldCursor = hsp.oldEnd;
    newCursor = hsp.newEnd;
  }
  const suffix = explicitlyUnaligned(
    oldSequence.slice(oldCursor),
    newSequence.slice(newCursor),
  );
  oldParts.push(suffix.oldAligned);
  newParts.push(suffix.newAligned);
  return buildAlignmentFromStrings(
    oldParts.join(""),
    newParts.join(""),
    oldProtein,
    newProtein,
  );
}

export function buildAlignmentFromStrings(
  oldAligned: string,
  newAligned: string,
  oldProtein?: ProteinGroup,
  newProtein?: ProteinGroup,
): NormalizedAlignment {
  const length = Math.max(oldAligned.length, newAligned.length);
  const oldPeptidePositions = createPeptidePositionSet(oldProtein);
  const newPeptidePositions = createPeptidePositionSet(newProtein);

  let oldPosition = 0;
  let newPosition = 0;
  const columns: NormalizedAlignmentColumn[] = [];
  for (let index = 0; index < length; index += 1) {
    const oldResidue = oldAligned[index] ?? "-";
    const newResidue = newAligned[index] ?? "-";
    if (oldResidue !== "-") oldPosition += 1;
    if (newResidue !== "-") newPosition += 1;

    const type: AlignmentChangeType =
      oldResidue === newResidue
        ? "match"
        : oldResidue === "-"
          ? "only-new"
          : newResidue === "-"
            ? "only-old"
            : "substitution";

    columns.push({
      oldResidue,
      newResidue,
      type,
      oldPosition: oldResidue === "-" ? undefined : oldPosition,
      newPosition: newResidue === "-" ? undefined : newPosition,
      oldPeptide: oldResidue !== "-" && oldPeptidePositions.has(oldPosition),
      newPeptide: newResidue !== "-" && newPeptidePositions.has(newPosition),
    });
  }

  const runs: NormalizedAlignmentRun[] = [];
  for (const [index, column] of columns.entries()) {
    const previous = runs.at(-1);
    if (previous?.type === column.type) {
      previous.end = index;
      previous.columns.push(column);
    } else {
      runs.push({
        type: column.type,
        start: index,
        end: index,
        columns: [column],
      });
    }
  }

  const counts: Record<AlignmentChangeType, number> = {
    match: 0,
    substitution: 0,
    "only-old": 0,
    "only-new": 0,
  };
  for (const column of columns) counts[column.type] += 1;

  return { columns, runs, counts };
}
