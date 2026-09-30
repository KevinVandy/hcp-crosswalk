import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { ComparisonProject, ProteinGroup } from "../shared/domain";
import { sha256 } from "../worker/proteinpilot";
import {
  alignUniqueProteinReference,
  alignUniqueProteinInvestigation,
  closeUniqueProteinInvestigation,
  residueIntervalCoverage,
  runUniqueProteinInvestigation,
  searchUniqueProteinReference,
} from "./unique-protein-investigation";

const temporaryDirectories: string[] = [];

describe("residueIntervalCoverage", () => {
  it("uses residue coordinates and never reports more than 100 percent", () => {
    expect(residueIntervalCoverage(1, 300, 299)).toBe(100);
    expect(residueIntervalCoverage(51, 100, 200)).toBe(25);
    expect(residueIntervalCoverage(100, 51, 200)).toBe(25);
    expect(residueIntervalCoverage(1, 10, 0)).toBe(0);
  });
});

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function protein(
  side: "old" | "new",
  id: string,
  accession: string,
  sequence: string,
  peptides: string[],
): ProteinGroup {
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [accession],
    names: [`${accession} protein`],
    descriptions: [`${accession} protein`],
    preferredNames: [`${accession}_GENE`],
    peptides: peptides.map((peptide, index) => ({
      key: `${peptide}:${index}`,
      sequence: peptide,
      modifiedSequence: peptide,
      start: sequence.indexOf(peptide) + 1,
      end: sequence.indexOf(peptide) + peptide.length,
      totalArea: 100,
      proteotypic: true,
    })),
    peptideCount: peptides.length,
    totalArea: peptides.length * 100,
    sourceGrouping: {
      origin: "search-engine",
      sourceFormat: "proteinpilot",
      representativeAccession: accession,
    },
  };
}

async function fixture() {
  const directory = await mkdtemp(
    path.join(tmpdir(), "unique-investigation-test-"),
  );
  temporaryDirectories.push(directory);
  const sourcePath = path.join(directory, "new.fasta");
  const targetPath = path.join(directory, "old.fasta");
  const referencePath = path.join(directory, "mouse-refseq.fasta");
  const sourceText =
    ">sp|NEW1|NEW1_CRIGR New unique protein OS=Cricetulus griseus OX=10029\nMPEPTIDEKAAAAAA\n>sp|NEW_UNDETECTED|NEW_UNDETECTED_CRIGR Undetected reverse homolog OS=Cricetulus griseus OX=10029\nMSEQUENCEKTTTTT\n";
  const targetText =
    ">sp|OLD_UNDETECTED|OLD_UNDETECTED_CRIGR Undetected homolog OS=Cricetulus griseus OX=10029\nMPEPTIDEKAAAAAA\n>sp|OLD_DETECTED|OLD_DETECTED_CRIGR Detected protein OS=Cricetulus griseus OX=10029\nMSEQUENCEKTTTTT\n";
  const referenceText =
    ">ref|MOUSE_REF_1| Mouse reference homolog OS=Mus musculus OX=10090\nMPEPTIDEKAAAAAA\n>ref|MOUSE_REF_2| Mouse second homolog OS=Mus musculus OX=10090\nMSEQUENCEKTTTTT\n";
  await Promise.all([
    writeFile(sourcePath, sourceText, "utf8"),
    writeFile(targetPath, targetText, "utf8"),
    writeFile(referencePath, referenceText, "utf8"),
  ]);
  const newProtein = protein("new", "new-group", "NEW1", "MPEPTIDEKAAAAAA", [
    "PEPTIDE",
  ]);
  const oldProtein = protein(
    "old",
    "old-group",
    "OLD_DETECTED",
    "MSEQUENCEKTTTTT",
    ["SEQUENCE"],
  );
  const project = {
    version: 2,
    createdAt: "2026-09-21T00:00:00.000Z",
    databaseLabels: { old: "Old DB", new: "New DB" },
    oldDatabase: { summary: { fileName: "old.txt" }, proteins: [oldProtein] },
    newDatabase: { summary: { fileName: "new.txt" }, proteins: [newProtein] },
    rows: [],
    normalization: {
      oldFastaSha256: sha256(Buffer.from(targetText)),
      newFastaSha256: sha256(Buffer.from(sourceText)),
    },
  } as unknown as ComparisonProject;
  return {
    sourceSide: "new" as const,
    sourceFastaPath: sourcePath,
    targetFastaPath: targetPath,
    referencePath,
    project,
  };
}

describe("unique-protein investigation", () => {
  it("rejects a FASTA that does not match project provenance", async () => {
    const input = await fixture();
    input.project.normalization!.newFastaSha256 = "incorrect";
    await expect(runUniqueProteinInvestigation(input)).rejects.toThrow(
      /does not match the SHA-256 hash/,
    );
  });

  const blastDirectory = path.join(
    process.cwd(),
    "resources",
    "blast",
    "win32-x64",
    "bin",
  );

  it.skipIf(!existsSync(path.join(blastDirectory, "blastp.exe")))(
    "batch-searches undetected Old FASTA proteins and maps New peptides",
    async () => {
      const input = await fixture();
      const result = await runUniqueProteinInvestigation({
        ...input,
        blastBinDirectory: blastDirectory,
      });
      expect(result.uniqueGroupCount).toBe(1);
      expect(result.queriedMemberCount).toBe(1);
      expect(result.groups[0]?.bestHit).toMatchObject({
        queryAccession: "NEW1",
        targetAccession: "OLD_UNDETECTED",
        targetStatus: "not-detected",
        mappedDetectedPeptides: 1,
        conservedDetectedPeptides: 1,
      });
      expect(result.groups[0]?.proteinName).toBe("New unique protein");
      closeUniqueProteinInvestigation(result.id);
    },
    30_000,
  );

  it.skipIf(!existsSync(path.join(blastDirectory, "blastp.exe")))(
    "batch-searches Database A unique proteins against undetected Database B FASTA proteins",
    async () => {
      const input = await fixture();
      const result = await runUniqueProteinInvestigation({
        ...input,
        sourceSide: "old",
        sourceFastaPath: input.targetFastaPath,
        targetFastaPath: input.sourceFastaPath,
        blastBinDirectory: blastDirectory,
      });
      expect(result.sourceSide).toBe("old");
      expect(result.targetKind).toBe("project-new");
      expect(result.uniqueGroupCount).toBe(1);
      expect(result.groups[0]?.proteinName).toBe("Detected protein");
      expect(result.groups[0]?.bestHit).toMatchObject({
        queryAccession: "OLD_DETECTED",
        targetAccession: "NEW_UNDETECTED",
        targetStatus: "not-detected",
        mappedDetectedPeptides: 1,
        conservedDetectedPeptides: 1,
      });
      const alignment = await alignUniqueProteinInvestigation({
        investigationId: result.id,
        queryAccession: "OLD_DETECTED",
        targetAccession: "NEW_UNDETECTED",
        blastBinDirectory: blastDirectory,
      });
      expect(alignment.left).toMatchObject({
        side: "old",
        accession: "OLD_DETECTED",
        detectedPeptides: ["SEQUENCE"],
      });
      expect(alignment.right).toMatchObject({
        side: "new",
        accession: "NEW_UNDETECTED",
        detected: false,
      });
      closeUniqueProteinInvestigation(result.id);
    },
    30_000,
  );

  it.skipIf(!existsSync(path.join(blastDirectory, "blastp.exe")))(
    "searches either displayed protein against an optional reference FASTA",
    async () => {
      const input = await fixture();
      const investigation = await runUniqueProteinInvestigation({
        ...input,
        blastBinDirectory: blastDirectory,
      });
      const best = investigation.groups[0]!.bestHit!;
      const reference = await searchUniqueProteinReference({
        investigationId: investigation.id,
        referenceFastaPath: input.referencePath,
        queries: [
          { origin: "source", accession: best.queryAccession },
          { origin: "target", accession: best.targetAccession },
        ],
        blastBinDirectory: blastDirectory,
      });
      expect(reference.referenceFileName).toBe("mouse-refseq.fasta");
      expect(reference.queries).toHaveLength(2);
      expect(reference.queries[0]?.hits[0]).toMatchObject({
        queryAccession: "NEW1",
        referenceAccession: "MOUSE_REF_1",
      });
      const alignment = await alignUniqueProteinReference({
        investigationId: investigation.id,
        referenceSearchId: reference.id,
        queryOrigin: "source",
        queryAccession: "NEW1",
        referenceAccession: "MOUSE_REF_1",
        blastBinDirectory: blastDirectory,
      });
      expect(alignment.left).toMatchObject({
        accession: "NEW1",
        detectedPeptides: ["PEPTIDE"],
      });
      expect(alignment.right).toMatchObject({
        accession: "MOUSE_REF_1",
        detected: false,
      });
      closeUniqueProteinInvestigation(investigation.id);
    },
    30_000,
  );
});
