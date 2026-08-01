export type LegacyDatabaseSide = "old" | "new";

export type LegacyAnalysisSettings = {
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

export type LegacyMatchMetrics = {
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

export type LegacyComparisonRow = {
  id: string;
  sourceSide: LegacyDatabaseSide;
  source: import("./domain").ProteinGroup;
  target?: import("./domain").ProteinGroup;
  metrics?: LegacyMatchMetrics;
  exact: boolean;
  sequencePass: boolean;
  mappablePeptideCount: number;
  mappablePeptidePercent: number;
  peptidePass: boolean;
  classification: "exact" | "likely-equivalent" | "related" | "unique";
  reviewStatus: import("./domain").ReviewStatus | "different";
  reviewNote: string;
};

export type LegacyComparisonCounts = {
  both: number;
  oldOnly: number;
  newOnly: number;
  likelyEquivalent: number;
  related: number;
  unique: number;
};

export type LegacyComparisonProject = {
  version: 1;
  createdAt: string;
  engine: {
    name: "NCBI BLAST+" | "Local heuristic";
    version?: string;
    message: string;
  };
  settings: LegacyAnalysisSettings;
  oldDatabase: import("./domain").ParsedDatabase;
  newDatabase: import("./domain").ParsedDatabase;
  counts: LegacyComparisonCounts;
  rows: LegacyComparisonRow[];
};
