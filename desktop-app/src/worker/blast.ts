import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { diffArrays } from "diff";

import type { MatchMetrics, ProteinGroup } from "../shared/domain";

export type MatchMap = Map<string, { targetId: string; metrics: MatchMetrics }>;

type BlastResult = {
  engine: {
    name: "NCBI BLAST+" | "Local heuristic";
    version?: string;
    message: string;
  };
  oldToNew: MatchMap;
  newToOld: MatchMap;
};

function run(
  command: string,
  args: string[],
  cwd?: string,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout
      .setEncoding("utf8")
      .on("data", (chunk: string) => (stdout += chunk));
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk: string) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new Error(`${command} exited with code ${code}: ${stderr.trim()}`),
        );
    });
  });
}

function executable(name: string): string {
  const directory = process.env.BLAST_BIN_DIR?.trim();
  const fileName = process.platform === "win32" ? `${name}.exe` : name;
  return directory ? join(directory, fileName) : fileName;
}

function fasta(proteins: ProteinGroup[], prefix: string): string {
  return (
    proteins
      .map((protein, index) => `>${prefix}${index}\n${protein.sequence}`)
      .join("\n") + "\n"
  );
}

function parseBlast(
  output: string,
  queries: ProteinGroup[],
  targets: ProteinGroup[],
): MatchMap {
  const matches: MatchMap = new Map();
  for (const line of output.trim().split("\n")) {
    if (!line) continue;
    const fields = line.split("\t");
    const queryIndex = Number(fields[0]?.slice(1));
    const targetIndex = Number(fields[1]?.slice(1));
    const query = queries.at(queryIndex);
    const target = targets.at(targetIndex);
    if (!query || !target || matches.has(query.id)) continue;
    matches.set(query.id, {
      targetId: target.id,
      metrics: {
        identity: Number(fields[4]),
        positiveSimilarity: Number(fields[5]),
        alignedLength: Number(fields[6]),
        queryCoverage:
          ((Math.abs(Number(fields[13]) - Number(fields[12])) + 1) /
            Number(fields[2])) *
          100,
        targetCoverage:
          ((Math.abs(Number(fields[15]) - Number(fields[14])) + 1) /
            Number(fields[3])) *
          100,
        queryStart: Number(fields[12]),
        queryEnd: Number(fields[13]),
        targetStart: Number(fields[14]),
        targetEnd: Number(fields[15]),
        eValue: Number(fields[16]),
        bitScore: Number(fields[17]),
        queryAligned: fields[18],
        targetAligned: fields[19],
      },
    });
  }
  return matches;
}

async function runDirection(
  directory: string,
  label: string,
  queries: ProteinGroup[],
  targets: ProteinGroup[],
): Promise<MatchMap> {
  const queryPath = join(directory, `${label}-queries.fasta`);
  const targetPath = join(directory, `${label}-targets.fasta`);
  const databasePath = join(directory, `${label}-database`);
  const outputPath = join(directory, `${label}.tsv`);
  await Promise.all([
    writeFile(queryPath, fasta(queries, "q"), "utf8"),
    writeFile(targetPath, fasta(targets, "t"), "utf8"),
  ]);
  await run(executable("makeblastdb"), [
    "-in",
    targetPath,
    "-dbtype",
    "prot",
    "-out",
    databasePath,
  ]);
  await run(executable("blastp"), [
    "-query",
    queryPath,
    "-db",
    databasePath,
    "-task",
    "blastp",
    "-matrix",
    "BLOSUM62",
    "-seg",
    "yes",
    "-comp_based_stats",
    "2",
    "-evalue",
    "10",
    "-max_target_seqs",
    "1",
    "-max_hsps",
    "1",
    "-num_threads",
    String(Math.max(1, Number(process.env.BLAST_THREADS) || 4)),
    "-outfmt",
    "6 qseqid sseqid qlen slen pident ppos length nident positive mismatch gaps gapopen qstart qend sstart send evalue bitscore qseq sseq",
    "-out",
    outputPath,
  ]);
  const { readFile } = await import("node:fs/promises");
  return parseBlast(await readFile(outputPath, "utf8"), queries, targets);
}

function kmers(sequence: string): Set<string> {
  const result = new Set<string>();
  for (let index = 0; index <= sequence.length - 3; index += 1) {
    result.add(sequence.slice(index, index + 3));
  }
  return result;
}

function approximateMetrics(query: string, target: string): MatchMetrics {
  const changes = diffArrays([...query], [...target]);
  let matches = 0;
  let alignedLength = 0;
  let queryAligned = "";
  let targetAligned = "";
  for (let index = 0; index < changes.length; index += 1) {
    const change = changes[index];
    const next = changes.at(index + 1);
    if (
      next &&
      ((change.removed && next.added) || (change.added && next.removed))
    ) {
      const removed = (change.removed ? change : next).value.join("");
      const added = (change.added ? change : next).value.join("");
      const replacementLength = Math.max(removed.length, added.length);
      queryAligned += removed.padEnd(replacementLength, "-");
      targetAligned += added.padEnd(replacementLength, "-");
      alignedLength += replacementLength;
      index += 1;
      continue;
    }
    const text = change.value.join("");
    alignedLength += change.count;
    if (change.added) {
      queryAligned += "-".repeat(text.length);
      targetAligned += text;
    } else if (change.removed) {
      queryAligned += text;
      targetAligned += "-".repeat(text.length);
    } else {
      matches += text.length;
      queryAligned += text;
      targetAligned += text;
    }
  }
  return {
    identity: alignedLength ? (matches / alignedLength) * 100 : 0,
    positiveSimilarity: alignedLength ? (matches / alignedLength) * 100 : 0,
    queryCoverage: query.length ? (matches / query.length) * 100 : 0,
    targetCoverage: target.length ? (matches / target.length) * 100 : 0,
    alignedLength,
    queryStart: 1,
    queryEnd: query.length,
    targetStart: 1,
    targetEnd: target.length,
    queryAligned,
    targetAligned,
  };
}

function heuristicDirection(
  queries: ProteinGroup[],
  targets: ProteinGroup[],
): MatchMap {
  const targetKmers = targets.map((target) => kmers(target.sequence));
  const index = new Map<string, number[]>();
  targetKmers.forEach((set, targetIndex) => {
    for (const kmer of set) {
      const entries = index.get(kmer);
      if (entries) entries.push(targetIndex);
      else index.set(kmer, [targetIndex]);
    }
  });

  const results: MatchMap = new Map();
  for (const query of queries) {
    const scores = new Map<number, number>();
    for (const kmer of kmers(query.sequence)) {
      for (const targetIndex of index.get(kmer) ?? []) {
        scores.set(targetIndex, (scores.get(targetIndex) ?? 0) + 1);
      }
    }
    const bestEntry = [...scores.entries()]
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return (
          Math.abs(query.length - targets[a[0]].length) -
          Math.abs(query.length - targets[b[0]].length)
        );
      })
      .at(0);
    const target = bestEntry ? targets.at(bestEntry[0]) : undefined;
    if (target) {
      results.set(query.id, {
        targetId: target.id,
        metrics: approximateMetrics(query.sequence, target.sequence),
      });
    }
  }
  return results;
}

export async function findBestMatches(
  oldProteins: ProteinGroup[],
  newProteins: ProteinGroup[],
): Promise<BlastResult> {
  const directory = await mkdtemp(join(tmpdir(), "hcp-crosswalk-"));
  try {
    const { stdout } = await run(executable("blastp"), ["-version"]);
    const [oldToNew, newToOld] = await Promise.all([
      runDirection(directory, "old-to-new", oldProteins, newProteins),
      runDirection(directory, "new-to-old", newProteins, oldProteins),
    ]);
    return {
      engine: {
        name: "NCBI BLAST+",
        version: stdout
          .split("\n")[0]
          ?.replace(/^blastp:\s*/, "")
          .trim(),
        message:
          "Best hits computed with blastp, BLOSUM62, SEG and composition-based statistics.",
      },
      oldToNew,
      newToOld,
    };
  } catch (error) {
    return {
      engine: {
        name: "Local heuristic",
        message:
          `BLAST+ was unavailable, so this run uses a 3-mer candidate search and edit alignment. Install BLAST+ or use Docker for authoritative scores. ${error instanceof Error ? error.message : ""}`.trim(),
      },
      oldToNew: heuristicDirection(oldProteins, newProteins),
      newToOld: heuristicDirection(newProteins, oldProteins),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
