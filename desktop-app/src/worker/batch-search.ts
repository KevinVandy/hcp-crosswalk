import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { outfmt, parseBlastHsps } from "./blast";
import { intervalUnionLength } from "./hsp-chain";
import type { BatchProtein, BatchQuery, BatchHit } from "../shared/batch";

export function appendMatches(
  output: string,
  queries: BatchQuery[],
  targets: BatchProtein[],
  targetIds: { id: string }[],
  limit: number,
) {
  const groups = parseBlastHsps(
    output.replaceAll("\r", ""),
    queries.map((_, i) => ({ id: String(i) })),
    targetIds,
    "old-to-new",
  );
  const counts = new Map<BatchQuery, number>();
  const coverage = new Map<string, number>();
  for (const line of output.trim().split(/\r?\n/)) {
    if (!line) continue;
    const fields = line.split("\t");
    coverage.set(fields[0] + ":" + fields[1], Number(fields[20]));
  }
  for (const group of groups.values()) {
    const query = queries[Number(group.oldProteinId)];
    const target = targets[Number(group.newProteinId)];
    const rank = (counts.get(query) ?? 0) + 1;
    if (rank > limit) continue;
    counts.set(query, rank);
    const hsps = group.hsps;
    // Same first HSP and qcovs as FASTA Explorer Similar. Target coverage counts each target residue once.
    const targetCoverage =
      (100 * intervalUnionLength(hsps.map((h) => [h.newStart, h.newEnd]))) /
      target.length;
    const queryCoverage = coverage.get(
      "q" + group.oldProteinId + ":t" + group.newProteinId,
    );
    if (
      queryCoverage === undefined ||
      !Number.isFinite(queryCoverage) ||
      queryCoverage < 0 ||
      queryCoverage > 100 ||
      targetCoverage > 100
    )
      throw new Error("Invalid BLAST coverage.");
    query.hits.push({
      target,
      rank,
      hsps,
      queryCoverage,
      targetCoverage,
      shared: 0,
      queryTotal: 0,
      targetTotal: 0,
    });
  }
}
export async function searchBatch(
  queries: BatchQuery[],
  databases: BatchProtein[][],
  limit: number,
  bin: string | undefined,
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  const execute = promisify(execFile);
  const dir = await mkdtemp(join(tmpdir(), "hcp-batch-"));
  const run = (name: string, args: string[]) => {
    const executable = name + (process.platform === "win32" ? ".exe" : "");
    return execute(bin ? join(bin, executable) : executable, args, {
      cwd: dir,
      windowsHide: true,
      signal,
    });
  };
  const distinct = new Map<string, BatchQuery>();
  for (const query of queries)
    if (!distinct.has(query.protein.sequence))
      distinct.set(query.protein.sequence, query);
  const unique = [...distinct.values()];
  try {
    const version = (await run("blastp", ["-version"])).stdout.split(
      /\r?\n/,
    )[0];
    for (const [index, targets] of databases.entries()) {
      signal.throwIfAborted();
      const label = targets[0].database;
      progress(
        "Indexing " +
          label +
          " · " +
          targets.length.toLocaleString() +
          " proteins…",
      );
      const db = "db" + index;
      const ids = targets.map((_, i) => ({ id: String(i) }));
      await writeFile(
        join(dir, "targets.fa"),
        targets.map((p, i) => ">t" + i + "\n" + p.sequence + "\n").join(""),
      );
      await run("makeblastdb", [
        "-in",
        "targets.fa",
        "-dbtype",
        "prot",
        "-out",
        db,
      ]);
      const chunkSize = 50;
      for (let i = 0; i < unique.length; i += chunkSize) {
        signal.throwIfAborted();
        const chunk = unique.slice(i, i + chunkSize);
        progress(
          "BLASTP · " +
            label +
            " · queries " +
            (i + 1) +
            "–" +
            (i + chunk.length) +
            " of " +
            unique.length,
        );
        await writeFile(
          join(dir, "queries.fa"),
          chunk
            .map((q, k) => ">q" + k + "\n" + q.protein.sequence + "\n")
            .join(""),
        );
        await run("blastp", [
          "-query",
          "queries.fa",
          "-db",
          db,
          "-task",
          "blastp",
          "-evalue",
          "10",
          "-max_target_seqs",
          String(limit),
          "-num_threads",
          "1",
          "-outfmt",
          outfmt + " qcovs",
          "-out",
          "matches.tsv",
        ]);
        appendMatches(
          await readFile(join(dir, "matches.tsv"), "utf8"),
          chunk,
          targets,
          ids,
          limit,
        );
      }
    }
    for (const query of queries)
      query.hits = distinct.get(query.protein.sequence)!.hits;
    return version;
  } finally {
    await rm(dir, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
}
