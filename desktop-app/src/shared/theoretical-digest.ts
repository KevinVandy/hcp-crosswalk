const WATER_MONOISOTOPIC_MASS = 18.010564684;

const RESIDUE_MONOISOTOPIC_MASS: Record<string, number> = {
  A: 71.037113805,
  R: 156.10111105,
  N: 114.04292747,
  D: 115.026943065,
  C: 103.009184505,
  E: 129.042593135,
  Q: 128.05857754,
  G: 57.021463735,
  H: 137.058911875,
  I: 113.084064015,
  L: 113.084064015,
  K: 128.09496305,
  M: 131.040484645,
  F: 147.068413945,
  P: 97.052763875,
  S: 87.032028435,
  T: 101.047678505,
  W: 186.07931298,
  Y: 163.063328575,
  V: 99.068413945,
  U: 150.953633405,
};

export type TrypticDigestSettings = {
  minimumLength: number;
  maximumLength: number;
  cleaveBeforeProline: boolean;
  maximumMissedCleavages?: number;
};

export type TrypticPeptideOccurrence = {
  sequence: string;
  start: number;
  end: number;
  length: number;
  monoisotopicMass?: number;
  unsupportedResidues: string[];
};

export type TheoreticalDigestStatus = "shared" | "left-only" | "right-only";

export type TheoreticalDigestRow = {
  sequence: string;
  length: number;
  monoisotopicMass?: number;
  unsupportedResidues: string[];
  status: TheoreticalDigestStatus;
  leftPositions: Array<{ start: number; end: number }>;
  rightPositions: Array<{ start: number; end: number }>;
};

export type TheoreticalDigestComparison = {
  rows: TheoreticalDigestRow[];
  counts: {
    leftDistinct: number;
    rightDistinct: number;
    sharedDistinct: number;
    leftOnlyDistinct: number;
    rightOnlyDistinct: number;
    leftOccurrences: number;
    rightOccurrences: number;
  };
};

export function monoisotopicNeutralMass(sequence: string) {
  const unsupportedResidues = [
    ...new Set(
      [...sequence].filter(
        (residue) => RESIDUE_MONOISOTOPIC_MASS[residue] == null,
      ),
    ),
  ].sort();
  if (unsupportedResidues.length)
    return { mass: undefined, unsupportedResidues };
  return {
    mass:
      WATER_MONOISOTOPIC_MASS +
      [...sequence].reduce(
        (sum, residue) => sum + RESIDUE_MONOISOTOPIC_MASS[residue]!,
        0,
      ),
    unsupportedResidues,
  };
}

export function theoreticalTrypsinDigest(
  rawSequence: string,
  settings: TrypticDigestSettings,
): TrypticPeptideOccurrence[] {
  const sequence = rawSequence.replace(/\s+/g, "").toUpperCase();
  if (!sequence) return [];
  const unfiltered: TrypticPeptideOccurrence[] = [];
  // Each retained start adds one possible span ending at the next cut.
  // With zero missed cleavages only the latest start is retained.
  const starts = [0];
  for (let index = 0; index < sequence.length; index += 1) {
    const residue = sequence[index]!;
    const nextResidue = sequence[index + 1];
    const cleaves =
      (residue === "K" || residue === "R") &&
      (settings.cleaveBeforeProline || nextResidue !== "P");
    if (!cleaves && index !== sequence.length - 1) continue;
    for (const startIndex of starts) {
      const peptideSequence = sequence.slice(startIndex, index + 1);
      const mass = monoisotopicNeutralMass(peptideSequence);
      unfiltered.push({
        sequence: peptideSequence,
        start: startIndex + 1,
        end: index + 1,
        length: peptideSequence.length,
        monoisotopicMass: mass.mass,
        unsupportedResidues: mass.unsupportedResidues,
      });
    }
    starts.push(index + 1);
    if (starts.length > 1 + (settings.maximumMissedCleavages ?? 0))
      starts.shift();
  }
  return unfiltered.filter(
    (peptide) =>
      peptide.length >= settings.minimumLength &&
      peptide.length <= settings.maximumLength,
  );
}

function bySequence(peptides: TrypticPeptideOccurrence[]) {
  const result = new Map<string, TrypticPeptideOccurrence[]>();
  for (const peptide of peptides) {
    const entries = result.get(peptide.sequence);
    if (entries) entries.push(peptide);
    else result.set(peptide.sequence, [peptide]);
  }
  return result;
}

export function compareTheoreticalTrypsinDigests(
  leftSequence: string,
  rightSequence: string,
  settings: TrypticDigestSettings,
): TheoreticalDigestComparison {
  const leftPeptides = theoreticalTrypsinDigest(leftSequence, settings);
  const rightPeptides = theoreticalTrypsinDigest(rightSequence, settings);
  const left = bySequence(leftPeptides);
  const right = bySequence(rightPeptides);
  const sequences = [...new Set([...left.keys(), ...right.keys()])].sort();
  const rows = sequences.map((sequence): TheoreticalDigestRow => {
    const leftOccurrences = left.get(sequence) ?? [];
    const rightOccurrences = right.get(sequence) ?? [];
    const representative = leftOccurrences[0] ?? rightOccurrences[0]!;
    return {
      sequence,
      length: representative.length,
      monoisotopicMass: representative.monoisotopicMass,
      unsupportedResidues: representative.unsupportedResidues,
      status:
        leftOccurrences.length && rightOccurrences.length
          ? "shared"
          : leftOccurrences.length
            ? "left-only"
            : "right-only",
      leftPositions: leftOccurrences.map(({ start, end }) => ({ start, end })),
      rightPositions: rightOccurrences.map(({ start, end }) => ({
        start,
        end,
      })),
    };
  });
  const sharedDistinct = rows.filter((row) => row.status === "shared").length;
  const leftOnlyDistinct = rows.filter(
    (row) => row.status === "left-only",
  ).length;
  const rightOnlyDistinct = rows.filter(
    (row) => row.status === "right-only",
  ).length;
  return {
    rows,
    counts: {
      leftDistinct: left.size,
      rightDistinct: right.size,
      sharedDistinct,
      leftOnlyDistinct,
      rightOnlyDistinct,
      leftOccurrences: leftPeptides.length,
      rightOccurrences: rightPeptides.length,
    },
  };
}

export function positionsText(
  positions: Array<{ start: number; end: number }>,
) {
  return positions.map(({ start, end }) => `${start}-${end}`).join("; ");
}

export function theoreticalDigestTsv(input: {
  rows: TheoreticalDigestRow[];
  leftAccession: string;
  rightAccession: string;
  leftLabel: string;
  rightLabel: string;
  settings: TrypticDigestSettings;
  leftDetectedPeptides?: string[];
  rightDetectedPeptides?: string[];
}) {
  const cleavageRule = input.settings.cleaveBeforeProline
    ? "After K/R, including before P"
    : "After K/R, except before P";
  const headings = [
    "Status",
    "Peptide Sequence",
    "Length",
    "Monoisotopic Neutral Mass (Da)",
    `${input.leftLabel} Accession`,
    `${input.leftLabel} Position(s)`,
    `${input.rightLabel} Accession`,
    `${input.rightLabel} Position(s)`,
    `Detected in ${input.leftLabel}`,
    `Detected in ${input.rightLabel}`,
    "Cleavage Rule",
    "Minimum Length",
    "Maximum Length",
  ];
  const statusLabel = (status: TheoreticalDigestStatus) =>
    status === "shared"
      ? "Shared"
      : status === "left-only"
        ? `${input.leftLabel} only`
        : `${input.rightLabel} only`;
  const leftDetected = new Set(input.leftDetectedPeptides ?? []);
  const rightDetected = new Set(input.rightDetectedPeptides ?? []);
  return [
    headings.join("\t"),
    ...input.rows.map((row) =>
      [
        statusLabel(row.status),
        row.sequence,
        row.length,
        row.monoisotopicMass?.toFixed(5) ??
          `Unavailable (${row.unsupportedResidues.join(", ")})`,
        row.leftPositions.length ? input.leftAccession : "",
        positionsText(row.leftPositions),
        row.rightPositions.length ? input.rightAccession : "",
        positionsText(row.rightPositions),
        leftDetected.has(row.sequence) ? "Yes" : "No",
        rightDetected.has(row.sequence) ? "Yes" : "No",
        cleavageRule,
        input.settings.minimumLength,
        input.settings.maximumLength,
      ].join("\t"),
    ),
  ].join("\n");
}
