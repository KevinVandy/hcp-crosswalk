import { contextBridge, ipcRenderer } from "electron";

import type { DesktopApi } from "../shared/ipc";
import { ipcChannels } from "../shared/ipc";

const api: DesktopApi = {
  listBatches: () => ipcRenderer.invoke(ipcChannels.listBatches),
  saveBatchReview: (request) => ipcRenderer.invoke(ipcChannels.batch, request),
  exportBatchReport: (id, title, revision) =>
    ipcRenderer.invoke(ipcChannels.exportBatchReport, id, title, revision),
  batch: (request) => ipcRenderer.invoke(ipcChannels.batch, request),
  cancelBatch: () => ipcRenderer.invoke(ipcChannels.cancelBatch),
  onBatchProgress: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, text: string) =>
      listener(text);
    ipcRenderer.on(ipcChannels.batchProgress, handler);
    return () => {
      ipcRenderer.removeListener(ipcChannels.batchProgress, handler);
    };
  },
  selectWorkbook: () => ipcRenderer.invoke(ipcChannels.selectWorkbook),
  selectInputFile: (kind) =>
    ipcRenderer.invoke(ipcChannels.selectInputFile, kind),
  previewNormalization: (request) =>
    ipcRenderer.invoke(ipcChannels.previewNormalization, request),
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
  saveReconciliationDecision: (comparisonId, pairId, disposition, note) =>
    ipcRenderer.invoke(ipcChannels.saveReconciliationDecision, {
      comparisonId,
      pairId,
      disposition,
      note,
    }),
  saveWarningAcknowledgement: (comparisonId, warningId, note) =>
    ipcRenderer.invoke(ipcChannels.saveWarningAcknowledgement, {
      comparisonId,
      warningId,
      note,
    }),
  saveExclusion: (comparisonId, request) =>
    ipcRenderer.invoke(ipcChannels.saveExclusion, { comparisonId, request }),
  restoreExclusion: (comparisonId, exclusionId, note) =>
    ipcRenderer.invoke(ipcChannels.restoreExclusion, {
      comparisonId,
      exclusionId,
      note,
    }),
  runAlignmentRescue: (comparisonId, pairId) =>
    ipcRenderer.invoke(ipcChannels.runAlignmentRescue, {
      comparisonId,
      pairId,
    }),
  savePreferredAlignment: (comparisonId, pairId, resultId) =>
    ipcRenderer.invoke(ipcChannels.savePreferredAlignment, {
      comparisonId,
      pairId,
      resultId,
    }),
  importProject: () => ipcRenderer.invoke(ipcChannels.importProject),
  reanalyzeLegacyProject: (project, settings) =>
    ipcRenderer.invoke(ipcChannels.reanalyzeLegacyProject, {
      project,
      settings,
    }),
  exportProjectJson: (project) =>
    ipcRenderer.invoke(ipcChannels.exportProjectJson, project),
  exportProjectReport: (project) =>
    ipcRenderer.invoke(ipcChannels.exportProjectReport, project),
  exportProjectWorkbook: (project, comparisonIds) =>
    ipcRenderer.invoke(ipcChannels.exportProjectWorkbook, {
      project,
      comparisonIds,
    }),
  exportProjectCsv: (project, comparisonIds) =>
    ipcRenderer.invoke(ipcChannels.exportProjectCsv, {
      project,
      comparisonIds,
    }),
  exportProjectPdf: (project, request) =>
    ipcRenderer.invoke(ipcChannels.exportProjectPdf, { project, request }),
  exportPairFasta: (project, comparisonId) =>
    ipcRenderer.invoke(ipcChannels.exportPairFasta, {
      project,
      comparisonId,
    }),
  exportAlignmentFigure: (contents, suggestedFileName) =>
    ipcRenderer.invoke(ipcChannels.exportAlignmentFigure, {
      contents,
      suggestedFileName,
    }),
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
  loadFastaExplorer: (oldPath, newPath, comparisonId, labels) =>
    ipcRenderer.invoke(ipcChannels.loadFastaExplorer, {
      oldPath,
      newPath,
      comparisonId,
      labels,
    }),
  searchFastaExplorer: (sessionId, request) =>
    ipcRenderer.invoke(ipcChannels.searchFastaExplorer, {
      sessionId,
      ...request,
    }),
  getFastaExplorerDetails: (sessionId, entries) =>
    ipcRenderer.invoke(ipcChannels.getFastaExplorerDetails, {
      sessionId,
      entries,
    }),
  alignFastaExplorer: (sessionId, left, right) =>
    ipcRenderer.invoke(ipcChannels.alignFastaExplorer, {
      sessionId,
      left,
      right,
    }),
  findFastaSimilar: (sessionId, query, targetSide, limit) =>
    ipcRenderer.invoke(ipcChannels.findFastaSimilar, {
      sessionId,
      query,
      targetSide,
      limit,
    }),
  closeFastaExplorer: (sessionId) =>
    ipcRenderer.invoke(ipcChannels.closeFastaExplorer, sessionId),
  runUniqueProteinInvestigation: (
    comparisonId,
    sourceSide,
    sourceFastaPath,
    targetFastaPath,
  ) =>
    ipcRenderer.invoke(ipcChannels.runUniqueProteinInvestigation, {
      comparisonId,
      sourceSide,
      sourceFastaPath,
      targetFastaPath,
    }),
  alignUniqueProteinInvestigation: (
    investigationId,
    queryAccession,
    targetAccession,
  ) =>
    ipcRenderer.invoke(ipcChannels.alignUniqueProteinInvestigation, {
      investigationId,
      queryAccession,
      targetAccession,
    }),
  searchUniqueProteinReference: (
    investigationId,
    referenceFastaPath,
    queries,
  ) =>
    ipcRenderer.invoke(ipcChannels.searchUniqueProteinReference, {
      investigationId,
      referenceFastaPath,
      queries,
    }),
  alignUniqueProteinReference: (
    investigationId,
    referenceSearchId,
    queryOrigin,
    queryAccession,
    referenceAccession,
  ) =>
    ipcRenderer.invoke(ipcChannels.alignUniqueProteinReference, {
      investigationId,
      referenceSearchId,
      queryOrigin,
      queryAccession,
      referenceAccession,
    }),
  closeUniqueProteinInvestigation: (investigationId) =>
    ipcRenderer.invoke(
      ipcChannels.closeUniqueProteinInvestigation,
      investigationId,
    ),
  cancelUniqueProteinInvestigation: () =>
    ipcRenderer.invoke(ipcChannels.cancelUniqueProteinInvestigation),
  onUniqueProteinInvestigationProgress: (listener) => {
    const handler = (
      _event: Electron.IpcRendererEvent,
      progress: Parameters<typeof listener>[0],
    ) => listener(progress);
    ipcRenderer.on(ipcChannels.uniqueProteinInvestigationProgress, handler);
    return () =>
      ipcRenderer.removeListener(
        ipcChannels.uniqueProteinInvestigationProgress,
        handler,
      );
  },
};

contextBridge.exposeInMainWorld("hcpCrosswalk", api);
