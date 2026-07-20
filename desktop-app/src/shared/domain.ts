export type DatabaseSide = "old" | "new";

export type PeptideEvidence = {
  key: string;
  sequence: string;
  modifiedSequence: string;
  start: number;
  end: number;
  totalArea: number;
  proteotypic: boolean;
};

export type ProteinGroup = {
  id: string;
  side: DatabaseSide;
  sequence: string;
  length: number;
  accessions: string[];
  names: string[];
  descriptions: string[];
  preferredNames: string[];
  peptides: PeptideEvidence[];
  peptideCount: number;
  totalArea: number;
};

export type ImportSummary = {
  fileName: string;
  sheetName: string;
  rowsRead: number;
  identifiedRows: number;
  proteinsBeforeFilter: number;
  proteinsAfterFilter: number;
  sequenceGroups: number;
  warnings: string[];
};

export type ParsedDatabase = {
  side: DatabaseSide;
  summary: ImportSummary;
  proteins: ProteinGroup[];
};

export type AnalysisSettings = {
  minimumPeptides: number;
  identityThreshold: number;
  queryCoverageThreshold: number;
  targetCoverageThreshold: number;
  minimumMappablePeptides: number;
  minimumMappablePercent: number;
  requireAllSequenceGates: boolean;
  requireAllPeptideGates: boolean;
  proteotypicOnly: boolean;
};

export const balancedSettings: AnalysisSettings = {
  minimumPeptides: 3,
  identityThreshold: 90,
  queryCoverageThreshold: 80,
  targetCoverageThreshold: 80,
  minimumMappablePeptides: 3,
  minimumMappablePercent: 50,
  requireAllSequenceGates: true,
  requireAllPeptideGates: true,
  proteotypicOnly: false,
};

export type MatchMetrics = {
  identity: number;
  positiveSimilarity: number;
  queryCoverage: number;
  targetCoverage: number;
  alignedLength: number;
  queryStart?: number;
  queryEnd?: number;
  targetStart?: number;
  targetEnd?: number;
  bitScore?: number;
  eValue?: number;
  queryAligned?: string;
  targetAligned?: string;
};

export type ReviewStatus =
  "unreviewed" | "equivalent" | "different" | "needs-review";

export type ComparisonRow = {
  id: string;
  sourceSide: DatabaseSide;
  source: ProteinGroup;
  target?: ProteinGroup;
  metrics?: MatchMetrics;
  exact: boolean;
  sequencePass: boolean;
  mappablePeptideCount: number;
  mappablePeptidePercent: number;
  peptidePass: boolean;
  classification: "exact" | "likely-equivalent" | "related" | "unique";
  reviewStatus: ReviewStatus;
  reviewNote: string;
};

export type ComparisonCounts = {
  both: number;
  oldOnly: number;
  newOnly: number;
  likelyEquivalent: number;
  related: number;
  unique: number;
};

export type ComparisonProject = {
  version: 1;
  createdAt: string;
  engine: {
    name: "NCBI BLAST+" | "Local heuristic";
    version?: string;
    message: string;
  };
  settings: AnalysisSettings;
  oldDatabase: ParsedDatabase;
  newDatabase: ParsedDatabase;
  counts: ComparisonCounts;
  rows: ComparisonRow[];
};

export type StoredComparisonSummary = {
  id: string;
  createdAt: string;
  updatedAt: string;
  oldFileName: string;
  newFileName: string;
  engineName: ComparisonProject["engine"]["name"];
  counts: ComparisonCounts;
};

export function deriveCounts(rows: ComparisonRow[]): ComparisonCounts {
  const oldOnly = rows.filter(
    (row) => row.sourceSide === "old" && !row.exact,
  ).length;
  const newOnly = rows.filter(
    (row) => row.sourceSide === "new" && !row.exact,
  ).length;
  return {
    both: rows.filter((row) => row.exact).length,
    oldOnly,
    newOnly,
    likelyEquivalent: rows.filter(
      (row) => row.classification === "likely-equivalent",
    ).length,
    related: rows.filter((row) => row.classification === "related").length,
    unique: rows.filter((row) => row.classification === "unique").length,
  };
}

export function applyThresholds(
  row: ComparisonRow,
  settings: AnalysisSettings,
): ComparisonRow {
  if (row.exact) {
    return {
      ...row,
      sequencePass: true,
      peptidePass: true,
      classification: "exact",
    };
  }

  const metricGates = row.metrics
    ? [
        row.metrics.identity >= settings.identityThreshold,
        row.metrics.queryCoverage >= settings.queryCoverageThreshold,
        row.metrics.targetCoverage >= settings.targetCoverageThreshold,
      ]
    : [false];
  const peptideGates = [
    row.mappablePeptideCount >= settings.minimumMappablePeptides,
    row.mappablePeptidePercent >= settings.minimumMappablePercent,
  ];
  const sequencePass = settings.requireAllSequenceGates
    ? metricGates.every(Boolean)
    : metricGates.some(Boolean);
  const peptidePass = settings.requireAllPeptideGates
    ? peptideGates.every(Boolean)
    : peptideGates.some(Boolean);

  return {
    ...row,
    sequencePass,
    peptidePass,
    classification:
      sequencePass && peptidePass
        ? "likely-equivalent"
        : sequencePass || peptidePass
          ? "related"
          : "unique",
  };
}

export function applyProjectSettings(
  project: ComparisonProject,
  settings: AnalysisSettings,
): ComparisonProject {
  const rows = project.rows.map((original) => {
    const considered = settings.proteotypicOnly
      ? original.source.peptides.filter((peptide) => peptide.proteotypic)
      : original.source.peptides;
    const count = original.target
      ? considered.filter((peptide) =>
          original.target!.sequence.includes(peptide.sequence),
        ).length
      : 0;
    return applyThresholds(
      {
        ...original,
        mappablePeptideCount: count,
        mappablePeptidePercent: considered.length
          ? (count / considered.length) * 100
          : 0,
      },
      settings,
    );
  });
  return { ...project, settings, rows, counts: deriveCounts(rows) };
}
