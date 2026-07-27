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

import type { ComparisonProject } from "../shared/domain";
import type {
  AnalysisProgress,
  AnalysisRequest,
  DesktopDiagnostics,
  WorkerMessage,
} from "../shared/ipc";
import { ipcChannels } from "../shared/ipc";

import {
  configureComparisonStore,
  createStoredComparison,
  listStoredComparisons,
  loadStoredComparison,
  saveStoredComparison,
  storageDirectory,
} from "./comparison-store";
import {
  createDesktopUpdater,
  type DesktopUpdater,
  type DesktopUpdaterRuntime,
} from "./desktop-updater";
import { isTrustedRendererNavigation } from "./renderer-navigation";
import { writeComparisonWorkbook } from "./reports";

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

const executeFile = promisify(execFile);
const updatePreviewEnabled =
  !app.isPackaged && process.env.HCP_CROSSWALK_UPDATE_PREVIEW === "1";
let mainWindow: BrowserWindow | undefined;
let activeAnalysis: { jobId: string; worker: Worker } | undefined;
let desktopUpdater: DesktopUpdater | undefined;

if (squirrelStartup) app.quit();
app.setAppUserModelId("com.squirrel.HCPCrosswalk.HCPCrosswalk");

function validateProject(value: unknown): ComparisonProject {
  if (
    !value ||
    typeof value !== "object" ||
    (value as ComparisonProject).version !== 1 ||
    !Array.isArray((value as ComparisonProject).rows) ||
    !(value as ComparisonProject).oldDatabase ||
    !(value as ComparisonProject).newDatabase
  ) {
    throw new Error("This file is not a valid HCP Crosswalk project.");
  }
  return value as ComparisonProject;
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
  return candidates.find((candidate) =>
    existsSync(path.join(candidate, blastExecutableName("blastp"))),
  );
}

async function blastDiagnostics(): Promise<DesktopDiagnostics["blast"]> {
  const binaryDirectory = resolveBlastBinDirectory();
  try {
    const command = binaryDirectory
      ? path.join(binaryDirectory, blastExecutableName("blastp"))
      : blastExecutableName("blastp");
    const { stdout } = await executeFile(command, ["-version"]);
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
        "NCBI BLAST+ is not installed for this build. Comparisons will use the exploratory local heuristic.",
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
    ipcChannels.analyze,
    async (event, request: AnalysisRequest) => {
      if (activeAnalysis) throw new Error("A comparison is already running.");
      if (!request.oldPath || !request.newPath)
        throw new Error("Choose both Old and New workbooks.");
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
          } else {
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
          }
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
  ipcMain.handle(ipcChannels.listComparisons, () => listStoredComparisons());
  ipcMain.handle(ipcChannels.loadComparison, (_event, comparisonId: string) =>
    loadStoredComparison(comparisonId),
  );
  ipcMain.handle(
    ipcChannels.saveComparison,
    async (
      _event,
      input: { comparisonId: string; project: ComparisonProject },
    ) => {
      await saveStoredComparison(
        input.comparisonId,
        validateProject(input.project),
      );
      return { savedAt: new Date().toISOString() };
    },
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
    ipcChannels.exportProjectJson,
    async (_event, unvalidatedProject: ComparisonProject) => {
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
    async (_event, unvalidatedProject: ComparisonProject) => {
      const project = validateProject(unvalidatedProject);
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Export comparison workbook",
        defaultPath: `hcp-crosswalk-${project.createdAt.slice(0, 10)}.xlsx`,
        filters: [{ name: "Excel workbook", extensions: ["xlsx"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      await writeComparisonWorkbook(project, result.filePath);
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
  if (activeAnalysis) void activeAnalysis.worker.terminate();
  desktopUpdater?.dispose();
});
