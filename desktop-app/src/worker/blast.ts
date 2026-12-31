import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  BlastDirection,
  BlastHsp,
  CandidateBasis,
  PairMetrics,
  ProteinGroup,
} from "../shared/domain";
import { blastParameters } from "../shared/domain";
import { pairKey } from "./candidate-pairs";
import { aggregateHsps } from "./hsp-chain";

export type BlastPairMatch = {
  key: string;
  oldProteinId: string;
  newProteinId: string;
  basis: Set<CandidateBasis>;
  metrics: PairMetrics;
};

type DirectionalPair = {
  oldProteinId: string;
  newProteinId: string;
  direction: BlastDirection;
  hsps: BlastHsp[];
};

export type BlastSearchResult = {
  engine: {
    name: "NCBI BLAST+";
    version?: string;
    message: string;
    parameters: typeof blastParameters;
  };
  pairs: Map<string, BlastPairMatch>;
};

export const sensitiveBlastParameters = {
  task: "blastp" as const,
  matrix: "BLOSUM45" as const,
  wordSize: 2,
  gapOpen: 15,
  gapExtend: 2,
  seg: "yes" as const,
  compositionBasedStatistics: 2,
  eValue: 10,
  useSmithWatermanTraceback: true,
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
    child.on("error", (error) => {
      reject(
        new Error(
          `BLAST+ is required for analysis, but ${command} could not be started: ${error.message}`,
        ),
      );
    });
    child.on("close", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        reject(
          new Error(`${command} exited with code ${code}: ${stderr.trim()}`),
        );
      }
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

export const outfmt =
  "6 qseqid sseqid qlen slen pident ppos length nident positive mismatch gaps gapopen qstart qend sstart send evalue bitscore qseq sseq";

export function parseBlastHsps(
  output: string,
  queries: Pick<ProteinGroup, "id">[],
  targets: Pick<ProteinGroup, "id">[],
  direction: BlastDirection,
): Map<string, DirectionalPair> {
  const pairs = new Map<string, DirectionalPair>();
  let hspIndex = 0;
  for (const line of output.trim().split("\n")) {
    if (!line) continue;
    const fields = line.split("\t");
    const query = queries.at(Number(fields[0]?.slice(1)));
    const target = targets.at(Number(fields[1]?.slice(1)));
    if (!query || !target) continue;
    const oldProtein = direction === "new-to-old" ? target : query;
    const newProtein = direction === "new-to-old" ? query : target;
    const key = pairKey(oldProtein.id, newProtein.id);
    const oldStart = Number(
      direction === "new-to-old" ? fields[14] : fields[12],
    );
    const oldEnd = Number(direction === "new-to-old" ? fields[15] : fields[13]);
    const newStart = Number(
      direction === "new-to-old" ? fields[12] : fields[14],
    );
    const newEnd = Number(direction === "new-to-old" ? fields[13] : fields[15]);
    const hsp: BlastHsp = {
      id: `${direction}:${oldProtein.id}:${newProtein.id}:${hspIndex++}`,
      direction,
      oldStart: Math.min(oldStart, oldEnd),
      oldEnd: Math.max(oldStart, oldEnd),
      newStart: Math.min(newStart, newEnd),
      newEnd: Math.max(newStart, newEnd),
      oldAligned: direction === "new-to-old" ? fields[19] : fields[18],
      newAligned: direction === "new-to-old" ? fields[18] : fields[19],
      identity: Number(fields[4]),
      positiveSimilarity: Number(fields[5]),
      alignedLength: Number(fields[6]),
      identicalResidues: Number(fields[7]),
      positiveResidues: Number(fields[8]),
      gaps: Number(fields[10]),
      gapOpenings: Number(fields[11]),
      eValue: Number(fields[16]),
      bitScore: Number(fields[17]),
      selected: false,
    };
    const current = pairs.get(key);
    if (current) current.hsps.push(hsp);
    else {
      pairs.set(key, {
        oldProteinId: oldProtein.id,
        newProteinId: newProtein.id,
        direction,
        hsps: [hsp],
      });
    }
  }
  return pairs;
}

async function runDirection(
  directory: string,
  label: string,
  queries: ProteinGroup[],
  targets: ProteinGroup[],
  direction: "old-to-new" | "new-to-old",
) {
  if (!queries.length || !targets.length)
    return new Map<string, DirectionalPair>();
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
    blastParameters.task,
    "-matrix",
    blastParameters.matrix,
    "-word_size",
    String(blastParameters.wordSize),
    "-gapopen",
    String(blastParameters.gapOpen),
    "-gapextend",
    String(blastParameters.gapExtend),
    "-seg",
    blastParameters.seg,
    "-comp_based_stats",
    String(blastParameters.compositionBasedStatistics),
    "-evalue",
    String(blastParameters.eValue),
    "-max_target_seqs",
    String(blastParameters.maximumTargetSequences),
    "-num_threads",
    String(Math.max(1, Number(process.env.BLAST_THREADS) || 4)),
    "-outfmt",
    outfmt,
    "-out",
    outputPath,
  ]);
  return parseBlastHsps(
    await readFile(outputPath, "utf8"),
    queries,
    targets,
    direction,
  );
}

async function runPairwise(
  directory: string,
  index: number,
  oldProtein: ProteinGroup,
  newProtein: ProteinGroup,
) {
  const oldPath = join(directory, `pair-${index}-old.fasta`);
  const newPath = join(directory, `pair-${index}-new.fasta`);
  const outputPath = join(directory, `pair-${index}.tsv`);
  await Promise.all([
    writeFile(oldPath, fasta([oldProtein], "q"), "utf8"),
    writeFile(newPath, fasta([newProtein], "t"), "utf8"),
  ]);
  await run(executable("blastp"), [
    "-query",
    oldPath,
    "-subject",
    newPath,
    "-task",
    blastParameters.task,
    "-matrix",
    blastParameters.matrix,
    "-word_size",
    String(blastParameters.wordSize),
    "-gapopen",
    String(blastParameters.gapOpen),
    "-gapextend",
    String(blastParameters.gapExtend),
    "-seg",
    blastParameters.seg,
    "-comp_based_stats",
    String(blastParameters.compositionBasedStatistics),
    "-evalue",
    String(blastParameters.eValue),
    "-outfmt",
    outfmt,
    "-out",
    outputPath,
  ]);
  return parseBlastHsps(
    await readFile(outputPath, "utf8"),
    [oldProtein],
    [newProtein],
    "pairwise",
  ).get(pairKey(oldProtein.id, newProtein.id));
}

async function mapWithConcurrency<T>(
  values: T[],
  concurrency: number,
  operation: (value: T, index: number) => Promise<void>,
) {
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, values.length) }, async () => {
      while (cursor < values.length) {
        const index = cursor++;
        await operation(values[index], index);
      }
    }),
  );
}

export async function findCandidateMatches(
  oldProteins: ProteinGroup[],
  newProteins: ProteinGroup[],
  sharedPairs: Map<
    string,
    { oldProtein: ProteinGroup; newProtein: ProteinGroup }
  >,
): Promise<BlastSearchResult> {
  const directory = await mkdtemp(join(tmpdir(), "hcp-crosswalk-"));
  try {
    const { stdout } = await run(executable("blastp"), ["-version"]);
    const [oldToNew, newToOld] = await Promise.all([
      runDirection(
        directory,
        "old-to-new",
        oldProteins,
        newProteins,
        "old-to-new",
      ),
      runDirection(
        directory,
        "new-to-old",
        newProteins,
        oldProteins,
        "new-to-old",
      ),
    ]);
    const directional = new Map<string, DirectionalPair[]>();
    for (const [key, result] of oldToNew) directional.set(key, [result]);
    for (const [key, result] of newToOld) {
      const entries = directional.get(key);
      if (entries) entries.push(result);
      else directional.set(key, [result]);
    }

    const missingSharedPairs = [...sharedPairs.entries()].filter(
      ([key]) => !directional.has(key),
    );
    await mapWithConcurrency(
      missingSharedPairs,
      4,
      async ([key, pair], index) => {
        const result = await runPairwise(
          directory,
          index,
          pair.oldProtein,
          pair.newProtein,
        );
        if (result) directional.set(key, [result]);
      },
    );

    const oldById = new Map(
      oldProteins.map((protein) => [protein.id, protein]),
    );
    const newById = new Map(
      newProteins.map((protein) => [protein.id, protein]),
    );
    const pairs = new Map<string, BlastPairMatch>();
    for (const [key, results] of directional) {
      const preferred =
        results.find((result) => result.direction === "old-to-new") ??
        results.find((result) => result.direction === "new-to-old") ??
        results[0];
      const oldProtein = oldById.get(preferred.oldProteinId);
      const newProtein = newById.get(preferred.newProteinId);
      if (!oldProtein || !newProtein) continue;
      const metrics = aggregateHsps(
        preferred.hsps,
        oldProtein.length,
        newProtein.length,
        preferred.direction,
      );
      if (!metrics) continue;
      const basis = new Set<CandidateBasis>();
      if (oldToNew.has(key)) basis.add("blast-old-to-new");
      if (newToOld.has(key)) basis.add("blast-new-to-old");
      if (sharedPairs.has(key)) basis.add("shared-peptide");
      pairs.set(key, {
        key,
        oldProteinId: oldProtein.id,
        newProteinId: newProtein.id,
        basis,
        metrics,
      });
    }
    return {
      engine: {
        name: "NCBI BLAST+",
        version: stdout
          .split("\n")[0]
          ?.replace(/^blastp:\s*/, "")
          .trim(),
        message:
          "Candidate pairs were searched in both directions with all BLAST HSPs retained; pair metrics use a deterministic non-overlapping HSP chain.",
        parameters: blastParameters,
      },
      pairs,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function runSensitivePairAlignment(
  oldProtein: ProteinGroup,
  newProtein: ProteinGroup,
): Promise<{ metrics: PairMetrics; engineVersion?: string }> {
  const directory = await mkdtemp(join(tmpdir(), "hcp-crosswalk-rescue-"));
  try {
    const oldPath = join(directory, "old.fasta");
    const newPath = join(directory, "new.fasta");
    const outputPath = join(directory, "sensitive.tsv");
    await Promise.all([
      writeFile(oldPath, fasta([oldProtein], "q"), "utf8"),
      writeFile(newPath, fasta([newProtein], "t"), "utf8"),
    ]);
    const { stdout } = await run(executable("blastp"), ["-version"]);
    await run(executable("blastp"), [
      "-query",
      oldPath,
      "-subject",
      newPath,
      "-task",
      sensitiveBlastParameters.task,
      "-matrix",
      sensitiveBlastParameters.matrix,
      "-word_size",
      String(sensitiveBlastParameters.wordSize),
      "-gapopen",
      String(sensitiveBlastParameters.gapOpen),
      "-gapextend",
      String(sensitiveBlastParameters.gapExtend),
      "-seg",
      sensitiveBlastParameters.seg,
      "-comp_based_stats",
      String(sensitiveBlastParameters.compositionBasedStatistics),
      "-evalue",
      String(sensitiveBlastParameters.eValue),
      "-use_sw_tback",
      "-outfmt",
      outfmt,
      "-out",
      outputPath,
    ]);
    const pair = parseBlastHsps(
      await readFile(outputPath, "utf8"),
      [oldProtein],
      [newProtein],
      "pairwise",
    ).get(pairKey(oldProtein.id, newProtein.id));
    const metrics = pair
      ? aggregateHsps(
          pair.hsps,
          oldProtein.length,
          newProtein.length,
          "pairwise",
        )
      : undefined;
    if (!metrics) {
      throw new Error(
        "Sensitive BLAST did not find an alignment for this protein pair.",
      );
    }
    return {
      metrics,
      engineVersion: stdout
        .split("\n")[0]
        ?.replace(/^blastp:\s*/, "")
        .trim(),
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
