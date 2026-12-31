import { app, ipcMain, dialog, type IpcMainInvokeEvent } from "electron";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { ipcChannels } from "../shared/ipc";
import type { BatchRequest } from "../shared/batch";
import { listBatches, type BatchJob } from "../worker/batch-project";
let active: Worker | undefined;
export function cancelBatch() {
  active?.postMessage({ mode: "cancel-batch" });
}
export function registerBatch(
  directory: () => string,
  bin: () => string | undefined,
) {
  ipcMain.handle(ipcChannels.listBatches, () => listBatches(directory()));
  ipcMain.handle(ipcChannels.cancelBatch, cancelBatch);
  ipcMain.handle(ipcChannels.batch, (event, request: BatchRequest) =>
    run(event, request),
  );
  ipcMain.handle(
    ipcChannels.exportBatchReport,
    async (event, id: string, title: string, revision: number) => {
      const name =
        title
          .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
          .trim()
          .slice(0, 110) || "Comparison";
      const result = await dialog.showSaveDialog({
        title: "Export theoretical comparison report",
        defaultPath: name + " - Theoretical comparison.xlsx",
        filters: [{ name: "Excel workbook", extensions: ["xlsx"] }],
      });
      if (result.canceled || !result.filePath) return { canceled: true };
      if (!/\.xlsx$/i.test(result.filePath))
        throw new Error("Choose an Excel file with the .xlsx extension.");
      await run(
        event,
        { action: "load", id },
        { path: result.filePath, revision },
      );
      return { canceled: false, path: result.filePath };
    },
  );
  async function run(
    event: IpcMainInvokeEvent,
    request: BatchRequest,
    report?: BatchJob["report"],
  ) {
    if (active) throw new Error("A theoretical comparison is already running.");
    const worker = new Worker(join(__dirname, "analysis-worker.js"));
    active = worker;
    try {
      return await new Promise((resolve, reject) => {
        worker.on("error", reject);
        worker.on("exit", () =>
          reject(new Error("Theoretical comparison stopped.")),
        );
        worker.on("message", (message) => {
          if (message.type === "progress") {
            if (!event.sender.isDestroyed())
              event.sender.send(ipcChannels.batchProgress, message.text);
          } else if (message.type === "complete") resolve(message.result);
          else reject(new Error(message.message || "Comparison failed."));
        });
        worker.postMessage({
          mode: "batch",
          report,
          request,
          directory: directory(),
          bin: bin(),
          appVersion: app.getVersion(),
        } satisfies BatchJob);
      });
    } finally {
      active = undefined;
      void worker.terminate();
    }
  }
}
