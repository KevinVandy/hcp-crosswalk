import type { ComparisonRow, PeptideEvidence, ProteinGroup } from "./domain";

export const assessmentOrder = [
  "exact",
  "likely-equivalent",
  "related",
  "unique",
] as const;

export type Assessment = ComparisonRow["classification"];

export const assessmentLabels: Record<Assessment, string> = {
  exact: "Exact",
  "likely-equivalent": "Likely equivalent",
  related: "Related",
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
  if (row.sourceSide === "old") {
    return {
      oldProtein: row.source,
      newProtein: row.target,
      oldCoverage: row.metrics?.queryCoverage,
      newCoverage: row.metrics?.targetCoverage,
      evidenceBasis: "old",
    };
  }

  return {
    oldProtein: row.target,
    newProtein: row.source,
    oldCoverage: row.metrics?.targetCoverage,
    newCoverage: row.metrics?.queryCoverage,
    evidenceBasis: "new",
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
  if (left.mappablePeptidePercent !== right.mappablePeptidePercent) {
    return right.mappablePeptidePercent - left.mappablePeptidePercent;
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

function buildStoredAlignment(row: ComparisonRow) {
  if (!row.target) {
    return {
      sourceAligned: row.source.sequence,
      targetAligned: "",
    };
  }

  const queryAligned = row.metrics?.queryAligned;
  const targetAligned = row.metrics?.targetAligned;
  if (!queryAligned || !targetAligned) {
    return {
      sourceAligned: row.source.sequence,
      targetAligned: row.target.sequence,
    };
  }

  const sourcePrefix = row.source.sequence.slice(
    0,
    Math.max(0, (row.metrics?.queryStart ?? 1) - 1),
  );
  const targetPrefix = row.target.sequence.slice(
    0,
    Math.max(0, (row.metrics?.targetStart ?? 1) - 1),
  );
  const prefixLength = Math.max(sourcePrefix.length, targetPrefix.length);
  const sourceSuffix = row.source.sequence.slice(
    row.metrics?.queryEnd ?? row.source.length,
  );
  const targetSuffix = row.target.sequence.slice(
    row.metrics?.targetEnd ?? row.target.length,
  );
  const suffixLength = Math.max(sourceSuffix.length, targetSuffix.length);

  return {
    sourceAligned:
      sourcePrefix.padStart(prefixLength, "-") +
      queryAligned +
      sourceSuffix.padEnd(suffixLength, "-"),
    targetAligned:
      targetPrefix.padStart(prefixLength, "-") +
      targetAligned +
      targetSuffix.padEnd(suffixLength, "-"),
  };
}

export function buildNormalizedAlignment(
  row: ComparisonRow,
): NormalizedAlignment {
  const { oldProtein, newProtein } = normalizeComparisonSides(row);
  const { sourceAligned, targetAligned } = buildStoredAlignment(row);
  const oldAligned = row.sourceSide === "old" ? sourceAligned : targetAligned;
  const newAligned = row.sourceSide === "new" ? sourceAligned : targetAligned;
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
