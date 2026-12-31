import type {
  AnalysisSettings,
  AnyComparisonProject,
  ComparisonProject,
  DatabaseSide,
  ExclusionRequest,
  InputSourceFormat,
  NormalizationPreview,
  NormalizationReviewDecision,
  NormalizationSettings,
  PairDisposition,
  StoredComparisonSummary,
} from "./domain";
import type { AlignmentQualityWarning } from "./alignment-quality";
import type { ResultView } from "./fasta-results";

export type WorkbookSelection = {
  path: string;
  name: string;
  size: number;
};

export type InputFileKind =
  "skyline" | "skyline-csv" | "proteinpilot" | "fasta" | "protein-list";

export type AnalysisRequest = {
  oldPath: string;
  newPath: string;
  settings: AnalysisSettings;
  inputFormat?: InputSourceFormat;
  oldFastaPath?: string;
  newFastaPath?: string;
  normalizationSettings?: NormalizationSettings;
  normalizationDecisions?: NormalizationReviewDecision[];
  databaseLabels?: DatabaseLabels;
};

export type DatabaseLabels = { old: string; new: string };

export type NormalizationPreviewRequest = {
  inputFormat?: "proteinpilot" | "skyline-csv";
  oldPath: string;
  newPath: string;
  oldFastaPath: string;
  newFastaPath: string;
  settings: NormalizationSettings;
  databaseLabels?: DatabaseLabels;
};

export type AnalysisProgress = {
  jobId: string;
  phase:
    | "reading"
    | "normalizing"
    | "parsing-old"
    | "parsing-new"
    | "aligning"
    | "saving";
  percent: number;
  message: string;
};

export type DesktopDiagnostics = {
  appVersion: string;
  platform: NodeJS.Platform;
  architecture: string;
  dataDirectory: string;
  blast: {
    available: boolean;
    version?: string;
    binaryDirectory?: string;
    message: string;
  };
};

export type DesktopUpdateStatus =
  "disabled" | "idle" | "checking" | "downloading" | "downloaded" | "error";

export type DesktopUpdateState = {
  status: DesktopUpdateStatus;
  currentVersion: string;
  releaseName?: string;
  releaseNotes?: string;
  lastCheckedAt?: string;
  error?: string;
  disabledReason?: string;
};

export type AnalysisResponse = { comparisonId: string };
export type SaveResponse = { savedAt: string };
export type ExportResponse = { canceled: boolean; path?: string };
export type UpdateActionResponse = {
  accepted: boolean;
  state: DesktopUpdateState;
};
export type PdfReportRequest = {
  mode: "filtered-summary" | "selected-details";
  comparisonIds: string[];
};
export type TableExportFormat = "xlsx" | "csv" | "pdf";

export type FastaExplorerSide = "old" | "new";

export type FastaExplorerEntry = {
  side: FastaExplorerSide;
  accession: string;
  identifier: string;
  name: string;
  description: string;
  organismId?: string;
  length: number;
  detected: boolean;
  detectedPeptides: string[];
  similarity?: {
    identity: number;
    queryCoverage: number;
    eValue: number;
    bitScore: number;
  };
};

export type FastaExplorerSession = {
  id: string;
  oldFileName: string;
  newFileName: string;
  oldEntries: number;
  newEntries: number;
  oldWarnings: string[];
  newWarnings: string[];
  projectConnected: boolean;
  labels: DatabaseLabels;
};

export type FastaExplorerSearchResponse = {
  total: number;
  offset: number;
  entries: FastaExplorerEntry[];
};

export type FastaExplorerSearchField =
  "all-text" | "accession" | "identifier" | "name" | "header" | "sequence";
export type FastaExplorerSearchRequest = {
  view?: ResultView;
  query: string;
  side: "old" | "new" | "both";
  field: FastaExplorerSearchField;
  offset?: number;
  limit?: number;
};

export type FastaExplorerDetail = FastaExplorerEntry & {
  header: string;
  sequence: string;
  fasta: string;
};

export type FastaExplorerAlignment = {
  left: FastaExplorerEntry;
  right: FastaExplorerEntry;
  identity: number;
  positiveSimilarity: number;
  leftCoverage: number;
  rightCoverage: number;
  eValue: number;
  bitScore: number;
  method: {
    name: "Sensitive pairwise BLAST" | "Database BLASTP";
    queryAccession: string;
    subjectAccession: string;
    parameters: Record<string, string | number | boolean>;
  };
  completeStatistics: {
    identity: number;
    leftCoverage: number;
    rightCoverage: number;
    alignedResidues: number;
    gaps: number;
  };
  qualityWarnings: AlignmentQualityWarning[];
  fullLength: {
    leftAligned: string;
    rightAligned: string;
    warnings: string[];
  };
  hsps: Array<{
    leftStart: number;
    leftEnd: number;
    rightStart: number;
    rightEnd: number;
    leftAligned: string;
    rightAligned: string;
  }>;
};

export type UniqueInvestigationTargetStatus =
  "included-detected" | "excluded-or-below-minimum" | "not-detected";

export type UniqueInvestigationHit = {
  queryAccession: string;
  targetAccession: string;
  targetIdentifier: string;
  targetName: string;
  targetDescription: string;
  targetLength: number;
  targetStatus: UniqueInvestigationTargetStatus;
  targetProteinGroupAccessions: string[];
  identity: number;
  queryCoverage: number;
  targetCoverage: number;
  eValue: number;
  bitScore: number;
  mappedDetectedPeptides: number;
  conservedDetectedPeptides: number;
  querySpecificDetectedPeptides: number;
  interpretation: string;
};

export type UniqueInvestigationMember = {
  accession: string;
  name: string;
  length: number;
  mappedDetectedPeptides: string[];
  hits: UniqueInvestigationHit[];
};

export type UniqueInvestigationGroup = {
  proteinId: string;
  representativeAccession: string;
  groupedAccessions: string[];
  proteinName: string;
  detectedPeptideCount: number;
  members: UniqueInvestigationMember[];
  missingSourceAccessions: string[];
  bestHit?: UniqueInvestigationHit;
};

export type UniqueProteinInvestigationResult = {
  id: string;
  sourceSide: DatabaseSide;
  targetKind: "project-old" | "project-new";
  sourceLabel: string;
  targetLabel: string;
  sourceFastaFileName: string;
  targetFastaFileName: string;
  sourceFastaSha256: string;
  targetFastaSha256: string;
  generatedAt: string;
  targetEntryCount: number;
  uniqueGroupCount: number;
  queriedMemberCount: number;
  parameters: Record<string, string | number | boolean>;
  groups: UniqueInvestigationGroup[];
};

export type UniqueReferenceQueryOrigin = "source" | "target";

export type UniqueReferenceHit = {
  queryOrigin: UniqueReferenceQueryOrigin;
  queryAccession: string;
  referenceAccession: string;
  referenceIdentifier: string;
  referenceName: string;
  referenceDescription: string;
  referenceLength: number;
  identity: number;
  queryCoverage: number;
  referenceCoverage: number;
  eValue: number;
  bitScore: number;
};

export type UniqueReferenceQueryResult = {
  origin: UniqueReferenceQueryOrigin;
  side: DatabaseSide;
  accession: string;
  name: string;
  detectedPeptideCount: number;
  hits: UniqueReferenceHit[];
};

export type UniqueReferenceSearchResult = {
  id: string;
  investigationId: string;
  referenceFileName: string;
  referenceSha256: string;
  referenceEntryCount: number;
  generatedAt: string;
  parameters: Record<string, string | number | boolean>;
  queries: UniqueReferenceQueryResult[];
};

export type UniqueProteinInvestigationProgress = {
  stage: "validating" | "database" | "searching" | "summarizing";
  message: string;
};

export type DesktopApi = {
  exportBatchReport: (
    id: string,
    title: string,
    revision: number,
  ) => Promise<ExportResponse>;
  listBatches: () => Promise<import("./batch").BatchSummary[]>;
  saveBatchReview: (
    request: import("./batch-review").ReviewRequest,
  ) => Promise<import("./batch-review").ReviewEvent>;
  batch: (
    request: Exclude<import("./batch").BatchRequest, { action: "review" }>,
  ) => Promise<import("./batch").BatchResult>;
  cancelBatch: () => Promise<void>;
  onBatchProgress: (listener: (text: string) => void) => () => void;
  selectWorkbook: () => Promise<WorkbookSelection | undefined>;
  selectInputFile: (
    kind: InputFileKind,
  ) => Promise<WorkbookSelection | undefined>;
  previewNormalization: (
    request: NormalizationPreviewRequest,
  ) => Promise<NormalizationPreview>;
  analyze: (request: AnalysisRequest) => Promise<AnalysisResponse>;
  cancelAnalysis: () => Promise<boolean>;
  onAnalysisProgress: (
    listener: (progress: AnalysisProgress) => void,
  ) => () => void;
  listComparisons: () => Promise<StoredComparisonSummary[]>;
  loadComparison: (comparisonId: string) => Promise<AnyComparisonProject>;
  reanalyzeLegacyProject: (
    project: AnyComparisonProject,
    settings: AnalysisSettings,
  ) => Promise<AnalysisResponse>;
  saveComparison: (
    comparisonId: string,
    project: AnyComparisonProject,
  ) => Promise<SaveResponse>;
  saveReconciliationDecision: (
    comparisonId: string,
    pairId: string,
    disposition: PairDisposition,
    note: string,
  ) => Promise<ComparisonProject>;
  saveWarningAcknowledgement: (
    comparisonId: string,
    warningId: string,
    note: string,
  ) => Promise<ComparisonProject>;
  saveExclusion: (
    comparisonId: string,
    request: ExclusionRequest,
  ) => Promise<ComparisonProject>;
  restoreExclusion: (
    comparisonId: string,
    exclusionId: string,
    note: string,
  ) => Promise<ComparisonProject>;
  runAlignmentRescue: (
    comparisonId: string,
    pairId: string,
  ) => Promise<ComparisonProject>;
  savePreferredAlignment: (
    comparisonId: string,
    pairId: string,
    resultId: string,
  ) => Promise<ComparisonProject>;
  importProject: () => Promise<AnalysisResponse | undefined>;
  exportProjectJson: (project: AnyComparisonProject) => Promise<ExportResponse>;
  exportProjectReport: (
    project: AnyComparisonProject,
  ) => Promise<ExportResponse>;
  exportProjectWorkbook: (
    project: AnyComparisonProject,
    comparisonIds: string[],
  ) => Promise<ExportResponse>;
  exportProjectCsv: (
    project: AnyComparisonProject,
    comparisonIds: string[],
  ) => Promise<ExportResponse>;
  exportProjectPdf: (
    project: AnyComparisonProject,
    request: PdfReportRequest,
  ) => Promise<ExportResponse>;
  exportPairFasta: (
    project: AnyComparisonProject,
    comparisonId: string,
  ) => Promise<ExportResponse>;
  exportAlignmentFigure: (
    contents: string,
    suggestedFileName: string,
  ) => Promise<ExportResponse>;
  diagnostics: () => Promise<DesktopDiagnostics>;
  revealDataDirectory: () => Promise<void>;
  getUpdateState: () => Promise<DesktopUpdateState>;
  checkForUpdates: () => Promise<UpdateActionResponse>;
  restartToUpdate: () => Promise<UpdateActionResponse>;
  onUpdateState: (listener: (state: DesktopUpdateState) => void) => () => void;
  onNewComparison: (listener: () => void) => () => void;
  loadFastaExplorer: (
    oldPath: string,
    newPath: string,
    comparisonId?: string,
    labels?: DatabaseLabels,
  ) => Promise<FastaExplorerSession>;
  searchFastaExplorer: (
    sessionId: string,
    request: FastaExplorerSearchRequest,
  ) => Promise<FastaExplorerSearchResponse>;
  getFastaExplorerDetails: (
    sessionId: string,
    entries: Array<{ side: FastaExplorerSide; accession: string }>,
  ) => Promise<FastaExplorerDetail[]>;
  alignFastaExplorer: (
    sessionId: string,
    left: { side: FastaExplorerSide; accession: string },
    right: { side: FastaExplorerSide; accession: string },
  ) => Promise<FastaExplorerAlignment>;
  findFastaSimilar: (
    sessionId: string,
    query: { side: FastaExplorerSide; accession: string },
    targetSide: FastaExplorerSide,
    limit?: number,
  ) => Promise<FastaExplorerEntry[]>;
  closeFastaExplorer: (sessionId: string) => Promise<void>;
  runUniqueProteinInvestigation: (
    comparisonId: string,
    sourceSide: DatabaseSide,
    sourceFastaPath: string,
    targetFastaPath: string,
  ) => Promise<UniqueProteinInvestigationResult>;
  alignUniqueProteinInvestigation: (
    investigationId: string,
    queryAccession: string,
    targetAccession: string,
  ) => Promise<FastaExplorerAlignment>;
  searchUniqueProteinReference: (
    investigationId: string,
    referenceFastaPath: string,
    queries: Array<{
      origin: UniqueReferenceQueryOrigin;
      accession: string;
    }>,
  ) => Promise<UniqueReferenceSearchResult>;
  alignUniqueProteinReference: (
    investigationId: string,
    referenceSearchId: string,
    queryOrigin: UniqueReferenceQueryOrigin,
    queryAccession: string,
    referenceAccession: string,
  ) => Promise<FastaExplorerAlignment>;
  closeUniqueProteinInvestigation: (investigationId: string) => Promise<void>;
  cancelUniqueProteinInvestigation: () => Promise<boolean>;
  onUniqueProteinInvestigationProgress: (
    listener: (progress: UniqueProteinInvestigationProgress) => void,
  ) => () => void;
};

export const ipcChannels = {
  listBatches: "batch:list",
  exportBatchReport: "batch:export-report",
  batch: "batch:run",
  cancelBatch: "batch:cancel",
  batchProgress: "batch:progress",
  selectWorkbook: "files:select-workbook",
  selectInputFile: "files:select-input",
  previewNormalization: "normalization:preview",
  analyze: "analysis:start",
  cancelAnalysis: "analysis:cancel",
  analysisProgress: "analysis:progress",
  listComparisons: "comparisons:list",
  loadComparison: "comparisons:load",
  saveComparison: "comparisons:save",
  saveReconciliationDecision: "comparisons:save-reconciliation-decision",
  saveWarningAcknowledgement: "comparisons:save-warning-acknowledgement",
  saveExclusion: "comparisons:save-exclusion",
  restoreExclusion: "comparisons:restore-exclusion",
  runAlignmentRescue: "comparisons:run-alignment-rescue",
  savePreferredAlignment: "comparisons:save-preferred-alignment",
  importProject: "comparisons:import",
  exportProjectJson: "comparisons:export-json",
  exportProjectReport: "comparisons:export-report-xlsx",
  exportProjectWorkbook: "comparisons:export-xlsx",
  exportProjectCsv: "comparisons:export-csv",
  exportProjectPdf: "comparisons:export-pdf",
  exportPairFasta: "comparisons:export-pair-fasta",
  exportAlignmentFigure: "comparisons:export-alignment-svg",
  reanalyzeLegacyProject: "comparisons:reanalyze-legacy",
  diagnostics: "app:diagnostics",
  revealDataDirectory: "app:reveal-data-directory",
  updateState: "updates:state",
  getUpdateState: "updates:get-state",
  checkForUpdates: "updates:check",
  restartToUpdate: "updates:restart",
  newComparison: "app:new-comparison",
  loadFastaExplorer: "fasta-explorer:load",
  searchFastaExplorer: "fasta-explorer:search",
  getFastaExplorerDetails: "fasta-explorer:details",
  alignFastaExplorer: "fasta-explorer:align",
  findFastaSimilar: "fasta-explorer:similar",
  closeFastaExplorer: "fasta-explorer:close",
  runUniqueProteinInvestigation: "unique-investigation:run",
  alignUniqueProteinInvestigation: "unique-investigation:align",
  searchUniqueProteinReference: "unique-investigation:reference-search",
  alignUniqueProteinReference: "unique-investigation:reference-align",
  closeUniqueProteinInvestigation: "unique-investigation:close",
  cancelUniqueProteinInvestigation: "unique-investigation:cancel",
  uniqueProteinInvestigationProgress: "unique-investigation:progress",
} as const;

export type WorkerAnalysisRequest = AnalysisRequest & {
  mode?: "analyze";
  jobId: string;
  blastBinDirectory?: string;
  appVersion?: string;
};

export type WorkerNormalizationPreviewRequest = NormalizationPreviewRequest & {
  mode: "preview";
  jobId: string;
};

export type WorkerRequest =
  WorkerAnalysisRequest | WorkerNormalizationPreviewRequest;

export type WorkerMessage =
  | { type: "progress"; progress: AnalysisProgress }
  | {
      type: "preview-complete";
      jobId: string;
      preview: NormalizationPreview;
    }
  | { type: "complete"; jobId: string; project: ComparisonProject }
  | { type: "error"; jobId: string; message: string; stack?: string };
