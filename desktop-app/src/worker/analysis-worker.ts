import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parentPort } from "node:worker_threads";
import { runBatch, type BatchJob } from "./batch-project";
import { writeBatchReport } from "./batch-report";

import type {
  AnalysisProgress,
  WorkerMessage,
  WorkerRequest,
} from "../shared/ipc";

import { compareDatabases } from "./analysis";
import { parseProteinWorkbook } from "./workbook";
import { parseProteinPilotSide, previewProteinPilotSide } from "./proteinpilot";
import { parseSkylineCsvSide, previewSkylineCsvSide } from "./skyline-csv";

if (!parentPort) throw new Error("The analysis worker requires a parent port.");

function post(message: WorkerMessage) {
  parentPort!.postMessage(message);
}

function progress(
  request: WorkerRequest,
  phase: AnalysisProgress["phase"],
  percent: number,
  message: string,
) {
  post({
    type: "progress",
    progress: { jobId: request.jobId, phase, percent, message },
  });
}

function fileName(path: string) {
  return path.split(/[\\/]/).at(-1) ?? path;
}

const batchController = new AbortController();
type Job = WorkerRequest | BatchJob | { mode: "cancel-batch" };
parentPort.on("message", async (request: Job) => {
  if (request.mode === "cancel-batch") {
    batchController.abort();
    return;
  }
  if (request.mode === "batch") {
    try {
      const result = await runBatch(request, batchController.signal, (text) =>
        parentPort!.postMessage({ type: "progress", text }),
      );
      if (request.report && "queries" in result) {
        if ((result.reviewHistory?.length ?? 0) !== request.report.revision)
          throw new Error(
            "Reviews have changed. Reopen the project before exporting.",
          );
        await writeBatchReport(
          result,
          request.report.path,
          request.appVersion,
          batchController.signal,
          (text) => parentPort!.postMessage({ type: "progress", text }),
        );
        parentPort!.postMessage({ type: "complete" });
      } else if (request.request.action === "review" && "queries" in result) {
        parentPort!.postMessage({
          type: "complete",
          result: result.reviewHistory!.at(-1),
        });
      } else parentPort!.postMessage({ type: "complete", result });
    } catch (error) {
      parentPort!.postMessage({
        type: "error",
        message: batchController.signal.aborted
          ? "Comparison canceled."
          : error instanceof Error
            ? error.message
            : String(error),
      });
    }
    return;
  }
  try {
    const databaseLabels = request.databaseLabels ?? {
      old: "Database A",
      new: "Database B",
    };
    if (request.mode === "preview") {
      const sourceLabel =
        request.inputFormat === "skyline-csv" ? "Skyline CSV" : "ProteinPilot";
      const previewSide =
        request.inputFormat === "skyline-csv"
          ? previewSkylineCsvSide
          : previewProteinPilotSide;
      progress(
        request,
        "normalizing",
        10,
        `Reading ${sourceLabel} inputs and clean FASTA files`,
      );
      const [oldResult, newResult, oldFasta, newFasta] = await Promise.all([
        readFile(request.oldPath),
        readFile(request.newPath),
        readFile(request.oldFastaPath),
        readFile(request.newFastaPath),
      ]);
      progress(
        request,
        "normalizing",
        45,
        `Profiling the ${databaseLabels.old} ${sourceLabel} search`,
      );
      const old = previewSide({
        side: "old",
        resultBuffer: oldResult,
        resultFileName: fileName(request.oldPath),
        fastaBuffer: oldFasta,
        fastaFileName: fileName(request.oldFastaPath),
        settings: request.settings,
      });
      progress(
        request,
        "normalizing",
        75,
        `Profiling the ${databaseLabels.new} ${sourceLabel} search`,
      );
      const next = previewSide({
        side: "new",
        resultBuffer: newResult,
        resultFileName: fileName(request.newPath),
        fastaBuffer: newFasta,
        fastaFileName: fileName(request.newFastaPath),
        settings: request.settings,
      });
      post({
        type: "preview-complete",
        jobId: request.jobId,
        preview: {
          format:
            request.inputFormat === "skyline-csv"
              ? "skyline-csv"
              : "proteinpilot",
          settings: request.settings,
          old: old.summary,
          new: next.summary,
          reviewItems: [...old.reviewItems, ...next.reviewItems],
        },
      });
      return;
    }
    if (request.blastBinDirectory) {
      process.env.BLAST_BIN_DIR = request.blastBinDirectory;
    }
    progress(request, "reading", 3, "Reading the selected inputs");
    if (
      request.inputFormat === "proteinpilot" ||
      request.inputFormat === "skyline-csv"
    ) {
      if (
        !request.oldFastaPath ||
        !request.newFastaPath ||
        !request.normalizationSettings
      ) {
        throw new Error(
          "Normalized import requires clean FASTA files for Database A and Database B plus normalization settings.",
        );
      }
      const isSkylineCsv = request.inputFormat === "skyline-csv";
      const sourceLabel = isSkylineCsv ? "Skyline CSV" : "ProteinPilot";
      const parseSide = isSkylineCsv
        ? parseSkylineCsvSide
        : parseProteinPilotSide;
      const previewSide = isSkylineCsv
        ? previewSkylineCsvSide
        : previewProteinPilotSide;
      const [oldBuffer, newBuffer, oldFasta, newFasta] = await Promise.all([
        readFile(request.oldPath),
        readFile(request.newPath),
        readFile(request.oldFastaPath),
        readFile(request.newFastaPath),
      ]);
      progress(
        request,
        "parsing-old",
        12,
        `Normalizing the ${databaseLabels.old} ${sourceLabel} search`,
      );
      const old = parseSide({
        side: "old",
        resultBuffer: oldBuffer,
        resultFileName: fileName(request.oldPath),
        fastaBuffer: oldFasta,
        fastaFileName: fileName(request.oldFastaPath),
        settings: request.normalizationSettings,
        minimumProteinPeptides: request.settings.minimumPeptides,
        decisions: request.normalizationDecisions ?? [],
      });
      progress(
        request,
        "parsing-new",
        34,
        `Normalizing the ${databaseLabels.new} ${sourceLabel} search`,
      );
      const next = parseSide({
        side: "new",
        resultBuffer: newBuffer,
        resultFileName: fileName(request.newPath),
        fastaBuffer: newFasta,
        fastaFileName: fileName(request.newFastaPath),
        settings: request.normalizationSettings,
        minimumProteinPeptides: request.settings.minimumPeptides,
        decisions: request.normalizationDecisions ?? [],
      });
      progress(
        request,
        "aligning",
        58,
        "Finding exact groups, BLAST candidates, and shared-peptide pairs",
      );
      const project = await compareDatabases(
        old.database,
        next.database,
        request.settings,
        request.appVersion,
      );
      project.databaseLabels = request.databaseLabels;
      project.normalization = {
        format: isSkylineCsv ? "skyline-csv" : "proteinpilot",
        settings: request.normalizationSettings,
        old: old.summary,
        new: next.summary,
        reviewItems: [
          ...previewSide({
            side: "old",
            resultBuffer: oldBuffer,
            resultFileName: fileName(request.oldPath),
            fastaBuffer: oldFasta,
            fastaFileName: fileName(request.oldFastaPath),
            settings: request.normalizationSettings,
          }).reviewItems,
          ...previewSide({
            side: "new",
            resultBuffer: newBuffer,
            resultFileName: fileName(request.newPath),
            fastaBuffer: newFasta,
            fastaFileName: fileName(request.newFastaPath),
            settings: request.normalizationSettings,
          }).reviewItems,
        ],
        completedAt: new Date().toISOString(),
        decisions: request.normalizationDecisions ?? [],
        oldResultSha256: createHash("sha256").update(oldBuffer).digest("hex"),
        newResultSha256: createHash("sha256").update(newBuffer).digest("hex"),
        oldFastaSha256: createHash("sha256").update(oldFasta).digest("hex"),
        newFastaSha256: createHash("sha256").update(newFasta).digest("hex"),
        quantitationStandards: [
          ...old.quantitationStandards,
          ...next.quantitationStandards,
        ],
      };
      post({ type: "complete", jobId: request.jobId, project });
      return;
    }
    const oldBuffer = await readFile(request.oldPath);
    progress(
      request,
      "parsing-old",
      12,
      `Parsing and grouping ${databaseLabels.old}`,
    );
    const oldDatabase = await parseProteinWorkbook(
      oldBuffer,
      fileName(request.oldPath),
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
      `Parsing and grouping ${databaseLabels.new}`,
    );
    const newDatabase = await parseProteinWorkbook(
      newBuffer,
      fileName(request.newPath),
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
    project.databaseLabels = request.databaseLabels;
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
