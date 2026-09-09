import type {
  AnalysisSettings,
  AnyComparisonProject,
  ComparisonProject,
  ExclusionRequest,
  InputSourceFormat,
  NormalizationPreview,
  NormalizationReviewDecision,
  NormalizationSettings,
  PairDisposition,
  StoredComparisonSummary,
} from "./domain";

export type WorkbookSelection = {
  path: string;
  name: string;
  size: number;
};

export type InputFileKind =
  "skyline" | "skyline-csv" | "proteinpilot" | "fasta";

export type AnalysisRequest = {
  oldPath: string;
  newPath: string;
  settings: AnalysisSettings;
  inputFormat?: InputSourceFormat;
  oldFastaPath?: string;
  newFastaPath?: string;
  normalizationSettings?: NormalizationSettings;
  normalizationDecisions?: NormalizationReviewDecision[];
};

export type NormalizationPreviewRequest = {
  inputFormat?: "proteinpilot" | "skyline-csv";
  oldPath: string;
  newPath: string;
  oldFastaPath: string;
  newFastaPath: string;
  settings: NormalizationSettings;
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

export type DesktopApi = {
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
  diagnostics: () => Promise<DesktopDiagnostics>;
  revealDataDirectory: () => Promise<void>;
  getUpdateState: () => Promise<DesktopUpdateState>;
  checkForUpdates: () => Promise<UpdateActionResponse>;
  restartToUpdate: () => Promise<UpdateActionResponse>;
  onUpdateState: (listener: (state: DesktopUpdateState) => void) => () => void;
  onNewComparison: (listener: () => void) => () => void;
};

export const ipcChannels = {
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
  reanalyzeLegacyProject: "comparisons:reanalyze-legacy",
  diagnostics: "app:diagnostics",
  revealDataDirectory: "app:reveal-data-directory",
  updateState: "updates:state",
  getUpdateState: "updates:get-state",
  checkForUpdates: "updates:check",
  restartToUpdate: "updates:restart",
  newComparison: "app:new-comparison",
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
