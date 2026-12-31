import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  calculateDigests,
  validateDigest,
  type BatchProject,
  type BatchSummary,
  type BatchRequest,
  type BatchQuery,
} from "../shared/batch";
import { prepareBatch } from "./batch-input";
import { searchBatch } from "./batch-search";
import { createReviewEvent } from "../shared/batch-review";

export type BatchJob = {
  report?: { path: string; revision: number };
  mode: "batch";
  request: BatchRequest;
  directory: string;
  bin?: string;
  appVersion: string;
};

export async function listBatches(dir: string) {
  await mkdir(dir, { recursive: true });
  const summaries: BatchSummary[] = [];
  for (const file of await readdir(dir)) {
    if (!/^[a-f0-9-]{36}\.summary\.json$/.test(file)) continue;
    const item: BatchSummary = JSON.parse(
      await readFile(join(dir, file), "utf8"),
    );
    summaries.push(item);
  }
  return summaries.sort((a, b) => b.created.localeCompare(a.created));
}
async function save(dir: string, project: BatchProject, createSummary = true) {
  await mkdir(dir, { recursive: true });
  const { id, title, created, count } = project;
  async function atomic(file: string, value: unknown) {
    const temporary = file + "." + randomUUID() + ".tmp";
    await writeFile(temporary, JSON.stringify(value), "utf8");
    await rename(temporary, file);
  }
  await atomic(join(dir, id + ".json"), project);
  if (createSummary)
    await atomic(join(dir, id + ".summary.json"), {
      id,
      title,
      created,
      count,
    });
}
export async function runBatch(
  { request, bin, directory, appVersion }: BatchJob,
  signal: AbortSignal,
  progress: (text: string) => void,
) {
  if (
    request.action === "load" ||
    request.action === "digest" ||
    request.action === "review"
  ) {
    if (!/^[a-f0-9-]{36}$/.test(request.id))
      throw new Error("Invalid project identifier.");
    const project: BatchProject = JSON.parse(
      await readFile(join(directory, request.id + ".json"), "utf8"),
    );
    if (
      project.kind !== "theoretical" ||
      project.version !== 1 ||
      project.id !== request.id
    )
      throw new Error("Unsupported theoretical project.");
    if (request.action === "review") {
      const event = createReviewEvent(project, request, appVersion);
      (project.reviewHistory ??= []).push(event);
      signal.throwIfAborted();
      await save(directory, project, false);
    }
    if (request.action === "digest") {
      progress("Recalculating theoretical peptides from saved sequences…");
      calculateDigests(project.queries, request.settings);
      project.settings = request.settings;
      signal.throwIfAborted();
      await save(directory, project, false);
    }
    return project;
  }
  if (request.action !== "preview" && request.action !== "run")
    throw new Error("Unknown action.");
  const { preview, databases, byKey } = await prepareBatch(
    request.setup,
    progress,
  );
  signal.throwIfAborted();
  if (request.action === "preview") return preview;
  const hashes = [preview.csvHash, ...preview.databases.map((d) => d.hash)];
  if (JSON.stringify(request.hashes) !== JSON.stringify(hashes))
    throw new Error(
      "The input list or FASTA files changed. Review the inputs again.",
    );
  if (
    !Number.isInteger(request.limit) ||
    request.limit < 1 ||
    request.limit > 100
  )
    throw new Error("Choose 1–100 matches per database.");
  validateDigest(request.settings);
  const queries: BatchQuery[] = [];
  for (const row of preview.rows) {
    row.selected = [...new Set(request.selections[row.input.row] ?? [])];
    for (const key of row.selected) {
      if (!row.candidates.some((p) => p.key === key) || !byKey.has(key))
        throw new Error("Invalid query selection.");
      queries.push({ row: row.input.row, protein: byKey.get(key)!, hits: [] });
    }
  }
  if (!queries.length) throw new Error("Select at least one query protein.");
  const blastVersion = await searchBatch(
    queries,
    databases,
    request.limit,
    bin,
    signal,
    progress,
  );
  progress("Comparing theoretical digests…");
  calculateDigests(queries, request.settings);
  const project: BatchProject = {
    kind: "theoretical",
    version: 1,
    appVersion,
    blastVersion,
    created: new Date().toISOString(),
    id: randomUUID(),
    title: request.title.trim() || preview.csv,
    count: queries.length,
    preview,
    queries,
    settings: request.settings,
    limit: request.limit,
  };
  signal.throwIfAborted();
  progress("Saving theoretical comparison…");
  await save(directory, project);
  return project;
}
