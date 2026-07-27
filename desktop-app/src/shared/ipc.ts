import type {
  AnalysisSettings,
  ComparisonProject,
  StoredComparisonSummary,
} from "./domain";

export type WorkbookSelection = {
  path: string;
  name: string;
  size: number;
};

export type AnalysisRequest = {
  oldPath: string;
  newPath: string;
  settings: AnalysisSettings;
};

export type AnalysisProgress = {
  jobId: string;
  phase: "reading" | "parsing-old" | "parsing-new" | "aligning" | "saving";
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

export type DesktopApi = {
  selectWorkbook: () => Promise<WorkbookSelection | undefined>;
  analyze: (request: AnalysisRequest) => Promise<AnalysisResponse>;
  cancelAnalysis: () => Promise<boolean>;
  onAnalysisProgress: (
    listener: (progress: AnalysisProgress) => void,
  ) => () => void;
  listComparisons: () => Promise<StoredComparisonSummary[]>;
  loadComparison: (comparisonId: string) => Promise<ComparisonProject>;
  saveComparison: (
    comparisonId: string,
    project: ComparisonProject,
  ) => Promise<SaveResponse>;
  importProject: () => Promise<AnalysisResponse | undefined>;
  exportProjectJson: (project: ComparisonProject) => Promise<ExportResponse>;
  exportProjectWorkbook: (
    project: ComparisonProject,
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
  analyze: "analysis:start",
  cancelAnalysis: "analysis:cancel",
  analysisProgress: "analysis:progress",
  listComparisons: "comparisons:list",
  loadComparison: "comparisons:load",
  saveComparison: "comparisons:save",
  importProject: "comparisons:import",
  exportProjectJson: "comparisons:export-json",
  exportProjectWorkbook: "comparisons:export-xlsx",
  diagnostics: "app:diagnostics",
  revealDataDirectory: "app:reveal-data-directory",
  updateState: "updates:state",
  getUpdateState: "updates:get-state",
  checkForUpdates: "updates:check",
  restartToUpdate: "updates:restart",
  newComparison: "app:new-comparison",
} as const;

export type WorkerAnalysisRequest = AnalysisRequest & {
  jobId: string;
  blastBinDirectory?: string;
};

export type WorkerMessage =
  | { type: "progress"; progress: AnalysisProgress }
  | { type: "complete"; jobId: string; project: ComparisonProject }
  | { type: "error"; jobId: string; message: string; stack?: string };
