import type { LegacyComparisonProject } from "./domain-v1";

export type DatabaseSide = "old" | "new";

export type PeptideEvidence = {
  key: string;
  sequence: string;
  modifiedSequence: string;
  start: number;
  end: number;
  totalArea: number;
  proteotypic: boolean;
  intensityObservationCount?: number;
  minimumIntensity?: number;
  maximumIntensity?: number;
  occurrences?: Array<{
    start: number;
    end: number;
    previousAminoAcid?: string;
    nextAminoAcid?: string;
  }>;
};

export type InputSourceFormat = "skyline" | "skyline-csv" | "proteinpilot";

export type NumericThresholdOperator =
  "greater-than-or-equal" | "less-than-or-equal";

export type NormalizationSettings = {
  confidenceThreshold: number;
  minimumPeptideLength: number;
  confidenceInclusive: true;
  intensityAggregation: "mean" | "maximum";
  upstreamFiltered: boolean;
  upstreamFilteringNote: string;
  skylineLibraryProbabilityEnabled?: boolean;
  skylineLibraryProbabilityOperator?: NumericThresholdOperator;
  skylineLibraryProbabilityThreshold?: number;
  skylineLibraryScore1Enabled?: boolean;
  skylineLibraryScore1Operator?: NumericThresholdOperator;
  skylineLibraryScore1Threshold?: number;
};

export type NormalizationReviewCategory =
  | "reverse-decoy"
  | "other-decoy"
  | "common-contaminant"
  | "digestion-enzyme"
  | "product-related"
  | "quantitation-standard"
  | "accession-resolution"
  | "other-non-hcp"
  | "unknown";

export type NormalizationReviewDisposition =
  | "exclude-evidence"
  | "keep-cho-only"
  | "exclude-cho-proteins"
  | "retain-quantitation-standard";

export type NormalizationReviewItem = {
  id: string;
  side: DatabaseSide;
  kind: "reverse-decoy" | "non-fasta" | "mixed-assignment";
  accessionField: string;
  names: string;
  choAccessions: string[];
  externalAccessions: string[];
  rowCount: number;
  distinctPeptideCount: number;
  suggestedCategory: NormalizationReviewCategory;
  suggestedDisposition: NormalizationReviewDisposition;
};

export type NormalizationReviewDecision = {
  itemId: string;
  category: NormalizationReviewCategory;
  disposition: NormalizationReviewDisposition;
  note: string;
};

export type NormalizationSideSummary = {
  side: DatabaseSide;
  resultFileName: string;
  fastaFileName: string;
  rowsRead: number;
  confidenceAcceptedRows: number;
  identifiedAcceptedRows?: number;
  optionalScoreRejectedRows?: number;
  shortPeptideRows: number;
  acceptedChoRows: number;
  reverseDecoyRows: number;
  nonFastaRows: number;
  mixedAssignmentRows: number;
  fastaEntries: number;
  fastaChoEntries: number;
  sequenceMismatchRows: number;
  reviewItemCount: number;
};

export type NormalizationQuantitationStandardObservation = {
  side: DatabaseSide;
  reviewItemId: string;
  sourceRow: number;
  accessionField: string;
  names: string;
  peptideSequence: string;
  modifications: string;
  confidence?: number;
  identified?: boolean;
  libraryProbabilityScore?: number;
  libraryScore1?: number;
  intensity: number;
};

export type NormalizationPreview = {
  format: "proteinpilot" | "skyline-csv";
  settings: NormalizationSettings;
  old: NormalizationSideSummary;
  new: NormalizationSideSummary;
  reviewItems: NormalizationReviewItem[];
};

export type NormalizationProvenance = NormalizationPreview & {
  completedAt: string;
  decisions: NormalizationReviewDecision[];
  oldResultSha256: string;
  newResultSha256: string;
  oldFastaSha256: string;
  newFastaSha256: string;
  quantitationStandards: NormalizationQuantitationStandardObservation[];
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
  uniquePeptideCount?: number;
  top3Sum?: number;
  totalArea: number;
  sourceGrouping?: {
    origin: "search-engine";
    sourceFormat: InputSourceFormat;
    representativeAccession: string;
  };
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
  fileSha256?: string;
  sourceFormat?: InputSourceFormat;
  fastaFileName?: string;
  fastaSha256?: string;
  confidenceAcceptedRows?: number;
  shortPeptideRows?: number;
  reverseDecoyRows?: number;
  nonFastaRows?: number;
  mixedAssignmentRows?: number;
};

export type ParsedDatabase = {
  side: DatabaseSide;
  summary: ImportSummary;
  proteins: ProteinGroup[];
};

export type AnalysisSettings = {
  minimumPeptides: number;
  identityThreshold: number;
  oldCoverageThreshold: number;
  newCoverageThreshold: number;
  minimumSharedPeptides: number;
  minimumSharedPercent: number;
  minimumMappablePeptides: number;
  minimumMappablePercent: number;
  requireAllSequenceGates: boolean;
  requireAllMappableGates: boolean;
  proteotypicOnly: boolean;
};

export const balancedSettings: AnalysisSettings = {
  minimumPeptides: 3,
  identityThreshold: 50,
  oldCoverageThreshold: 50,
  newCoverageThreshold: 50,
  minimumSharedPeptides: 1,
  minimumSharedPercent: 50,
  minimumMappablePeptides: 3,
  minimumMappablePercent: 50,
  requireAllSequenceGates: true,
  requireAllMappableGates: true,
  proteotypicOnly: false,
};

export type BlastParameters = {
  task: "blastp";
  matrix: "BLOSUM62";
  wordSize: 3;
  gapOpen: 11;
  gapExtend: 1;
  seg: "yes";
  compositionBasedStatistics: 2;
  eValue: 10;
  maximumTargetSequences: 5;
};

export const blastParameters: BlastParameters = {
  task: "blastp",
  matrix: "BLOSUM62",
  wordSize: 3,
  gapOpen: 11,
  gapExtend: 1,
  seg: "yes",
  compositionBasedStatistics: 2,
  eValue: 10,
  maximumTargetSequences: 5,
};

export type BlastDirection = "old-to-new" | "new-to-old" | "pairwise";

export type BlastHsp = {
  id: string;
  direction: BlastDirection;
  oldStart: number;
  oldEnd: number;
  newStart: number;
  newEnd: number;
  oldAligned: string;
  newAligned: string;
  identity: number;
  positiveSimilarity: number;
  alignedLength: number;
  identicalResidues: number;
  positiveResidues: number;
  gaps: number;
  gapOpenings: number;
  eValue: number;
  bitScore: number;
  selected: boolean;
};

export type PairMetrics = {
  identity: number;
  positiveSimilarity: number;
  oldCoverage: number;
  newCoverage: number;
  alignedLength: number;
  bitScore: number;
  eValue: number;
  primaryHspId?: string;
  selectedHspIds: string[];
  hsps: BlastHsp[];
  metricDirection: BlastDirection;
};

export type AlignmentRescueMethod = "sensitive-blast" | "peptide-anchored";

export type AlignmentRescueStatistics = {
  identity: number;
  alignedResidues: number;
  exactResidues: number;
  gaps: number;
  oldCoverage: number;
  newCoverage: number;
  sharedPeptidesAligned: number;
};

export type AlignmentRescueResult = {
  id: string;
  method: AlignmentRescueMethod;
  generatedAt: string;
  algorithmVersion: "1.0";
  evidenceFingerprint: string;
  oldAligned: string;
  newAligned: string;
  statistics: AlignmentRescueStatistics;
  warnings: string[];
  engineVersion?: string;
  parameters: Record<string, string | number | boolean>;
  metrics?: PairMetrics;
};

export type AlignmentAuditEvent = {
  id: string;
  type: "rescue-run" | "preferred-alignment-changed";
  timestamp: string;
  resultIds: string[];
  previousPreferredId?: string;
  nextPreferredId?: string;
  note: string;
};

export type PairAlignmentRescue = {
  pairId: string;
  preferredResultId: "standard" | string;
  recommendedResultId?: string;
  results: AlignmentRescueResult[];
  history: AlignmentAuditEvent[];
};

export type AlignmentRescueState = {
  pairs: Record<string, PairAlignmentRescue>;
};

export type PeptidePairMetrics = {
  oldDetectedCount: number;
  newDetectedCount: number;
  sharedDetectedCount: number;
  sharedContainmentPercent: number;
  sharedSequences: string[];
  oldMappableCount: number;
  oldMappablePercent: number;
  newMappableCount: number;
  newMappablePercent: number;
  gateSharedCount: number;
  gateSharedPercent: number;
  gateOldMappableCount: number;
  gateOldMappablePercent: number;
  gateNewMappableCount: number;
  gateNewMappablePercent: number;
};

export type ReviewStatus =
  "unreviewed" | "exact-match" | "equivalent" | "unique" | "needs-review";

export const reviewStatusLabels: Record<ReviewStatus, string> = {
  unreviewed: "Unreviewed",
  "exact-match": "Exact Match",
  equivalent: "Equivalent",
  unique: "Unique",
  "needs-review": "Needs Review",
};

export function normalizeReviewStatus(
  status: ReviewStatus | "different",
): ReviewStatus {
  return status === "different" ? "unique" : status;
}

export type Assessment =
  "exact" | "likely-equivalent" | "related" | "sequence-related" | "unique";

export type CandidateBasis =
  "shared-peptide" | "blast-old-to-new" | "blast-new-to-old";

export type PairDisposition =
  | "accepted-equivalent"
  | "rejected-distinct"
  | "rejected-old-matched-elsewhere"
  | "rejected-new-matched-elsewhere"
  | "rejected-both-matched-elsewhere"
  | "needs-reconciliation";

export type DecisionOrigin =
  | "automatic-exact"
  | "automatic-zero-shared"
  | "automatic-one-shared"
  | "automatic-two-plus-shared"
  | "migrated-v2"
  | "analyst";

export type ReviewEvent = {
  id: string;
  timestamp: string;
  previous: PairDisposition;
  next: PairDisposition;
  origin: DecisionOrigin;
  note: string;
};

export type PairReconciliation = {
  initial: PairDisposition;
  current: PairDisposition;
  origin: DecisionOrigin;
  confirmed: boolean;
  note: string;
  history: ReviewEvent[];
  requiresReconfirmation?: boolean;
  supersededDisposition?: PairDisposition;
  evidenceChangedAt?: string;
  evidenceChangeExclusionId?: string;
};

export type ExclusionReason =
  | "incorrect-identification"
  | "below-confidence-threshold"
  | "incorrect-protein-assignment"
  | "reverse-decoy"
  | "common-contaminant"
  | "product-related-protein"
  | "digestion-enzyme"
  | "out-of-analysis-scope"
  | "other";

export type ExclusionTargetType = "peptide-evidence" | "protein-group";

export type ExclusionRecord = {
  id: string;
  targetType: ExclusionTargetType;
  side: DatabaseSide;
  proteinId: string;
  proteinAccessions: string[];
  peptideKey?: string;
  peptideSequence?: string;
  peptideModifiedSequence?: string;
  peptideStart?: number;
  peptideEnd?: number;
  peptideTotalArea?: number;
  reason: ExclusionReason;
  note: string;
  createdAt: string;
  active: boolean;
  restoredAt?: string;
  restorationNote?: string;
  affectedPairIds: string[];
  resultingPeptideCount?: number;
  proteinRemoved: boolean;
};

export type ExclusionRequest = {
  targetType: ExclusionTargetType;
  side: DatabaseSide;
  proteinId: string;
  peptideKey?: string;
  reason: ExclusionReason;
  note: string;
};

export type ExclusionState = {
  records: ExclusionRecord[];
  includedProteinIds: { old: string[]; new: string[] };
};

export type ProteinReconciliationOutcome =
  "equivalent" | "unique" | "needs-reconciliation";

export type ReconciledProtein = {
  proteinId: string;
  side: DatabaseSide;
  outcome: ProteinReconciliationOutcome;
  acceptedPairIds: string[];
  pendingPairIds: string[];
};

export type ReconciliationWarning = {
  id: string;
  code: "exact-low-shared-peptides" | "matched-elsewhere-without-accepted-pair";
  pairId: string;
  message: string;
};

export type WarningAcknowledgement = {
  id: string;
  warningId: string;
  pairId: string;
  code: ReconciliationWarning["code"];
  timestamp: string;
  note: string;
};

export type ReconciliationCounts = {
  old: Record<ProteinReconciliationOutcome, number>;
  new: Record<ProteinReconciliationOutcome, number>;
  acceptedPairs: number;
  equivalenceComponents: number;
  provisionalAcceptedPairs: number;
  analystConfirmedPairs: number;
};

export type EquivalenceComponent = {
  id: string;
  oldProteinIds: string[];
  newProteinIds: string[];
  pairIds: string[];
};

export type ReconciliationProjection = {
  proteins: ReconciledProtein[];
  components: EquivalenceComponent[];
  warnings: ReconciliationWarning[];
  acknowledgedWarnings: Array<
    ReconciliationWarning & { acknowledgement: WarningAcknowledgement }
  >;
  counts: ReconciliationCounts;
};

export type ComparisonRow = {
  id: string;
  oldProtein?: ProteinGroup;
  newProtein?: ProteinGroup;
  candidateBasis: CandidateBasis[];
  metrics?: PairMetrics;
  peptideMetrics: PeptidePairMetrics;
  exact: boolean;
  sequencePass: boolean;
  sharedPeptidePass: boolean;
  mappablePass: boolean;
  classification: Assessment;
  reviewStatus: ReviewStatus;
  reviewNote: string;
  reconciliation?: PairReconciliation;
  active?: boolean;
  inactiveReason?:
    | "protein-excluded"
    | "below-minimum-peptides"
    | "candidate-evidence-removed";
  generatedByExclusion?: boolean;
};

export type AssessmentCounts = {
  exact: number;
  likelyEquivalent: number;
  related: number;
  sequenceRelated: number;
  unique: number;
};

export type ComparisonCounts = {
  databasePartition: {
    both: number;
    oldOnly: number;
    newOnly: number;
  };
  bestOld: AssessmentCounts;
  pairs: AssessmentCounts;
};

export type ProteinGroupPartition = {
  old: { exactCounterpart: number; noExactCounterpart: number; total: number };
  new: { exactCounterpart: number; noExactCounterpart: number; total: number };
};

export type ComparisonProject = {
  version: 2;
  databaseLabels?: { old: string; new: string };
  createdAt: string;
  engine: {
    name: "NCBI BLAST+";
    version?: string;
    message: string;
    parameters: BlastParameters;
  };
  provenance: {
    algorithmVersion: "2.0" | "3.0";
    appVersion?: string;
    oldInputSha256?: string;
    newInputSha256?: string;
  };
  settings: AnalysisSettings;
  oldDatabase: ParsedDatabase;
  newDatabase: ParsedDatabase;
  counts: ComparisonCounts;
  rows: ComparisonRow[];
  reconciliation?: ReconciliationProjection;
  warningAcknowledgements?: WarningAcknowledgement[];
  exclusions?: ExclusionState;
  normalization?: NormalizationProvenance;
  alignmentRescue?: AlignmentRescueState;
};

export type AnyComparisonProject = ComparisonProject | LegacyComparisonProject;

export type StoredComparisonSummary = {
  id: string;
  createdAt: string;
  updatedAt: string;
  oldFileName: string;
  newFileName: string;
  databaseLabels?: { old: string; new: string };
  engineName: string;
  projectVersion: 1 | 2;
  legacy: boolean;
  counts: ComparisonCounts | LegacyComparisonProject["counts"];
};

const emptyAssessmentCounts = (): AssessmentCounts => ({
  exact: 0,
  likelyEquivalent: 0,
  related: 0,
  sequenceRelated: 0,
  unique: 0,
});

export function assessmentRank(assessment: Assessment): number {
  return {
    exact: 0,
    "likely-equivalent": 1,
    related: 2,
    "sequence-related": 3,
    unique: 4,
  }[assessment];
}

export function compareCandidateRows(
  left: ComparisonRow,
  right: ComparisonRow,
): number {
  const assessmentDifference =
    assessmentRank(left.classification) - assessmentRank(right.classification);
  if (assessmentDifference) return assessmentDifference;
  const sharedDifference =
    right.peptideMetrics.sharedDetectedCount -
    left.peptideMetrics.sharedDetectedCount;
  if (sharedDifference) return sharedDifference;
  const containmentDifference =
    right.peptideMetrics.sharedContainmentPercent -
    left.peptideMetrics.sharedContainmentPercent;
  if (containmentDifference) return containmentDifference;
  const mappableDifference =
    Math.max(
      right.peptideMetrics.oldMappablePercent,
      right.peptideMetrics.newMappablePercent,
    ) -
    Math.max(
      left.peptideMetrics.oldMappablePercent,
      left.peptideMetrics.newMappablePercent,
    );
  if (mappableDifference) return mappableDifference;
  const bitScoreDifference =
    (right.metrics?.bitScore ?? 0) - (left.metrics?.bitScore ?? 0);
  if (bitScoreDifference) return bitScoreDifference;
  const identityDifference =
    (right.metrics?.identity ?? 0) - (left.metrics?.identity ?? 0);
  return identityDifference || left.id.localeCompare(right.id);
}

function incrementAssessment(counts: AssessmentCounts, assessment: Assessment) {
  if (assessment === "likely-equivalent") counts.likelyEquivalent += 1;
  else if (assessment === "sequence-related") counts.sequenceRelated += 1;
  else counts[assessment] += 1;
}

export function deriveCounts(
  rows: ComparisonRow[],
  oldDatabase?: ParsedDatabase,
  newDatabase?: ParsedDatabase,
): ComparisonCounts {
  const pairs = emptyAssessmentCounts();
  for (const row of rows) incrementAssessment(pairs, row.classification);

  const byOld = new Map<string, ComparisonRow[]>();
  for (const row of rows) {
    if (!row.oldProtein) continue;
    const key = row.oldProtein.id;
    const entries = byOld.get(key);
    if (entries) entries.push(row);
    else byOld.set(key, [row]);
  }
  const bestOld = emptyAssessmentCounts();
  for (const entries of byOld.values()) {
    const best = [...entries].sort(compareCandidateRows)[0];
    if (best) incrementAssessment(bestOld, best.classification);
  }

  const exactRows = rows.filter((row) => row.exact);
  const exactSequences = new Set(
    exactRows.flatMap((row) =>
      row.oldProtein?.sequence ? [row.oldProtein.sequence] : [],
    ),
  );
  const exactOldGroups = new Set(
    exactRows.flatMap((row) => (row.oldProtein ? [row.oldProtein.id] : [])),
  );
  const exactNewGroups = new Set(
    exactRows.flatMap((row) => (row.newProtein ? [row.newProtein.id] : [])),
  );
  const both = exactSequences.size;
  return {
    databasePartition: {
      both,
      oldOnly: oldDatabase
        ? Math.max(0, oldDatabase.proteins.length - exactOldGroups.size)
        : 0,
      newOnly: newDatabase
        ? Math.max(0, newDatabase.proteins.length - exactNewGroups.size)
        : 0,
    },
    bestOld,
    pairs,
  };
}

export function deriveProteinGroupPartition(
  rows: ComparisonRow[],
  oldDatabase: ParsedDatabase,
  newDatabase: ParsedDatabase,
): ProteinGroupPartition {
  const oldIds = new Set(oldDatabase.proteins.map((protein) => protein.id));
  const newIds = new Set(newDatabase.proteins.map((protein) => protein.id));
  const exactOldIds = new Set<string>();
  const exactNewIds = new Set<string>();
  for (const row of rows) {
    if (
      row.active === false ||
      !row.exact ||
      !row.oldProtein ||
      !row.newProtein ||
      !oldIds.has(row.oldProtein.id) ||
      !newIds.has(row.newProtein.id)
    )
      continue;
    exactOldIds.add(row.oldProtein.id);
    exactNewIds.add(row.newProtein.id);
  }
  return {
    old: {
      exactCounterpart: exactOldIds.size,
      noExactCounterpart: Math.max(0, oldIds.size - exactOldIds.size),
      total: oldIds.size,
    },
    new: {
      exactCounterpart: exactNewIds.size,
      noExactCounterpart: Math.max(0, newIds.size - exactNewIds.size),
      total: newIds.size,
    },
  };
}

function uniqueSequences(peptides: PeptideEvidence[]) {
  return new Set(peptides.map((peptide) => peptide.sequence));
}

export function hasExactMatchReviewEvidence(row: ComparisonRow) {
  return Boolean(
    row.exact &&
    row.oldProtein &&
    row.newProtein &&
    row.oldProtein.sequence === row.newProtein.sequence,
  );
}

export function hasEquivalentReviewEvidence(row: ComparisonRow) {
  return Boolean(
    row.oldProtein &&
    row.newProtein &&
    row.oldProtein.sequence !== row.newProtein.sequence &&
    row.peptideMetrics.sharedDetectedCount >= 2,
  );
}

export function applyAutomaticReviewStatus(row: ComparisonRow): ComparisonRow {
  const reviewStatus = normalizeReviewStatus(
    row.reviewStatus as ReviewStatus | "different",
  );
  const normalizedRow =
    reviewStatus === row.reviewStatus ? row : { ...row, reviewStatus };
  if (normalizedRow.reviewStatus !== "unreviewed") return normalizedRow;
  if (hasExactMatchReviewEvidence(normalizedRow)) {
    return { ...normalizedRow, reviewStatus: "exact-match" };
  }
  if (hasEquivalentReviewEvidence(normalizedRow)) {
    return { ...normalizedRow, reviewStatus: "equivalent" };
  }
  return normalizedRow;
}

function consideredSequences(protein: ProteinGroup, proteotypicOnly: boolean) {
  return uniqueSequences(
    proteotypicOnly
      ? protein.peptides.filter((peptide) => peptide.proteotypic)
      : protein.peptides,
  );
}

function percent(numerator: number, denominator: number) {
  return denominator ? (numerator / denominator) * 100 : 0;
}

export function buildPeptidePairMetrics(
  oldProtein: ProteinGroup | undefined,
  newProtein: ProteinGroup | undefined,
  proteotypicOnly = false,
): PeptidePairMetrics {
  const oldAll = oldProtein
    ? uniqueSequences(oldProtein.peptides)
    : new Set<string>();
  const newAll = newProtein
    ? uniqueSequences(newProtein.peptides)
    : new Set<string>();
  const sharedSequences = [...oldAll]
    .filter((sequence) => newAll.has(sequence))
    .sort();
  const oldGate = oldProtein
    ? consideredSequences(oldProtein, proteotypicOnly)
    : new Set<string>();
  const newGate = newProtein
    ? consideredSequences(newProtein, proteotypicOnly)
    : new Set<string>();
  const gateShared = [...oldGate].filter((sequence) => newGate.has(sequence));
  const oldMappable =
    oldProtein && newProtein
      ? [...oldAll].filter((sequence) => newProtein.sequence.includes(sequence))
      : [];
  const newMappable =
    oldProtein && newProtein
      ? [...newAll].filter((sequence) => oldProtein.sequence.includes(sequence))
      : [];
  const gateOldMappable = newProtein
    ? [...oldGate].filter((sequence) => newProtein.sequence.includes(sequence))
    : [];
  const gateNewMappable = oldProtein
    ? [...newGate].filter((sequence) => oldProtein.sequence.includes(sequence))
    : [];

  return {
    oldDetectedCount: oldAll.size,
    newDetectedCount: newAll.size,
    sharedDetectedCount: sharedSequences.length,
    sharedContainmentPercent: percent(
      sharedSequences.length,
      Math.min(oldAll.size, newAll.size),
    ),
    sharedSequences,
    oldMappableCount: oldMappable.length,
    oldMappablePercent: percent(oldMappable.length, oldAll.size),
    newMappableCount: newMappable.length,
    newMappablePercent: percent(newMappable.length, newAll.size),
    gateSharedCount: gateShared.length,
    gateSharedPercent: percent(
      gateShared.length,
      Math.min(oldGate.size, newGate.size),
    ),
    gateOldMappableCount: gateOldMappable.length,
    gateOldMappablePercent: percent(gateOldMappable.length, oldGate.size),
    gateNewMappableCount: gateNewMappable.length,
    gateNewMappablePercent: percent(gateNewMappable.length, newGate.size),
  };
}

export function applyThresholds(
  row: ComparisonRow,
  settings: AnalysisSettings,
): ComparisonRow {
  row = applyAutomaticReviewStatus(row);
  if (row.exact) {
    return {
      ...row,
      sequencePass: true,
      sharedPeptidePass: true,
      mappablePass: true,
      classification: "exact",
    };
  }

  const sequenceGates = row.metrics
    ? [
        row.metrics.identity >= settings.identityThreshold,
        row.metrics.oldCoverage >= settings.oldCoverageThreshold,
        row.metrics.newCoverage >= settings.newCoverageThreshold,
      ]
    : [false];
  const sequencePass = settings.requireAllSequenceGates
    ? sequenceGates.every(Boolean)
    : sequenceGates.some(Boolean);
  const sharedPeptidePass =
    row.peptideMetrics.gateSharedCount >= settings.minimumSharedPeptides &&
    row.peptideMetrics.gateSharedPercent >= settings.minimumSharedPercent;
  const oldMappableGates = [
    row.peptideMetrics.gateOldMappableCount >= settings.minimumMappablePeptides,
    row.peptideMetrics.gateOldMappablePercent >=
      settings.minimumMappablePercent,
  ];
  const newMappableGates = [
    row.peptideMetrics.gateNewMappableCount >= settings.minimumMappablePeptides,
    row.peptideMetrics.gateNewMappablePercent >=
      settings.minimumMappablePercent,
  ];
  const passesDirectionalMappable = (gates: boolean[]) =>
    settings.requireAllMappableGates
      ? gates.every(Boolean)
      : gates.some(Boolean);
  const mappablePass =
    passesDirectionalMappable(oldMappableGates) ||
    passesDirectionalMappable(newMappableGates);

  return {
    ...row,
    sequencePass,
    sharedPeptidePass,
    mappablePass,
    classification:
      sequencePass && sharedPeptidePass
        ? "likely-equivalent"
        : row.peptideMetrics.gateSharedCount >= 1
          ? "related"
          : sequencePass || mappablePass
            ? "sequence-related"
            : "unique",
  };
}

export function applyProjectSettings(
  project: ComparisonProject,
  settings: AnalysisSettings,
): ComparisonProject {
  const rows = project.rows.map((original) =>
    applyThresholds(
      {
        ...original,
        peptideMetrics: buildPeptidePairMetrics(
          original.oldProtein,
          original.newProtein,
          settings.proteotypicOnly,
        ),
      },
      settings,
    ),
  );
  return {
    ...project,
    settings,
    rows,
    counts: deriveCounts(rows, project.oldDatabase, project.newDatabase),
  };
}

export function isLegacyProject(
  project: AnyComparisonProject,
): project is LegacyComparisonProject {
  return project.version === 1;
}
