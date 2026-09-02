import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parentPort } from "node:worker_threads";

import type {
  AnalysisProgress,
  WorkerMessage,
  WorkerRequest,
} from "../shared/ipc";

import { compareDatabases } from "./analysis";
import { parseProteinWorkbook } from "./workbook";
import { parseProteinPilotSide, previewProteinPilotSide } from "./proteinpilot";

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

parentPort.on("message", async (request: WorkerRequest) => {
  try {
    if (request.mode === "preview") {
      progress(
        request,
        "normalizing",
        10,
        "Reading ProteinPilot inputs and clean FASTA files",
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
        "Profiling the Old ProteinPilot search",
      );
      const old = previewProteinPilotSide({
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
        "Profiling the New ProteinPilot search",
      );
      const next = previewProteinPilotSide({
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
          format: "proteinpilot",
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
    if (request.inputFormat === "proteinpilot") {
      if (
        !request.oldFastaPath ||
        !request.newFastaPath ||
        !request.normalizationSettings
      ) {
        throw new Error(
          "ProteinPilot normalization requires Old and New clean FASTA files and normalization settings.",
        );
      }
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
        "Normalizing the Old ProteinPilot search",
      );
      const old = parseProteinPilotSide({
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
        "Normalizing the New ProteinPilot search",
      );
      const next = parseProteinPilotSide({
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
      project.normalization = {
        format: "proteinpilot",
        settings: request.normalizationSettings,
        old: old.summary,
        new: next.summary,
        reviewItems: [
          ...previewProteinPilotSide({
            side: "old",
            resultBuffer: oldBuffer,
            resultFileName: fileName(request.oldPath),
            fastaBuffer: oldFasta,
            fastaFileName: fileName(request.oldFastaPath),
            settings: request.normalizationSettings,
          }).reviewItems,
          ...previewProteinPilotSide({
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
      "Parsing and grouping the Old database",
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
      "Parsing and grouping the New database",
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
