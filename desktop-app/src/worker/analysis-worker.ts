import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parentPort } from "node:worker_threads";

import type {
  AnalysisProgress,
  WorkerAnalysisRequest,
  WorkerMessage,
} from "../shared/ipc";

import { compareDatabases } from "./analysis";
import { parseProteinWorkbook } from "./workbook";

if (!parentPort) throw new Error("The analysis worker requires a parent port.");

function post(message: WorkerMessage) {
  parentPort!.postMessage(message);
}

function progress(
  request: WorkerAnalysisRequest,
  phase: AnalysisProgress["phase"],
  percent: number,
  message: string,
) {
  post({
    type: "progress",
    progress: { jobId: request.jobId, phase, percent, message },
  });
}

parentPort.on("message", async (request: WorkerAnalysisRequest) => {
  try {
    if (request.blastBinDirectory) {
      process.env.BLAST_BIN_DIR = request.blastBinDirectory;
    }
    progress(request, "reading", 3, "Reading the selected workbooks");
    const oldBuffer = await readFile(request.oldPath);
    progress(
      request,
      "parsing-old",
      12,
      "Parsing and grouping the Old database",
    );
    const oldDatabase = await parseProteinWorkbook(
      oldBuffer,
      request.oldPath.split(/[\\/]/).at(-1) ?? "Old database.xlsx",
      "old",
      request.settings.minimumPeptides,
    );
    oldDatabase.summary.fileSha256 = createHash("sha256")
      .update(oldBuffer)
      .digest("hex");

    const newBuffer = await readFile(request.newPath);
    progress(
      request,
      "parsing-new",
      34,
      "Parsing and grouping the New database",
    );
    const newDatabase = await parseProteinWorkbook(
      newBuffer,
      request.newPath.split(/[\\/]/).at(-1) ?? "New database.xlsx",
      "new",
      request.settings.minimumPeptides,
    );
    newDatabase.summary.fileSha256 = createHash("sha256")
      .update(newBuffer)
      .digest("hex");

    progress(
      request,
      "aligning",
      58,
      "Finding exact groups, multi-HSP BLAST candidates, and shared-peptide pairs",
    );
    const project = await compareDatabases(
      oldDatabase,
      newDatabase,
      request.settings,
      request.appVersion,
    );
    post({ type: "complete", jobId: request.jobId, project });
  } catch (error) {
    post({
      type: "error",
      jobId: request.jobId,
      message: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
  }
});
