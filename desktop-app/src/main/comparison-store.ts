import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  ComparisonProject,
  StoredComparisonSummary,
} from "../shared/domain";

const comparisonIdPattern = /^[0-9a-f-]{36}$/i;

let configuredStorageDirectory: string | undefined;

export function configureComparisonStore(directory: string) {
  configuredStorageDirectory = directory;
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
  project: ComparisonProject,
  updatedAt: string,
): StoredComparisonSummary {
  return {
    id,
    createdAt: project.createdAt,
    updatedAt,
    oldFileName: project.oldDatabase.summary.fileName,
    newFileName: project.newDatabase.summary.fileName,
    engineName: project.engine.name,
    counts: project.counts,
  };
}

async function atomicJsonWrite(path: string, value: unknown) {
  const temporaryPath = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, JSON.stringify(value), "utf8");
  await rename(temporaryPath, path);
}

export async function createStoredComparison(
  project: ComparisonProject,
): Promise<string> {
  const id = randomUUID();
  await saveStoredComparison(id, project);
  return id;
}

export async function saveStoredComparison(
  id: string,
  project: ComparisonProject,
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
}

export async function loadStoredComparison(
  id: string,
): Promise<ComparisonProject> {
  try {
    return JSON.parse(
      await readFile(projectPath(id), "utf8"),
    ) as ComparisonProject;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("This saved comparison could not be found.");
    }
    throw error;
  }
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
          return JSON.parse(
            await readFile(join(directory, file), "utf8"),
          ) as StoredComparisonSummary;
        } catch {
          return undefined;
        }
      }),
  );
  return summaries
    .filter((summary): summary is StoredComparisonSummary => Boolean(summary))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
