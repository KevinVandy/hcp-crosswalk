import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type {
  ComparisonProject,
  DatabaseSide,
  ProteinGroup,
} from "../shared/domain";
import { projectDatabaseLabels } from "../shared/database-labels";
import { effectiveDatabases } from "../shared/exclusions";
import type {
  FastaExplorerAlignment,
  FastaExplorerEntry,
  UniqueInvestigationGroup,
  UniqueInvestigationHit,
  UniqueInvestigationMember,
  UniqueInvestigationTargetStatus,
  UniqueProteinInvestigationProgress,
  UniqueProteinInvestigationResult,
} from "../shared/ipc";
import { alignmentQualityWarnings } from "../shared/alignment-quality";
import { buildFullLengthBlastAlignment } from "../shared/refined-alignment";
import { summarizeAlignmentStrings } from "../shared/alignment-quality";
import { initializeProjectReconciliation } from "../shared/reconciliation";
import {
  runSensitivePairAlignment,
  sensitiveBlastParameters,
} from "../worker/blast";
import {
  type FastaProtein,
  type ParsedFasta,
  parseFasta,
  sha256,
} from "../worker/proteinpilot";

type Progress = (progress: UniqueProteinInvestigationProgress) => void;

type SourceMember = {
  proteinGroup: ProteinGroup;
  fastaProtein: FastaProtein;
  detectedPeptides: string[];
};

type InvestigationSession = {
  result: UniqueProteinInvestigationResult;
  sourceSide: DatabaseSide;
  targetSide: DatabaseSide;
  source: ParsedFasta;
  target: ParsedFasta;
  sourceMembers: Map<string, SourceMember>;
  includedTargets: Map<string, ProteinGroup>;
};

const sessions = new Map<string, InvestigationSession>();

const batchBlastParameters = {
  task: "blastp",
  eValue: 10,
  maxTargetSequences: 5,
  maxHsps: 1,
} as const;

function representativeAccession(protein: ProteinGroup) {
  const value =
    protein.sourceGrouping?.representativeAccession ??
    protein.accessions[0] ??
    protein.id;
  return value.split(/\s*(?:;|\/)\s*/, 1)[0]?.trim() || value;
}

function blastExecutable(
  directory: string | undefined,
  name: "blastp" | "makeblastdb",
) {
  const file = process.platform === "win32" ? `${name}.exe` : name;
  return directory ? path.join(directory, file) : file;
}

function run(command: string, args: string[], signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Unique-protein investigation was cancelled."));
      return;
    }
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", abort);
      callback();
    };
    const abort = () => {
      child.kill();
      finish(() =>
        reject(new Error("Unique-protein investigation was cancelled.")),
      );
    };
    signal?.addEventListener("abort", abort, { once: true });
    child.stderr
      .setEncoding("utf8")
      .on("data", (chunk: string) => (stderr += chunk));
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) =>
      finish(() =>
        code === 0
          ? resolve()
          : reject(
              new Error(`BLAST exited with code ${code}: ${stderr.trim()}`),
            ),
      ),
    );
  });
}

function accessionMap(proteins: ProteinGroup[]) {
  const result = new Map<string, ProteinGroup>();
  for (const protein of proteins) {
    for (const accession of protein.accessions) result.set(accession, protein);
  }
  return result;
}

function targetStatus(
  accession: string,
  included: Map<string, ProteinGroup>,
  original: Map<string, ProteinGroup>,
): UniqueInvestigationTargetStatus {
  if (included.has(accession)) return "included-detected";
  if (original.has(accession)) return "excluded-or-below-minimum";
  return "not-detected";
}

function interpretation(
  hit: {
    targetStatus: UniqueInvestigationTargetStatus;
    identity: number;
    queryCoverage: number;
    mappedDetectedPeptides: number;
    conservedDetectedPeptides: number;
  },
  sourceLabel: string,
  targetLabel: string,
) {
  if (hit.targetStatus === "included-detected")
    return `${targetLabel} homolog was detected; inspect why no equivalence mapping was accepted.`;
  if (hit.targetStatus === "excluded-or-below-minimum")
    return `${targetLabel} homolog occurred in that search but is currently excluded or below the protein minimum.`;
  const strong = hit.identity >= 80 && hit.queryCoverage >= 80;
  const allConserved =
    hit.mappedDetectedPeptides > 0 &&
    hit.conservedDetectedPeptides === hit.mappedDetectedPeptides;
  if (strong && allConserved)
    return `Strong undetected ${targetLabel} homolog; all mapped ${sourceLabel} detected peptides are conserved.`;
  if (strong)
    return `Strong ${targetLabel} homolog was not detected in that search.`;
  if (allConserved)
    return `Partial or distant ${targetLabel} match; all mapped ${sourceLabel} detected peptides are conserved.`;
  return `Partial or distant ${targetLabel} match; inspect alignment and peptide locations.`;
}

function fastaEntry(
  protein: FastaProtein,
  side: "old" | "new",
  detectedPeptides: string[],
  detected: boolean,
): FastaExplorerEntry {
  return {
    side,
    accession: protein.accession,
    identifier: protein.identifier,
    name: protein.name,
    description: protein.description,
    organismId: protein.organismId,
    length: protein.sequence.length,
    detected,
    detectedPeptides,
  };
}

function asProteinGroup(protein: FastaProtein, side: "old" | "new") {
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
  } satisfies ProteinGroup;
}

function verifyHash(
  actual: string,
  expected: string | undefined,
  label: string,
) {
  if (expected && actual !== expected)
    throw new Error(
      `The selected ${label} FASTA does not match the SHA-256 hash stored with this project. Select the exact FASTA used to create the project.`,
    );
}

export async function runUniqueProteinInvestigation(input: {
  project: ComparisonProject;
  sourceSide: DatabaseSide;
  sourceFastaPath: string;
  targetFastaPath: string;
  blastBinDirectory?: string;
  signal?: AbortSignal;
  onProgress?: Progress;
}): Promise<UniqueProteinInvestigationResult> {
  const progress = input.onProgress ?? (() => undefined);
  const labels = projectDatabaseLabels(input.project);
  const sourceSide = input.sourceSide;
  const targetSide: DatabaseSide = sourceSide === "old" ? "new" : "old";
  const sourceLabel = labels[sourceSide];
  const targetLabel = labels[targetSide];
  progress({
    stage: "validating",
    message: `Reading and validating the ${sourceLabel} and ${targetLabel} FASTA files…`,
  });
  const [sourceBuffer, targetBuffer] = await Promise.all([
    readFile(input.sourceFastaPath),
    readFile(input.targetFastaPath),
  ]);
  const sourceHash = sha256(sourceBuffer);
  const targetHash = sha256(targetBuffer);
  verifyHash(
    sourceHash,
    sourceSide === "old"
      ? input.project.normalization?.oldFastaSha256
      : input.project.normalization?.newFastaSha256,
    sourceLabel,
  );
  verifyHash(
    targetHash,
    targetSide === "old"
      ? input.project.normalization?.oldFastaSha256
      : input.project.normalization?.newFastaSha256,
    targetLabel,
  );
  const source = parseFasta(sourceBuffer);
  const target = parseFasta(targetBuffer);
  const effective = effectiveDatabases(input.project);
  const initialized = initializeProjectReconciliation(input.project);
  const uniqueIds = new Set(
    initialized
      .reconciliation!.proteins.filter(
        (protein) =>
          protein.side === sourceSide && protein.outcome === "unique",
      )
      .map((protein) => protein.proteinId),
  );
  const sourceDatabase =
    sourceSide === "old" ? effective.oldDatabase : effective.newDatabase;
  const targetDatabase =
    targetSide === "old" ? effective.oldDatabase : effective.newDatabase;
  const originalTargetDatabase =
    targetSide === "old"
      ? input.project.oldDatabase
      : input.project.newDatabase;
  const uniqueProteins = sourceDatabase.proteins.filter((protein) =>
    uniqueIds.has(protein.id),
  );
  if (!uniqueProteins.length)
    throw new Error(
      `There are no current ${sourceLabel} unique protein groups.`,
    );

  const sourceMembers = new Map<string, SourceMember>();
  const queryRecords: Array<{
    id: string;
    groupId: string;
    member: SourceMember;
  }> = [];
  const missingByGroup = new Map<string, string[]>();
  for (const protein of uniqueProteins) {
    for (const accession of protein.accessions) {
      const fastaProtein = source.proteins.get(accession);
      if (!fastaProtein) {
        const missing = missingByGroup.get(protein.id) ?? [];
        missing.push(accession);
        missingByGroup.set(protein.id, missing);
        continue;
      }
      const detectedPeptides = [
        ...new Set(
          protein.peptides
            .map((peptide) => peptide.sequence)
            .filter((peptide) => fastaProtein.sequence.includes(peptide)),
        ),
      ];
      const member = { proteinGroup: protein, fastaProtein, detectedPeptides };
      sourceMembers.set(accession, member);
      queryRecords.push({
        id: `q${queryRecords.length}`,
        groupId: protein.id,
        member,
      });
    }
    if (
      !protein.accessions.some((accession) => source.proteins.has(accession))
    ) {
      const fallbackAccession = representativeAccession(protein);
      const fallback: FastaProtein = {
        accession: fallbackAccession,
        header: fallbackAccession,
        identifier: fallbackAccession,
        name: protein.names[0] ?? protein.preferredNames[0] ?? "",
        description: protein.descriptions[0] ?? "",
        preferredName: protein.preferredNames[0] ?? "",
        sequence: protein.sequence,
      };
      const member = {
        proteinGroup: protein,
        fastaProtein: fallback,
        detectedPeptides: [
          ...new Set(protein.peptides.map((peptide) => peptide.sequence)),
        ],
      };
      sourceMembers.set(fallbackAccession, member);
      queryRecords.push({
        id: `q${queryRecords.length}`,
        groupId: protein.id,
        member,
      });
    }
  }
  const targets = [...target.proteins.values()];
  const includedTargets = accessionMap(targetDatabase.proteins);
  const originalTargets = accessionMap(originalTargetDatabase.proteins);
  const queryById = new Map(queryRecords.map((record) => [record.id, record]));
  const targetById = new Map(
    targets.map((protein, index) => [`t${index}`, protein]),
  );
  const hitsByQuery = new Map<string, UniqueInvestigationHit[]>();
  const directory = await mkdtemp(
    path.join(tmpdir(), "hcp-crosswalk-unique-investigation-"),
  );
  try {
    const queryPath = path.join(directory, `${sourceSide}-unique.fasta`);
    const targetPath = path.join(directory, `${targetSide}-complete.fasta`);
    const databasePath = path.join(directory, `${targetSide}-complete-db`);
    const outputPath = path.join(directory, "matches.tsv");
    await Promise.all([
      writeFile(
        queryPath,
        queryRecords
          .map(
            (record) => `>${record.id}\n${record.member.fastaProtein.sequence}`,
          )
          .join("\n") + "\n",
        "utf8",
      ),
      writeFile(
        targetPath,
        targets
          .map((protein, index) => `>t${index}\n${protein.sequence}`)
          .join("\n") + "\n",
        "utf8",
      ),
    ]);
    progress({
      stage: "database",
      message: `Building one BLAST database from ${targets.length.toLocaleString()} ${targetLabel} FASTA entries…`,
    });
    await run(
      blastExecutable(input.blastBinDirectory, "makeblastdb"),
      ["-in", targetPath, "-dbtype", "prot", "-out", databasePath],
      input.signal,
    );
    progress({
      stage: "searching",
      message: `Searching ${queryRecords.length.toLocaleString()} ${sourceLabel} protein-group members against the complete ${targetLabel} FASTA…`,
    });
    await run(
      blastExecutable(input.blastBinDirectory, "blastp"),
      [
        "-query",
        queryPath,
        "-db",
        databasePath,
        "-task",
        batchBlastParameters.task,
        "-evalue",
        String(batchBlastParameters.eValue),
        "-max_target_seqs",
        String(batchBlastParameters.maxTargetSequences),
        "-max_hsps",
        String(batchBlastParameters.maxHsps),
        "-num_threads",
        "4",
        "-outfmt",
        "6 qseqid sseqid pident qcovs length qlen slen evalue bitscore",
        "-out",
        outputPath,
      ],
      input.signal,
    );
    progress({
      stage: "summarizing",
      message: "Summarizing matches and detected-peptide conservation…",
    });
    const output = await readFile(outputPath, "utf8");
    for (const line of output.trim().split(/\r?\n/)) {
      if (!line) continue;
      const fields = line.split("\t");
      const query = queryById.get(fields[0] ?? "");
      const targetProtein = targetById.get(fields[1] ?? "");
      if (!query || !targetProtein) continue;
      const entries = hitsByQuery.get(query.id) ?? [];
      if (
        entries.some(
          (entry) => entry.targetAccession === targetProtein.accession,
        )
      )
        continue;
      const mapped = query.member.detectedPeptides;
      const conserved = mapped.filter((peptide) =>
        targetProtein.sequence.includes(peptide),
      ).length;
      const status = targetStatus(
        targetProtein.accession,
        includedTargets,
        originalTargets,
      );
      const includedGroup = includedTargets.get(targetProtein.accession);
      const alignedLength = Number(fields[4]);
      const targetLength = Number(fields[6]);
      const hit: UniqueInvestigationHit = {
        queryAccession: query.member.fastaProtein.accession,
        targetAccession: targetProtein.accession,
        targetIdentifier: targetProtein.identifier,
        targetName: targetProtein.name,
        targetDescription: targetProtein.description,
        targetLength: targetProtein.sequence.length,
        targetStatus: status,
        targetProteinGroupAccessions: includedGroup?.accessions ?? [],
        identity: Number(fields[2]),
        queryCoverage: Number(fields[3]),
        targetCoverage:
          targetLength > 0 ? (alignedLength / targetLength) * 100 : 0,
        eValue: Number(fields[7]),
        bitScore: Number(fields[8]),
        mappedDetectedPeptides: mapped.length,
        conservedDetectedPeptides: conserved,
        querySpecificDetectedPeptides: mapped.length - conserved,
        interpretation: "",
      };
      hit.interpretation = interpretation(hit, sourceLabel, targetLabel);
      entries.push(hit);
      entries.sort((left, right) => right.bitScore - left.bitScore);
      hitsByQuery.set(query.id, entries.slice(0, 5));
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }

  const membersByGroup = new Map<string, UniqueInvestigationMember[]>();
  for (const query of queryRecords) {
    const member: UniqueInvestigationMember = {
      accession: query.member.fastaProtein.accession,
      name: query.member.fastaProtein.name,
      length: query.member.fastaProtein.sequence.length,
      mappedDetectedPeptides: query.member.detectedPeptides,
      hits: hitsByQuery.get(query.id) ?? [],
    };
    const members = membersByGroup.get(query.groupId) ?? [];
    members.push(member);
    membersByGroup.set(query.groupId, members);
  }
  const groups: UniqueInvestigationGroup[] = uniqueProteins.map((protein) => {
    const members = membersByGroup.get(protein.id) ?? [];
    const bestHit = members
      .flatMap((member) => member.hits)
      .sort((left, right) => right.bitScore - left.bitScore)[0];
    return {
      proteinId: protein.id,
      representativeAccession: representativeAccession(protein),
      groupedAccessions: protein.accessions,
      proteinName:
        protein.preferredNames[0] ??
        protein.names[0] ??
        protein.descriptions[0] ??
        "No description",
      detectedPeptideCount: new Set(
        protein.peptides.map((peptide) => peptide.sequence),
      ).size,
      members,
      missingSourceAccessions: missingByGroup.get(protein.id) ?? [],
      bestHit,
    };
  });
  groups.sort((left, right) =>
    left.representativeAccession.localeCompare(
      right.representativeAccession,
      undefined,
      {
        numeric: true,
      },
    ),
  );
  const id = randomUUID();
  const result: UniqueProteinInvestigationResult = {
    id,
    sourceSide,
    targetKind: targetSide === "old" ? "project-old" : "project-new",
    sourceLabel,
    targetLabel,
    sourceFastaFileName: path.basename(input.sourceFastaPath),
    targetFastaFileName: path.basename(input.targetFastaPath),
    sourceFastaSha256: sourceHash,
    targetFastaSha256: targetHash,
    generatedAt: new Date().toISOString(),
    targetEntryCount: targets.length,
    uniqueGroupCount: groups.length,
    queriedMemberCount: queryRecords.length,
    parameters: batchBlastParameters,
    groups,
  };
  sessions.set(id, {
    result,
    sourceSide,
    targetSide,
    source,
    target,
    sourceMembers,
    includedTargets,
  });
  return result;
}

export async function alignUniqueProteinInvestigation(input: {
  investigationId: string;
  queryAccession: string;
  targetAccession: string;
  blastBinDirectory?: string;
}): Promise<FastaExplorerAlignment> {
  const session = sessions.get(input.investigationId);
  if (!session)
    throw new Error(
      "This unique-protein investigation session has expired. Run it again.",
    );
  const sourceMember = session.sourceMembers.get(input.queryAccession);
  const target = session.target.proteins.get(input.targetAccession);
  if (!sourceMember || !target)
    throw new Error("The selected investigation match could not be found.");
  if (input.blastBinDirectory)
    process.env.BLAST_BIN_DIR = input.blastBinDirectory;
  const aligned = await runSensitivePairAlignment(
    asProteinGroup(sourceMember.fastaProtein, "old"),
    asProteinGroup(target, "new"),
  );
  const fullLength = buildFullLengthBlastAlignment(
    sourceMember.fastaProtein.sequence,
    target.sequence,
    aligned.metrics.hsps.filter((hsp) =>
      aligned.metrics.selectedHspIds.includes(hsp.id),
    ),
  );
  const complete = summarizeAlignmentStrings(
    fullLength.oldAligned,
    fullLength.newAligned,
    sourceMember.fastaProtein.sequence.length,
    target.sequence.length,
  );
  const targetGroup = session.includedTargets.get(target.accession);
  const targetPeptides = targetGroup
    ? [...new Set(targetGroup.peptides.map((peptide) => peptide.sequence))]
    : [];
  return {
    left: fastaEntry(
      sourceMember.fastaProtein,
      session.sourceSide,
      sourceMember.detectedPeptides,
      true,
    ),
    right: fastaEntry(
      target,
      session.targetSide,
      targetPeptides,
      Boolean(targetGroup),
    ),
    identity: aligned.metrics.identity,
    positiveSimilarity: aligned.metrics.positiveSimilarity,
    leftCoverage: aligned.metrics.oldCoverage,
    rightCoverage: aligned.metrics.newCoverage,
    eValue: aligned.metrics.eValue,
    bitScore: aligned.metrics.bitScore,
    method: {
      name: "Sensitive pairwise BLAST",
      queryAccession: sourceMember.fastaProtein.accession,
      subjectAccession: target.accession,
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
      aligned.metrics,
      { ...complete, sharedPeptidesAligned: 0 },
      0,
    ),
    fullLength: {
      leftAligned: fullLength.oldAligned,
      rightAligned: fullLength.newAligned,
      warnings: fullLength.warnings,
    },
    hsps: aligned.metrics.hsps
      .filter((hsp) => aligned.metrics.selectedHspIds.includes(hsp.id))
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

export function closeUniqueProteinInvestigation(id: string) {
  sessions.delete(id);
}
