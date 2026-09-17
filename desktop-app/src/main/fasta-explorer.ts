import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { ComparisonProject, ProteinGroup } from "../shared/domain";
import type {
  FastaExplorerAlignment,
  FastaExplorerDetail,
  FastaExplorerEntry,
  FastaExplorerSearchResponse,
  FastaExplorerSearchField,
  FastaExplorerMatchMethod,
  FastaExplorerTermMode,
  FastaExplorerSession,
  FastaExplorerSide,
} from "../shared/ipc";
import {
  type FastaProtein,
  type ParsedFasta,
  parseFasta,
} from "../worker/proteinpilot";
import {
  runSensitivePairAlignment,
  sensitiveBlastParameters,
} from "../worker/blast";
import { buildFullLengthBlastAlignment } from "../shared/refined-alignment";
import {
  alignmentQualityWarnings,
  summarizeAlignmentStrings,
} from "../shared/alignment-quality";

type DetectedEvidence = Map<string, string[]>;
type InternalSession = {
  summary: FastaExplorerSession;
  old: ParsedFasta;
  new: ParsedFasta;
  detected: Record<FastaExplorerSide, DetectedEvidence>;
};

const sessions = new Map<string, InternalSession>();

function detectedEvidence(
  project: ComparisonProject | undefined,
  side: FastaExplorerSide,
) {
  const evidence: DetectedEvidence = new Map();
  if (!project) return evidence;
  const database = side === "old" ? project.oldDatabase : project.newDatabase;
  for (const protein of database.proteins) {
    const peptides = [
      ...new Set(protein.peptides.map((peptide) => peptide.sequence)),
    ];
    for (const accession of protein.accessions)
      evidence.set(accession, peptides);
  }
  return evidence;
}

function sideDatabase(session: InternalSession, side: FastaExplorerSide) {
  return side === "old" ? session.old : session.new;
}

function publicEntry(
  session: InternalSession,
  side: FastaExplorerSide,
  protein: FastaProtein,
): FastaExplorerEntry {
  const detectedPeptides = session.detected[side].get(protein.accession) ?? [];
  return {
    side,
    accession: protein.accession,
    identifier: protein.identifier,
    name: protein.name,
    description: protein.description,
    organismId: protein.organismId,
    length: protein.sequence.length,
    detected: detectedPeptides.length > 0,
    detectedPeptides,
  };
}

function requireSession(id: string) {
  const session = sessions.get(id);
  if (!session)
    throw new Error(
      "This FASTA Explorer session has expired. Reload the FASTA files.",
    );
  return session;
}

function requireProtein(
  session: InternalSession,
  side: FastaExplorerSide,
  accession: string,
) {
  const protein = sideDatabase(session, side).proteins.get(accession);
  if (!protein)
    throw new Error(
      `${accession} was not found in the ${side === "old" ? "Old" : "New"} FASTA.`,
    );
  return protein;
}

function asProteinGroup(
  protein: FastaProtein,
  side: FastaExplorerSide,
): ProteinGroup {
  return {
    id: `${side}:${protein.accession}`,
    side,
    sequence: protein.sequence,
    length: protein.sequence.length,
    accessions: [protein.accession],
    names: [protein.name],
    descriptions: [protein.description],
    preferredNames: [protein.preferredName],
    peptides: [],
    peptideCount: 0,
    totalArea: 0,
  };
}

export async function createFastaExplorerSession(input: {
  oldPath: string;
  newPath: string;
  project?: ComparisonProject;
  labels?: { old: string; new: string };
}): Promise<FastaExplorerSession> {
  const [oldBuffer, newBuffer] = await Promise.all([
    readFile(input.oldPath),
    readFile(input.newPath),
  ]);
  const [old, newest] = [parseFasta(oldBuffer), parseFasta(newBuffer)];
  const summary: FastaExplorerSession = {
    id: randomUUID(),
    oldFileName: path.basename(input.oldPath),
    newFileName: path.basename(input.newPath),
    oldEntries: old.proteins.size,
    newEntries: newest.proteins.size,
    oldWarnings: old.warnings,
    newWarnings: newest.warnings,
    projectConnected: Boolean(input.project),
    labels: input.labels ??
      input.project?.databaseLabels ?? { old: "Old", new: "New" },
  };
  sessions.set(summary.id, {
    summary,
    old,
    new: newest,
    detected: {
      old: detectedEvidence(input.project, "old"),
      new: detectedEvidence(input.project, "new"),
    },
  });
  return summary;
}

export function searchFastaExplorer(input: {
  sessionId: string;
  query: string;
  side: "old" | "new" | "both";
  field: FastaExplorerSearchField;
  method: FastaExplorerMatchMethod;
  termMode: FastaExplorerTermMode;
  offset?: number;
  limit?: number;
}): FastaExplorerSearchResponse {
  const session = requireSession(input.sessionId);
  const terms = input.query
    .split(/[\n,;]+/)
    .map((term) =>
      input.field === "sequence"
        ? term.replace(/\s+/g, "").toLocaleLowerCase()
        : term.trim().toLocaleLowerCase(),
    )
    .filter(Boolean);
  if (input.field === "sequence") {
    const invalid = terms.find((term) => !/^[a-z]+$/i.test(term));
    if (invalid)
      throw new Error(
        "Sequence searches may contain amino-acid letters only. Wildcards are reserved for a later update.",
      );
  }
  const sides: FastaExplorerSide[] =
    input.side === "both" ? ["old", "new"] : [input.side];
  const matches: FastaExplorerEntry[] = [];
  const matchesValue = (value: string, term: string) => {
    const normalized = value.toLocaleLowerCase();
    if (input.method === "exact") return normalized === term;
    if (input.method === "starts-with") return normalized.startsWith(term);
    return normalized.includes(term);
  };
  for (const side of sides) {
    for (const protein of sideDatabase(session, side).proteins.values()) {
      const values: Record<FastaExplorerSearchField, string[]> = {
        "all-text": [
          protein.accession,
          protein.identifier,
          protein.name,
          protein.header,
        ],
        accession: [protein.accession],
        identifier: [protein.identifier],
        name: [protein.name],
        header: [protein.header],
        sequence: [protein.sequence],
      };
      const termMatches = (term: string) =>
        values[input.field].some((value) => matchesValue(value, term));
      const matched =
        terms.length === 0 ||
        (input.termMode === "all"
          ? terms.every(termMatches)
          : terms.some(termMatches));
      if (matched) matches.push(publicEntry(session, side, protein));
    }
  }
  matches.sort(
    (left, right) =>
      left.accession.localeCompare(right.accession) ||
      left.side.localeCompare(right.side),
  );
  const offset = Math.max(0, input.offset ?? 0);
  const limit = Math.max(1, Math.min(200, input.limit ?? 100));
  return {
    total: matches.length,
    offset,
    entries: matches.slice(offset, offset + limit),
  };
}

export function getFastaExplorerDetails(input: {
  sessionId: string;
  entries: Array<{ side: FastaExplorerSide; accession: string }>;
}): FastaExplorerDetail[] {
  const session = requireSession(input.sessionId);
  if (input.entries.length > 200)
    throw new Error("Copy or inspect no more than 200 FASTA entries at once.");
  return input.entries.map((entry) => {
    const protein = requireProtein(session, entry.side, entry.accession);
    return {
      ...publicEntry(session, entry.side, protein),
      header: protein.header,
      sequence: protein.sequence,
      fasta: `>${protein.header}\n${protein.sequence}\n`,
    };
  });
}

export async function alignFastaExplorer(input: {
  sessionId: string;
  left: { side: FastaExplorerSide; accession: string };
  right: { side: FastaExplorerSide; accession: string };
  blastBinDirectory?: string;
}): Promise<FastaExplorerAlignment> {
  const session = requireSession(input.sessionId);
  const left = requireProtein(session, input.left.side, input.left.accession);
  const right = requireProtein(
    session,
    input.right.side,
    input.right.accession,
  );
  if (input.blastBinDirectory)
    process.env.BLAST_BIN_DIR = input.blastBinDirectory;
  const result = await runSensitivePairAlignment(
    asProteinGroup(left, "old"),
    asProteinGroup(right, "new"),
  );
  const fullLength = buildFullLengthBlastAlignment(
    left.sequence,
    right.sequence,
    result.metrics.hsps.filter((hsp) =>
      result.metrics.selectedHspIds.includes(hsp.id),
    ),
  );
  const complete = summarizeAlignmentStrings(
    fullLength.oldAligned,
    fullLength.newAligned,
    left.sequence.length,
    right.sequence.length,
  );
  const completeWithPeptides = {
    ...complete,
    sharedPeptidesAligned: 0,
  };
  return {
    left: publicEntry(session, input.left.side, left),
    right: publicEntry(session, input.right.side, right),
    identity: result.metrics.identity,
    positiveSimilarity: result.metrics.positiveSimilarity,
    leftCoverage: result.metrics.oldCoverage,
    rightCoverage: result.metrics.newCoverage,
    eValue: result.metrics.eValue,
    bitScore: result.metrics.bitScore,
    method: {
      name: "Sensitive pairwise BLAST",
      queryAccession: left.accession,
      subjectAccession: right.accession,
      parameters: sensitiveBlastParameters,
    },
    completeStatistics: {
      identity: complete.identity,
      leftCoverage: complete.oldCoverage,
      rightCoverage: complete.newCoverage,
      alignedResidues: complete.alignedResidues,
      gaps: complete.gaps,
    },
    qualityWarnings: alignmentQualityWarnings(
      result.metrics,
      completeWithPeptides,
      0,
    ),
    fullLength: {
      leftAligned: fullLength.oldAligned,
      rightAligned: fullLength.newAligned,
      warnings: fullLength.warnings,
    },
    hsps: result.metrics.hsps
      .filter((hsp) => result.metrics.selectedHspIds.includes(hsp.id))
      .map((hsp) => ({
        leftStart: hsp.oldStart,
        leftEnd: hsp.oldEnd,
        rightStart: hsp.newStart,
        rightEnd: hsp.newEnd,
        leftAligned: hsp.oldAligned,
        rightAligned: hsp.newAligned,
      })),
  };
}

function run(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk: string) => (stderr += chunk));
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`BLAST exited with code ${code}: ${stderr.trim()}`)),
    );
  });
}

function blastExecutable(
  directory: string | undefined,
  name: "blastp" | "makeblastdb",
) {
  const file = process.platform === "win32" ? `${name}.exe` : name;
  return directory ? path.join(directory, file) : file;
}

export async function findFastaSimilar(input: {
  sessionId: string;
  query: { side: FastaExplorerSide; accession: string };
  targetSide: FastaExplorerSide;
  limit?: number;
  blastBinDirectory?: string;
}): Promise<FastaExplorerEntry[]> {
  const session = requireSession(input.sessionId);
  const query = requireProtein(
    session,
    input.query.side,
    input.query.accession,
  );
  const targets = [
    ...sideDatabase(session, input.targetSide).proteins.values(),
  ];
  const directory = await mkdtemp(
    path.join(tmpdir(), "hcp-crosswalk-fasta-explorer-"),
  );
  try {
    const queryPath = path.join(directory, "query.fasta");
    const targetPath = path.join(directory, "targets.fasta");
    const databasePath = path.join(directory, "targets-db");
    const outputPath = path.join(directory, "matches.tsv");
    await Promise.all([
      writeFile(queryPath, `>q0\n${query.sequence}\n`, "utf8"),
      writeFile(
        targetPath,
        targets
          .map((protein, index) => `>t${index}\n${protein.sequence}`)
          .join("\n") + "\n",
        "utf8",
      ),
    ]);
    await run(blastExecutable(input.blastBinDirectory, "makeblastdb"), [
      "-in",
      targetPath,
      "-dbtype",
      "prot",
      "-out",
      databasePath,
    ]);
    const limit = Math.max(1, Math.min(100, input.limit ?? 25));
    await run(blastExecutable(input.blastBinDirectory, "blastp"), [
      "-query",
      queryPath,
      "-db",
      databasePath,
      "-task",
      "blastp",
      "-evalue",
      "10",
      "-max_target_seqs",
      String(limit),
      "-num_threads",
      "1",
      "-outfmt",
      "6 sseqid pident qcovs evalue bitscore",
      "-out",
      outputPath,
    ]);
    const output = await readFile(outputPath, "utf8");
    const seen = new Set<number>();
    const results: FastaExplorerEntry[] = [];
    for (const line of output.trim().split(/\r?\n/)) {
      const fields = line.split("\t");
      const index = Number(fields[0]?.slice(1));
      if (!Number.isInteger(index) || seen.has(index) || !targets[index])
        continue;
      seen.add(index);
      results.push({
        ...publicEntry(session, input.targetSide, targets[index]),
        similarity: {
          identity: Number(fields[1]),
          queryCoverage: Number(fields[2]),
          eValue: Number(fields[3]),
          bitScore: Number(fields[4]),
        },
      });
      if (results.length >= limit) break;
    }
    return results;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function closeFastaExplorerSession(id: string) {
  sessions.delete(id);
}
