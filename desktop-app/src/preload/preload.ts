import { contextBridge, ipcRenderer } from "electron";

import type { DesktopApi } from "../shared/ipc";
import { ipcChannels } from "../shared/ipc";

const api: DesktopApi = {
  selectWorkbook: () => ipcRenderer.invoke(ipcChannels.selectWorkbook),
  analyze: (request) => ipcRenderer.invoke(ipcChannels.analyze, request),
  cancelAnalysis: () => ipcRenderer.invoke(ipcChannels.cancelAnalysis),
  onAnalysisProgress: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      progress: Parameters<typeof listener>[0],
    ) => listener(progress);
    ipcRenderer.on(ipcChannels.analysisProgress, handler);
    return () =>
      ipcRenderer.removeListener(ipcChannels.analysisProgress, handler);
  },
  listComparisons: () => ipcRenderer.invoke(ipcChannels.listComparisons),
  loadComparison: (comparisonId) =>
    ipcRenderer.invoke(ipcChannels.loadComparison, comparisonId),
  saveComparison: (comparisonId, project) =>
    ipcRenderer.invoke(ipcChannels.saveComparison, { comparisonId, project }),
  importProject: () => ipcRenderer.invoke(ipcChannels.importProject),
  exportProjectJson: (project) =>
    ipcRenderer.invoke(ipcChannels.exportProjectJson, project),
  exportProjectWorkbook: (project) =>
    ipcRenderer.invoke(ipcChannels.exportProjectWorkbook, project),
  diagnostics: () => ipcRenderer.invoke(ipcChannels.diagnostics),
  revealDataDirectory: () =>
    ipcRenderer.invoke(ipcChannels.revealDataDirectory),
  getUpdateState: () => ipcRenderer.invoke(ipcChannels.getUpdateState),
  checkForUpdates: () => ipcRenderer.invoke(ipcChannels.checkForUpdates),
  restartToUpdate: () => ipcRenderer.invoke(ipcChannels.restartToUpdate),
  onUpdateState: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      state: Parameters<typeof listener>[0],
    ) => listener(state);
    ipcRenderer.on(ipcChannels.updateState, handler);
    return () => ipcRenderer.removeListener(ipcChannels.updateState, handler);
  },
  onNewComparison: (listener) => {
    const handler = () => listener();
    ipcRenderer.on(ipcChannels.newComparison, handler);
    return () => ipcRenderer.removeListener(ipcChannels.newComparison, handler);
  },
};

contextBridge.exposeInMainWorld("hcpCrosswalk", api);
