import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";

import {
  app,
  autoUpdater,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
} from "electron";
import squirrelStartup from "electron-squirrel-startup";

import type {
  AnalysisSettings,
  AnyComparisonProject,
  ComparisonProject,
  PairDisposition,
} from "../shared/domain";
import { deriveCounts, normalizeReviewStatus } from "../shared/domain";
import type { LegacyComparisonProject } from "../shared/domain-v1";
import type {
  AnalysisProgress,
  AnalysisRequest,
  DesktopDiagnostics,
  InputFileKind,
  NormalizationPreviewRequest,
  PdfReportRequest,
  WorkerMessage,
} from "../shared/ipc";
import { ipcChannels } from "../shared/ipc";
import { registerBatch, cancelBatch } from "./batch-ipc";

import {
  configureComparisonStore,
  createStoredComparison,
  listStoredComparisons,
  loadStoredComparison,
  saveReconciliationDecision,
  runPairAlignmentRescue,
  savePreferredPairAlignment,
  saveExclusion,
  saveExclusionRestoration,
  saveWarningAcknowledgement,
  saveStoredComparison,
  storageDirectory,
} from "./comparison-store";
import {
  createDesktopUpdater,
  type DesktopUpdater,
  type DesktopUpdaterRuntime,
} from "./desktop-updater";
import { isTrustedRendererNavigation } from "./renderer-navigation";
import {
  writeComparisonCsv,
  writeComparisonTableWorkbook,
  writeComparisonWorkbook,
} from "./reports";
import { compareDatabases } from "../worker/analysis";
import { writePdfReport } from "./pdf-report";
import {
  alignFastaExplorer,
  closeFastaExplorerSession,
  createFastaExplorerSession,
  findFastaSimilar,
  getFastaExplorerDetails,
  searchFastaExplorer,
} from "./fasta-explorer";
import {
  alignUniqueProteinReference,
  alignUniqueProteinInvestigation,
  closeUniqueProteinInvestigation,
  runUniqueProteinInvestigation,
  searchUniqueProteinReference,
} from "./unique-protein-investigation";

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

const executeFile = promisify(execFile);
const updatePreviewEnabled =
  !app.isPackaged && process.env.HCP_CROSSWALK_UPDATE_PREVIEW === "1";
let mainWindow: BrowserWindow | undefined;
let activeAnalysis: { jobId: string; worker: Worker } | undefined;
let activeUniqueInvestigation: AbortController | undefined;
let desktopUpdater: DesktopUpdater | undefined;

if (squirrelStartup) app.quit();
app.setAppUserModelId("com.squirrel.HCPCrosswalk.HCPCrosswalk");

function validateProject(value: unknown): AnyComparisonProject {
  if (
    !value ||
    typeof value !== "object" ||
    ![1, 2].includes((value as AnyComparisonProject).version) ||
    !Array.isArray((value as AnyComparisonProject).rows) ||
    !(value as AnyComparisonProject).oldDatabase ||
    !(value as AnyComparisonProject).newDatabase
  ) {
    throw new Error("This file is not a valid HCP Crosswalk project.");
  }
  return value as AnyComparisonProject;
}

function filteredExportProject(
  project: AnyComparisonProject,
  comparisonIds: string[],
): ComparisonProject {
  if (project.version !== 2)
    throw new Error(
      "Table exports are available after reanalyzing this version-1 project.",
    );
  const allowed = new Set(comparisonIds);
  const rows = project.rows.filter((row) => allowed.has(row.id));
  return {
    ...project,
    rows,
    counts: deriveCounts(rows),
  };
}

function tableExportInput(value: unknown) {
  const envelope =
    value && typeof value === "object" && "project" in value
      ? (value as { project: unknown; comparisonIds?: unknown })
      : undefined;
  const project = validateProject(envelope?.project ?? value);
  const requestedIds = Array.isArray(envelope?.comparisonIds)
    ? envelope.comparisonIds.filter(
        (comparisonId): comparisonId is string =>
          typeof comparisonId === "string",
      )
    : project.rows.map((row) => row.id);
  return { project, comparisonIds: requestedIds };
}

function platformResourceKey() {
  return `${process.platform}-${process.arch}`;
}

function blastExecutableName(name: "blastp" | "makeblastdb") {
  return process.platform === "win32" ? `${name}.exe` : name;
}

function resolveBlastBinDirectory(): string | undefined {
  const configured = process.env.HCP_CROSSWALK_BLAST_BIN_DIR?.trim();
  const candidates = [
    configured,
    path.join(process.resourcesPath, "blast", platformResourceKey(), "bin"),
    path.join(
      app.getAppPath(),
      "resources",
      "blast",
      platformResourceKey(),
      "bin",
    ),
  ].filter((candidate): candidate is string => Boolean(candidate));
  return candidates.find(
    (candidate) =>
      existsSync(path.join(candidate, blastExecutableName("blastp"))) &&
      existsSync(path.join(candidate, blastExecutableName("makeblastdb"))),
  );
}

async function blastDiagnostics(): Promise<DesktopDiagnostics["blast"]> {
  const binaryDirectory = resolveBlastBinDirectory();
  try {
    const command = binaryDirectory
      ? path.join(binaryDirectory, blastExecutableName("blastp"))
      : blastExecutableName("blastp");
    const databaseCommand = binaryDirectory
      ? path.join(binaryDirectory, blastExecutableName("makeblastdb"))
      : blastExecutableName("makeblastdb");
    const { stdout } = await executeFile(command, ["-version"]);
    await executeFile(databaseCommand, ["-version"]);
    return {
      available: true,
      binaryDirectory,
      version: stdout
        .split("\n")[0]
        ?.replace(/^blastp:\s*/, "")
        .trim(),
      message: binaryDirectory
        ? "Bundled NCBI BLAST+ is ready."
        : "NCBI BLAST+ was found on PATH.",
    };
  } catch {
    return {
      available: false,
      binaryDirectory,
      message:
        "NCBI BLAST+ is not installed for this build. Install a complete desktop release or configure HCP_CROSSWALK_BLAST_BIN_DIR before running an analysis.",
    };
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1500,
    height: 980,
    minWidth: 1080,
    minHeight: 720,
    title: "HCP Crosswalk",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 16, y: 17 },
    backgroundColor: "#0f1115",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const currentUrl = mainWindow?.webContents.getURL();
    if (currentUrl && isTrustedRendererNavigation(currentUrl, url)) return;

    event.preventDefault();
    if (url.startsWith("https://")) void shell.openExternal(url);
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`),
    );
  }
}

function installMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
    {
      label: "File",
      submenu: [
        {
          label: "New Comparison",
          accelerator: "CommandOrControl+N",
          click: () => mainWindow?.webContents.send(ipcChannels.newComparison),
        },
        { type: "separator" },
        process.platform === "darwin" ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    { role: "viewMenu" },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        {
          label: "Check for Updates…",
          click: () => desktopUpdater?.check(true),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc() {
  registerBatch(
    () => path.join(storageDirectory(), "theoretical"),
    resolveBlastBinDirectory,
  );
  ipcMain.handle(ipcChannels.selectWorkbook, async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Choose a Skyline results workbook",
      properties: ["openFile"],
      filters: [{ name: "Excel workbooks", extensions: ["xlsx"] }],
    });
    const selectedPath = result.filePaths[0];
    if (result.canceled || !selectedPath) return undefined;
    const information = await stat(selectedPath);
    return {
      path: selectedPath,
      name: path.basename(selectedPath),
      size: information.size,
    };
  });

  ipcMain.handle(
    ipcChannels.selectInputFile,
    async (_event, kind: InputFileKind) => {
      const configuration = {
        "protein-list": {
          title: "Choose a protein list",
          filters: [{ name: "Protein list CSV", extensions: ["csv"] }],
        },
        skyline: {
          title: "Choose a Skyline results workbook",
          filters: [{ name: "Excel workbooks", extensions: ["xlsx"] }],
        },
        "skyline-csv": {
          title: "Choose a Skyline peptide results CSV",
          filters: [{ name: "Skyline CSV results", extensions: ["csv"] }],
        },
        proteinpilot: {
          title: "Choose a ProteinPilot Peptide Summary",
          filters: [
            { name: "ProteinPilot text results", extensions: ["txt", "tsv"] },
          ],
        },
        fasta: {
          title: "Choose a protein FASTA file",
          filters: [
            { name: "FASTA sequences", extensions: ["fasta", "fa", "faa"] },
          ],
        },
      }[kind];
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: configuration.title,
        properties: ["openFile"],
        filters: configuration.filters,
      });
      const selectedPath = result.filePaths[0];
      if (result.canceled || !selectedPath) return undefined;
      const information = await stat(selectedPath);
      return {
        path: selectedPath,
        name: path.basename(selectedPath),
        size: information.size,
      };
    },
  );

  ipcMain.handle(
    ipcChannels.previewNormalization,
    async (event, request: NormalizationPreviewRequest) => {
      if (activeAnalysis) throw new Error("A comparison is already running.");
      const jobId = crypto.randomUUID();
      const worker = new Worker(path.join(__dirname, "analysis-worker.js"));
      activeAnalysis = { jobId, worker };
      return new Promise<import("../shared/domain").NormalizationPreview>(
        (resolve, reject) => {
          let settled = false;
          const finish = (message: WorkerMessage) => {
            if (message.type === "progress") {
              event.sender.send(ipcChannels.analysisProgress, message.progress);
              return;
            }
            if (message.jobId !== jobId || settled) return;
            settled = true;
            if (message.type === "preview-complete") resolve(message.preview);
            else if (message.type === "error")
              reject(new Error(message.message));
            else
              reject(
                new Error(
                  "Normalization preview returned an unexpected result.",
                ),
              );
            activeAnalysis = undefined;
            void worker.terminate();
          };
          worker.on("message", finish);
          worker.once("error", (error) => {
            if (!settled) reject(error);
            activeAnalysis = undefined;
          });
          worker.once("exit", (code) => {
            if (!settled)
              reject(
                new Error(
                  code === 0
                    ? "Normalization worker exited before returning a result."
                    : `Normalization worker exited with code ${code}.`,
                ),
              );
            activeAnalysis = undefined;
          });
          worker.postMessage({ ...request, mode: "preview", jobId });
        },
      );
    },
  );

  ipcMain.handle(
    ipcChannels.analyze,
    async (event, request: AnalysisRequest) => {
      if (activeAnalysis) throw new Error("A comparison is already running.");
      if (!request.oldPath || !request.newPath)
        throw new Error(
          "Choose search-result files for both Database A and Database B.",
        );
      const jobId = crypto.randomUUID();
      const worker = new Worker(path.join(__dirname, "analysis-worker.js"));
      activeAnalysis = { jobId, worker };

      return new Promise<{ comparisonId: string }>((resolve, reject) => {
        let settled = false;
        const finish = async (message: WorkerMessage) => {
          if (message.type === "progress") {
            event.sender.send(ipcChannels.analysisProgress, message.progress);
            return;
          }
          if (message.jobId !== jobId || settled) return;
          settled = true;
          if (message.type === "error") {
            reject(new Error(message.message));
          } else if (message.type === "complete") {
            const progress: AnalysisProgress = {
              jobId,
              phase: "saving",
              percent: 94,
              message: "Saving the comparison to this Mac",
            };
            event.sender.send(ipcChannels.analysisProgress, progress);
            try {
              const comparisonId = await createStoredComparison(
                message.project,
              );
              resolve({ comparisonId });
            } catch (error) {
              reject(error);
            }
          } else
            reject(
              new Error("Analysis returned an unexpected preview result."),
            );
          activeAnalysis = undefined;
          void worker.terminate();
        };
        worker.on("message", (message: WorkerMessage) => void finish(message));
        worker.once("error", (error) => {
          if (!settled) reject(error);
          activeAnalysis = undefined;
        });
        worker.once("exit", (code) => {
          if (!settled)
            reject(
              new Error(
                code === 0
                  ? "Analysis worker exited before returning a result."
                  : `Analysis worker exited with code ${code}.`,
              ),
            );
          activeAnalysis = undefined;
        });
        worker.postMessage({
          ...request,
          jobId,
          blastBinDirectory: resolveBlastBinDirectory(),
          appVersion: app.getVersion(),
        });
      });
    },
  );

  ipcMain.handle(ipcChannels.cancelAnalysis, async () => {
    if (!activeAnalysis) return false;
    await activeAnalysis.worker.terminate();
    activeAnalysis = undefined;
    return true;
  });
  ipcMain.handle(
    ipcChannels.loadFastaExplorer,
    async (
      _event,
      input: {
        oldPath: string;
        newPath: string;
        comparisonId?: string;
        labels?: { old: string; new: string };
      },
    ) => {
      if (!input.oldPath || !input.newPath)
        throw new Error(
          "Choose FASTA files for both Database A and Database B.",
        );
      const loaded = input.comparisonId
        ? await loadStoredComparison(input.comparisonId)
        : undefined;
      const project = loaded?.version === 2 ? loaded : undefined;
      return createFastaExplorerSession({
        oldPath: input.oldPath,
        newPath: input.newPath,
        project,
        labels: input.labels,
      });
    },
  );
  ipcMain.handle(ipcChannels.searchFastaExplorer, (_event, input) =>
    searchFastaExplorer(input),
  );
  ipcMain.handle(ipcChannels.getFastaExplorerDetails, (_event, input) =>
    getFastaExplorerDetails(input),
  );
  ipcMain.handle(ipcChannels.alignFastaExplorer, (_event, input) =>
    alignFastaExplorer({
      ...input,
      blastBinDirectory: resolveBlastBinDirectory(),
    }),
  );
  ipcMain.handle(ipcChannels.findFastaSimilar, (_event, input) =>
    findFastaSimilar({
      ...input,
      blastBinDirectory: resolveBlastBinDirectory(),
    }),
  );
  ipcMain.handle(ipcChannels.closeFastaExplorer, (_event, sessionId: string) =>
    closeFastaExplorerSession(sessionId),
  );
  ipcMain.handle(
    ipcChannels.runUniqueProteinInvestigation,
    async (
      event,
      input: {
        comparisonId: string;
        sourceSide: "old" | "new";
        sourceFastaPath: string;
        targetFastaPath: string;
      },
    ) => {
      if (activeUniqueInvestigation)
        throw new Error("A unique-protein investigation is already running.");
      const loaded = await loadStoredComparison(input.comparisonId);
      if (loaded.version !== 2)
        throw new Error(
          "Unique-protein investigation requires a current version-2 project.",
        );
      const controller = new AbortController();
      activeUniqueInvestigation = controller;
      try {
        return await runUniqueProteinInvestigation({
          project: loaded,
          sourceSide: input.sourceSide,
          sourceFastaPath: input.sourceFastaPath,
          targetFastaPath: input.targetFastaPath,
          blastBinDirectory: resolveBlastBinDirectory(),
          signal: controller.signal,
          onProgress: (progress) =>
            event.sender.send(
              ipcChannels.uniqueProteinInvestigationProgress,
              progress,
            ),
        });
      } finally {
        if (activeUniqueInvestigation === controller)
          activeUniqueInvestigation = undefined;
      }
    },
  );
  ipcMain.handle(ipcChannels.alignUniqueProteinInvestigation, (_event, input) =>
    alignUniqueProteinInvestigation({
      ...input,
      blastBinDirectory: resolveBlastBinDirectory(),
    }),
  );
  ipcMain.handle(
    ipcChannels.searchUniqueProteinReference,
    async (_event, input) => {
      if (activeUniqueInvestigation)
        throw new Error("A protein investigation is already running.");
      const controller = new AbortController();
      activeUniqueInvestigation = controller;
      try {
        return await searchUniqueProteinReference({
          ...input,
          blastBinDirectory: resolveBlastBinDirectory(),
          signal: controller.signal,
        });
      } finally {
        if (activeUniqueInvestigation === controller)
          activeUniqueInvestigation = undefined;
      }
    },
  );
  ipcMain.handle(ipcChannels.alignUniqueProteinReference, (_event, input) =>
    alignUniqueProteinReference({
      ...input,
      blastBinDirectory: resolveBlastBinDirectory(),
    }),
  );
  ipcMain.handle(
    ipcChannels.closeUniqueProteinInvestigation,
    (_event, investigationId: string) =>
      closeUniqueProteinInvestigation(investigationId),
  );
  ipcMain.handle(ipcChannels.cancelUniqueProteinInvestigation, () => {
    if (!activeUniqueInvestigation) return false;
    activeUniqueInvestigation.abort();
    activeUniqueInvestigation = undefined;
    return true;
  });
  ipcMain.handle(ipcChannels.listComparisons, () => listStoredComparisons());
  ipcMain.handle(ipcChannels.loadComparison, (_event, comparisonId: string) =>
    loadStoredComparison(comparisonId),
  );
  ipcMain.handle(
    ipcChannels.saveComparison,
    async (
      _event,
      input: { comparisonId: string; project: AnyComparisonProject },
    ) => {
      const project = validateProject(input.project);
      if (project.version !== 2)
        throw new Error(
          "Version-1 projects are read-only. Reanalyze to create a version-2 comparison.",
        );
      await saveStoredComparison(input.comparisonId, project);
      return { savedAt: new Date().toISOString() };
    },
  );
  ipcMain.handle(
    ipcChannels.saveReconciliationDecision,
    async (
      _event,
      input: {
        comparisonId: string;
        pairId: string;
        disposition: PairDisposition;
        note: string;
      },
    ) =>
      saveReconciliationDecision(
        input.comparisonId,
        input.pairId,
        input.disposition,
        input.note,
      ),
  );
  ipcMain.handle(
    ipcChannels.saveWarningAcknowledgement,
    async (
      _event,
      input: { comparisonId: string; warningId: string; note: string },
    ) =>
      saveWarningAcknowledgement(
        input.comparisonId,
        input.warningId,
        input.note,
      ),
  );
  ipcMain.handle(
    ipcChannels.saveExclusion,
    (
      _event,
      input: {
        comparisonId: string;
        request: import("../shared/domain").ExclusionRequest;
      },
    ) => saveExclusion(input.comparisonId, input.request),
  );
  ipcMain.handle(
    ipcChannels.restoreExclusion,
    (
      _event,
      input: { comparisonId: string; exclusionId: string; note: string },
    ) =>
      saveExclusionRestoration(
        input.comparisonId,
        input.exclusionId,
        input.note,
      ),
  );
  ipcMain.handle(
    ipcChannels.runAlignmentRescue,
    (_event, input: { comparisonId: string; pairId: string }) =>
      runPairAlignmentRescue(
        input.comparisonId,
        input.pairId,
        resolveBlastBinDirectory(),
      ),
  );
  ipcMain.handle(
    ipcChannels.savePreferredAlignment,
    (
      _event,
      input: { comparisonId: string; pairId: string; resultId: string },
    ) =>
      savePreferredPairAlignment(
        input.comparisonId,
        input.pairId,
        input.resultId,
      ),
  );
  ipcMain.handle(ipcChannels.importProject, async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: "Import an HCP Crosswalk project",
      properties: ["openFile"],
      filters: [{ name: "HCP Crosswalk project", extensions: ["json"] }],
    });
    const selectedPath = result.filePaths[0];
    if (result.canceled || !selectedPath) return undefined;
    const project = validateProject(
      JSON.parse(await readFile(selectedPath, "utf8")),
    );
    return { comparisonId: await createStoredComparison(project) };
  });
  ipcMain.handle(
    ipcChannels.reanalyzeLegacyProject,
    async (
      _event,
      input: {
        project: AnyComparisonProject;
        settings: AnalysisSettings;
      },
    ) => {
      const validated = validateProject(input.project);
      if (validated.version !== 1)
        throw new Error("Only a version-1 project needs legacy reanalysis.");
      const legacy = validated as LegacyComparisonProject;
      const next = await compareDatabases(
        legacy.oldDatabase,
        legacy.newDatabase,
        input.settings,
        app.getVersion(),
      );
      const reviews = new Map<string, LegacyComparisonProject["rows"]>();
      for (const row of legacy.rows) {
        if (!row.target || row.reviewStatus === "unreviewed") continue;
        const old = row.sourceSide === "old" ? row.source : row.target;
        const newest = row.sourceSide === "new" ? row.source : row.target;
        const key = `${old.sequence}\u0000${newest.sequence}`;
        const entries = reviews.get(key);
        if (entries) entries.push(row);
        else reviews.set(key, [row]);
      }
      next.rows = next.rows.map((row) => {
        if (!row.oldProtein || !row.newProtein) return row;
        const entries = reviews.get(
          `${row.oldProtein.sequence}\u0000${row.newProtein.sequence}`,
        );
        if (!entries?.length) return row;
        if (entries.length === 1) {
          return {
            ...row,
            reviewStatus: normalizeReviewStatus(entries[0].reviewStatus),
            reviewNote: entries[0].reviewNote,
          };
        }
        return {
          ...row,
          reviewStatus: "needs-review",
          reviewNote:
            "Multiple directional version-1 reviews mapped to this canonical pair. Confirm the decision before relying on it.",
        };
      });
      return { comparisonId: await createStoredComparison(next) };
    },
  );
  ipcMain.handle(
    ipcChannels.exportProjectJson,
    async (_event, unvalidatedProject: AnyComparisonProject) => {
      const project = validateProject(unvalidatedProject);
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export HCP Crosswalk project",
        defaultPath: `hcp-crosswalk-${project.createdAt.slice(0, 10)}.json`,
        filters: [{ name: "JSON project", extensions: ["json"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeFile(result.filePath, JSON.stringify(project), "utf8");
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportProjectWorkbook,
    async (
      _event,
      input: {
        project: AnyComparisonProject;
        comparisonIds: string[];
      },
    ) => {
      const exportInput = tableExportInput(input);
      const project = filteredExportProject(
        exportInput.project,
        exportInput.comparisonIds,
      );
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export filtered comparison table",
        defaultPath: `hcp-crosswalk-${project.createdAt.slice(0, 10)}.xlsx`,
        filters: [{ name: "Excel workbook", extensions: ["xlsx"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeComparisonTableWorkbook(project, result.filePath);
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportProjectReport,
    async (_event, unvalidatedProject: AnyComparisonProject) => {
      const project = validateProject(unvalidatedProject);
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export complete HCP Crosswalk report",
        defaultPath: `hcp-crosswalk-report-${project.createdAt.slice(0, 10)}.xlsx`,
        filters: [{ name: "Excel workbook", extensions: ["xlsx"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeComparisonWorkbook(project, result.filePath);
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportProjectCsv,
    async (
      _event,
      input: {
        project: AnyComparisonProject;
        comparisonIds: string[];
      },
    ) => {
      const exportInput = tableExportInput(input);
      const project = filteredExportProject(
        exportInput.project,
        exportInput.comparisonIds,
      );
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export filtered comparison table",
        defaultPath: `hcp-crosswalk-${project.createdAt.slice(0, 10)}.csv`,
        filters: [{ name: "CSV table", extensions: ["csv"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeComparisonCsv(project, result.filePath);
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportProjectPdf,
    async (
      _event,
      input: {
        project: AnyComparisonProject;
        request: PdfReportRequest;
      },
    ) => {
      const project = validateProject(input.project);
      if (project.version !== 2)
        throw new Error(
          "PDF reporting is available after reanalyzing this version-1 project.",
        );
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export comparison PDF",
        defaultPath: `hcp-crosswalk-${input.request.mode}-${project.createdAt.slice(0, 10)}.pdf`,
        filters: [{ name: "PDF report", extensions: ["pdf"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writePdfReport(project, input.request, result.filePath);
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportPairFasta,
    async (
      _event,
      input: {
        project: AnyComparisonProject;
        comparisonId: string;
      },
    ) => {
      const project = validateProject(input.project);
      if (project.version !== 2)
        throw new Error("Pair FASTA export requires a version-2 project.");
      const row = project.rows.find(
        (candidate) => candidate.id === input.comparisonId,
      );
      if (!row?.oldProtein || !row.newProtein)
        throw new Error("This comparison does not contain a complete pair.");
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export Old/New pair FASTA",
        defaultPath: `hcp-crosswalk-${row.oldProtein.accessions[0] ?? "old"}-${row.newProtein.accessions[0] ?? "new"}.fasta`,
        filters: [{ name: "FASTA sequence", extensions: ["fasta", "fa"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      const safe = (value: string) => value.replace(/[\\r\\n>]/g, " ").trim();
      const contents = `>old|${safe(row.oldProtein.accessions.join("|"))} ${safe(row.oldProtein.descriptions[0] ?? "")}
${row.oldProtein.sequence}
>new|${safe(row.newProtein.accessions.join("|"))} ${safe(row.newProtein.descriptions[0] ?? "")}
${row.newProtein.sequence}
`;
      await writeFile(result.filePath, contents, "utf8");
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.exportAlignmentFigure,
    async (_event, input: { contents: string; suggestedFileName: string }) => {
      if (
        typeof input?.contents !== "string" ||
        !input.contents.startsWith("<?xml") ||
        !input.contents.includes("<svg") ||
        input.contents.length > 50_000_000
      ) {
        throw new Error("The alignment figure was not valid SVG output.");
      }
      const requestedName = path.basename(
        typeof input.suggestedFileName === "string"
          ? input.suggestedFileName
          : "HCP-Crosswalk-alignment.svg",
      );
      const defaultPath = requestedName.toLowerCase().endsWith(".svg")
        ? requestedName
        : `${requestedName}.svg`;
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export publication-quality sequence alignment",
        defaultPath,
        filters: [{ name: "Scalable vector graphic", extensions: ["svg"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeFile(result.filePath, input.contents, "utf8");
      return { canceled: false, path: result.filePath };
    },
  );
  ipcMain.handle(
    ipcChannels.diagnostics,
    async (): Promise<DesktopDiagnostics> => ({
      appVersion: app.getVersion(),
      platform: process.platform,
      architecture: process.arch,
      dataDirectory: storageDirectory(),
      blast: await blastDiagnostics(),
    }),
  );
  ipcMain.handle(ipcChannels.revealDataDirectory, async () => {
    await shell.openPath(storageDirectory());
  });
  ipcMain.handle(ipcChannels.getUpdateState, () => desktopUpdater?.getState());
  ipcMain.handle(ipcChannels.checkForUpdates, () =>
    desktopUpdater?.check(true),
  );
  ipcMain.handle(ipcChannels.restartToUpdate, () => desktopUpdater?.restart());
}

app.whenReady().then(() => {
  configureComparisonStore(path.join(app.getPath("userData"), "comparisons"));
  desktopUpdater = createDesktopUpdater({
    currentVersion: app.getVersion(),
    platform: process.platform,
    architecture: process.arch,
    isPackaged: app.isPackaged,
    isSquirrelFirstRun: process.argv.includes("--squirrel-firstrun"),
    previewUpdate: updatePreviewEnabled,
    setFeedUrl: (url) => {
      autoUpdater.setFeedURL({
        url,
        headers: {
          "User-Agent": `HCP-Crosswalk/${app.getVersion()} (${process.platform}; ${process.arch})`,
        },
      });
    },
    checkForUpdates: () => autoUpdater.checkForUpdates(),
    quitAndInstall: () => {
      if (updatePreviewEnabled) {
        void dialog.showMessageBox(mainWindow!, {
          type: "info",
          title: "Update preview",
          message:
            "This is a development-only preview. No update was installed and HCP Crosswalk will remain open.",
          buttons: ["OK"],
        });
        return;
      }
      autoUpdater.quitAndInstall();
    },
    on: (event, listener) => {
      const updaterEvents = autoUpdater as unknown as {
        on: (
          eventName: string,
          eventListener: (...args: unknown[]) => void,
        ) => void;
        removeListener: (
          eventName: string,
          eventListener: (...args: unknown[]) => void,
        ) => void;
      };
      updaterEvents.on(event, listener);
      return () => updaterEvents.removeListener(event, listener);
    },
    broadcast: (state) => {
      BrowserWindow.getAllWindows().forEach((window) =>
        window.webContents.send(ipcChannels.updateState, state),
      );
    },
    showUpToDate: (version) => {
      void dialog.showMessageBox(mainWindow!, {
        type: "info",
        title: "HCP Crosswalk is up to date",
        message: `Version ${version} is the newest available release.`,
        buttons: ["OK"],
      });
    },
    showUnavailable: (reason) => {
      void dialog.showMessageBox(mainWindow!, {
        type: "info",
        title: "Automatic updates unavailable",
        message: reason,
        buttons: ["OK"],
      });
    },
    scheduleTimeout: (callback, delay) => {
      const timer = setTimeout(callback, delay);
      timer.unref();
      return () => clearTimeout(timer);
    },
    scheduleInterval: (callback, delay) => {
      const timer = setInterval(callback, delay);
      timer.unref();
      return () => clearInterval(timer);
    },
  } satisfies DesktopUpdaterRuntime);
  registerIpc();
  installMenu();
  createWindow();
  desktopUpdater.configure();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  cancelBatch();
  if (activeAnalysis) void activeAnalysis.worker.terminate();
  desktopUpdater?.dispose();
});
