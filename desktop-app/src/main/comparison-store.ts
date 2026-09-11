import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  AlignmentRescueResult,
  AnyComparisonProject,
  ExclusionRequest,
  PairDisposition,
  StoredComparisonSummary,
} from "../shared/domain";
import {
  alignmentEvidenceFingerprint,
  alignmentRescueAlgorithmVersion,
  appendAlignmentRescueResults,
  isAlignmentResultCurrent,
  selectPreferredAlignment,
  summarizeSavedAlignment,
} from "../shared/alignment-rescue";
import {
  buildPeptideAnchoredAlignment,
  buildRefinedAlignment,
} from "../shared/refined-alignment";
import { applyAutomaticReviewStatus } from "../shared/domain";
import {
  applyExclusion,
  projectWithEffectiveExclusions,
  restoreExclusion,
} from "../shared/exclusions";
import {
  acknowledgeReconciliationWarning,
  applyReconciliationDecision,
  initializeProjectReconciliation,
} from "../shared/reconciliation";
import {
  runSensitivePairAlignment,
  sensitiveBlastParameters,
} from "../worker/blast";

const comparisonIdPattern = /^[0-9a-f-]{36}$/i;

let configuredStorageDirectory: string | undefined;
const loadedComparisonCache = new Map<string, AnyComparisonProject>();
const maximumCachedComparisons = 2;

function cacheLoadedComparison(
  cacheKey: string,
  project: AnyComparisonProject,
) {
  loadedComparisonCache.delete(cacheKey);
  loadedComparisonCache.set(cacheKey, project);
  while (loadedComparisonCache.size > maximumCachedComparisons) {
    const oldest = loadedComparisonCache.keys().next().value;
    if (!oldest) break;
    loadedComparisonCache.delete(oldest);
  }
}

export function configureComparisonStore(directory: string) {
  configuredStorageDirectory = directory;
  loadedComparisonCache.clear();
}

export function storageDirectory() {
  return (
    configuredStorageDirectory ||
    process.env.HCP_CROSSWALK_DATA_DIR?.trim() ||
    join(process.cwd(), "data", "comparisons")
  );
}

function validateComparisonId(id: string) {
  if (!comparisonIdPattern.test(id))
    throw new Error("Invalid comparison identifier.");
  return id;
}

function projectPath(id: string) {
  return join(storageDirectory(), `${validateComparisonId(id)}.json`);
}

function metadataPath(id: string) {
  return join(storageDirectory(), `${validateComparisonId(id)}.meta.json`);
}

function projectSummary(
  id: string,
  project: AnyComparisonProject,
  updatedAt: string,
): StoredComparisonSummary {
  return {
    id,
    createdAt: project.createdAt,
    updatedAt,
    oldFileName: project.oldDatabase.summary.fileName,
    newFileName: project.newDatabase.summary.fileName,
    databaseLabels: project.version === 2 ? project.databaseLabels : undefined,
    engineName: project.engine.name,
    projectVersion: project.version,
    legacy: project.version === 1,
    counts: project.counts,
  };
}

async function atomicJsonWrite(path: string, value: unknown) {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(value), "utf8");
  await rename(temporaryPath, path);
}

export async function createStoredComparison(
  project: AnyComparisonProject,
): Promise<string> {
  const id = randomUUID();
  await saveStoredComparison(id, project);
  return id;
}

export async function saveStoredComparison(
  id: string,
  project: AnyComparisonProject,
): Promise<void> {
  validateComparisonId(id);
  const directory = storageDirectory();
  const updatedAt = new Date().toISOString();
  await mkdir(directory, { recursive: true });
  await atomicJsonWrite(projectPath(id), project);
  await atomicJsonWrite(
    metadataPath(id),
    projectSummary(id, project, updatedAt),
  );
  const cacheKey = projectPath(id);
  if (project.version !== 2 || project.reconciliation) {
    cacheLoadedComparison(cacheKey, project);
  } else {
    loadedComparisonCache.delete(cacheKey);
  }
}

export async function loadStoredComparison(
  id: string,
): Promise<AnyComparisonProject> {
  try {
    const cacheKey = projectPath(id);
    const cached = loadedComparisonCache.get(cacheKey);
    if (cached) {
      cacheLoadedComparison(cacheKey, cached);
      return cached;
    }
    const project = JSON.parse(
      await readFile(cacheKey, "utf8"),
    ) as AnyComparisonProject;
    const loaded =
      project.version === 2
        ? projectWithEffectiveExclusions(
            initializeProjectReconciliation({
              ...project,
              rows: project.rows.map(applyAutomaticReviewStatus),
            }),
          )
        : project;
    cacheLoadedComparison(cacheKey, loaded);
    return loaded;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("This saved comparison could not be found.");
    }
    throw error;
  }
}

export async function saveExclusion(id: string, request: ExclusionRequest) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before excluding evidence.",
    );
  }
  const updated = applyExclusion(project, request);
  await saveStoredComparison(id, updated);
  return updated;
}

export async function saveExclusionRestoration(
  id: string,
  exclusionId: string,
  note: string,
) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before restoring evidence.",
    );
  }
  const updated = restoreExclusion(project, exclusionId, note);
  await saveStoredComparison(id, updated);
  return updated;
}

export async function saveReconciliationDecision(
  id: string,
  pairId: string,
  disposition: PairDisposition,
  note: string,
) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before reconciling pairs.",
    );
  }
  const updated = applyReconciliationDecision(
    project,
    pairId,
    disposition,
    note,
  );
  await saveStoredComparison(id, updated);
  return updated;
}

export async function saveWarningAcknowledgement(
  id: string,
  warningId: string,
  note: string,
) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before acknowledging warnings.",
    );
  }
  const updated = acknowledgeReconciliationWarning(project, warningId, note);
  await saveStoredComparison(id, updated);
  return updated;
}

export async function runPairAlignmentRescue(
  id: string,
  pairId: string,
  blastBinDirectory?: string,
) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before running alignment rescue.",
    );
  }
  const row = project.rows.find((entry) => entry.id === pairId);
  if (!row?.oldProtein || !row.newProtein) {
    throw new Error(
      "Alignment rescue requires a complete Old/New protein pair.",
    );
  }
  if (blastBinDirectory) process.env.BLAST_BIN_DIR = blastBinDirectory;
  const generatedAt = new Date().toISOString();
  const fingerprint = alignmentEvidenceFingerprint(row);
  const sensitive = await runSensitivePairAlignment(
    row.oldProtein,
    row.newProtein,
  );
  const sensitiveAlignment = buildRefinedAlignment({
    ...row,
    metrics: sensitive.metrics,
  });
  const peptideAlignment = buildPeptideAnchoredAlignment(row);
  const result = (
    method: AlignmentRescueResult["method"],
    oldAligned: string,
    newAligned: string,
    warnings: string[],
    parameters: AlignmentRescueResult["parameters"],
    metrics?: AlignmentRescueResult["metrics"],
    engineVersion?: string,
  ): AlignmentRescueResult => ({
    id: `alignment:${pairId}:${generatedAt}:${method}:${randomUUID()}`,
    method,
    generatedAt,
    algorithmVersion: alignmentRescueAlgorithmVersion,
    evidenceFingerprint: fingerprint,
    oldAligned,
    newAligned,
    statistics: summarizeSavedAlignment(row, oldAligned, newAligned),
    warnings,
    parameters,
    metrics,
    engineVersion,
  });
  const results = [
    result(
      "sensitive-blast",
      sensitiveAlignment.oldAligned,
      sensitiveAlignment.newAligned,
      sensitiveAlignment.warnings,
      sensitiveBlastParameters,
      sensitive.metrics,
      sensitive.engineVersion,
    ),
    result(
      "peptide-anchored",
      peptideAlignment.oldAligned,
      peptideAlignment.newAligned,
      peptideAlignment.warnings,
      {
        matrix: "BLOSUM62",
        gapOpen: 10,
        gapExtend: 0.5,
        terminalGapPenalty: 0,
        anchorType: "unique shared detected peptides",
      },
    ),
  ];
  const updated = appendAlignmentRescueResults(
    project,
    pairId,
    results,
    generatedAt,
  );
  await saveStoredComparison(id, updated);
  return updated;
}

export async function savePreferredPairAlignment(
  id: string,
  pairId: string,
  resultId: string,
) {
  const project = await loadStoredComparison(id);
  if (project.version !== 2) {
    throw new Error(
      "Version-1 projects are read-only. Reanalyze before selecting an alignment.",
    );
  }
  const row = project.rows.find((entry) => entry.id === pairId);
  const result = project.alignmentRescue?.pairs[pairId]?.results.find(
    (entry) => entry.id === resultId,
  );
  if (
    resultId !== "standard" &&
    (!row || !result || !isAlignmentResultCurrent(row, result))
  ) {
    throw new Error(
      "This alignment is out of date. Run alignment rescue again before saving it as preferred.",
    );
  }
  const updated = selectPreferredAlignment(project, pairId, resultId);
  await saveStoredComparison(id, updated);
  return updated;
}

export async function listStoredComparisons(): Promise<
  StoredComparisonSummary[]
> {
  const directory = storageDirectory();
  await mkdir(directory, { recursive: true });
  const files = await readdir(directory);
  const summaries = await Promise.all(
    files
      .filter((file) => file.endsWith(".meta.json"))
      .map(async (file) => {
        try {
          const summary = JSON.parse(
            await readFile(join(directory, file), "utf8"),
          ) as StoredComparisonSummary;
          return {
            ...summary,
            projectVersion: summary.projectVersion ?? 1,
            legacy: summary.legacy ?? summary.projectVersion !== 2,
          };
        } catch {
          return undefined;
        }
      }),
  );
  return summaries
    .filter((summary): summary is StoredComparisonSummary => Boolean(summary))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
