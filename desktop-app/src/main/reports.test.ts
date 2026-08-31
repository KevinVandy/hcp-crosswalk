import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import { afterEach, describe, expect, it } from "vitest";

import { writeComparisonWorkbook } from "./reports";
import {
  balancedSettings,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
} from "../shared/domain";
import type {
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  ParsedDatabase,
  PeptideEvidence,
  ProteinGroup,
} from "../shared/domain";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function peptide(
  sequence: string,
  area: number,
  proteotypic = true,
): PeptideEvidence {
  return {
    key: `${sequence}:1-${sequence.length}`,
    sequence,
    modifiedSequence: sequence,
    start: 1,
    end: sequence.length,
    totalArea: area,
    proteotypic,
  };
}

function protein(
  side: DatabaseSide,
  accession: string,
  sequence: string,
  peptides: PeptideEvidence[],
): ProteinGroup {
  return {
    id: `${side}:${accession}`,
    side,
    sequence,
    length: sequence.length,
    accessions: [accession],
    names: [`${accession} protein`],
    descriptions: [`${accession} description`],
    preferredNames: [accession],
    peptides,
    peptideCount: peptides.length,
    uniquePeptideCount: peptides.length,
    top3Sum: peptides
      .map((entry) => entry.totalArea)
      .sort((left, right) => right - left)
      .slice(0, 3)
      .reduce((sum, area) => sum + area, 0),
    totalArea: peptides.reduce((sum, entry) => sum + entry.totalArea, 0),
  };
}

function database(
  side: DatabaseSide,
  proteins: ProteinGroup[],
): ParsedDatabase {
  return {
    side,
    proteins,
    summary: {
      fileName: `${side}.xlsx`,
      sheetName: "Results",
      rowsRead: proteins.length * 4,
      identifiedRows: proteins.length * 3,
      proteinsBeforeFilter: proteins.length,
      proteinsAfterFilter: proteins.length,
      sequenceGroups: proteins.length,
      warnings: [],
    },
  };
}

function row(
  id: string,
  oldProtein: ProteinGroup | undefined,
  newProtein: ProteinGroup | undefined,
  exact = false,
): ComparisonRow {
  return {
    id,
    oldProtein,
    newProtein,
    candidateBasis: oldProtein && newProtein ? ["shared-peptide"] : [],
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact,
    sequencePass: exact,
    sharedPeptidePass: Boolean(oldProtein && newProtein),
    mappablePass: Boolean(oldProtein && newProtein),
    classification: exact ? "exact" : "unique",
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
}

function project(): ComparisonProject {
  const sharedA = peptide("ABC", 100);
  const sharedB = peptide("DEF", 200);
  const oldOne = protein("old", "OLD-1", "ABCDEFGHI", [sharedA, sharedB]);
  const oldTwo = protein("old", "OLD-2", "JKLMNOPQR", [peptide("JKL", 50)]);
  const newOne = protein("new", "NEW-1", "ABCDEFGHI", [sharedA, sharedB]);
  const newTwo = protein("new", "NEW-2", "STUVWXYZ", [peptide("STU", 75)]);
  const oldDatabase = database("old", [oldOne, oldTwo]);
  const newDatabase = database("new", [newOne, newTwo]);
  const rows = [
    row("accepted", oldOne, newOne, true),
    row("old-only", oldTwo, undefined),
    row("new-only", undefined, newTwo),
  ];
  return {
    version: 2,
    createdAt: "2026-08-31T12:00:00.000Z",
    engine: {
      name: "NCBI BLAST+",
      version: "2.17",
      message: "Test",
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "3.0", appVersion: "0.3.0" },
    settings: balancedSettings,
    oldDatabase,
    newDatabase,
    rows,
    counts: deriveCounts(rows, oldDatabase, newDatabase),
  };
}

describe("complete Excel report", () => {
  it("separates original-search and reconciled results with auditable detail", async () => {
    const directory = await mkdtemp(join(tmpdir(), "hcp-report-test-"));
    directories.push(directory);
    const destination =
      process.env.HCP_REPORT_SAMPLE_PATH || join(directory, "report.xlsx");
    await mkdir(join(destination, ".."), { recursive: true });
    await writeComparisonWorkbook(project(), destination);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(destination);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Report Guide",
      "Original Search Summary",
      "Old Search Proteins",
      "New Search Proteins",
      "Old Search Peptides",
      "New Search Peptides",
      "Reconciled Summary",
      "Reconciled Proteins",
      "Equivalence Mappings",
      "Candidate Pair Details",
      "Equivalence Components",
      "Reconciliation Warnings",
      "Audit Trail",
      "Pair Peptide Evidence",
      "BLAST HSPs",
      "Settings and Provenance",
    ]);

    const original = workbook.getWorksheet("Original Search Summary")!;
    expect(original.getRow(6).values).toEqual([
      undefined,
      "Reported protein sequence groups",
      2,
      2,
      expect.stringContaining("identical full amino-acid sequence"),
    ]);
    expect(original.getRow(7).values).toEqual([
      undefined,
      "Distinct detected peptide sequences",
      3,
      3,
      expect.any(String),
    ]);

    expect(workbook.getWorksheet("Old Search Proteins")!.rowCount).toBe(3);
    expect(workbook.getWorksheet("New Search Peptides")!.rowCount).toBe(4);

    const reconciled = workbook.getWorksheet("Reconciled Summary")!;
    expect(reconciled.getRow(3).values).toEqual([
      undefined,
      "Equivalent proteins",
      1,
      1,
      2,
      expect.any(String),
    ]);
    expect(reconciled.getCell("B13").formula).toBe("SUM(B3:B5)-B2");
    expect(reconciled.getCell("B13").result).toBe(0);

    const mappings = workbook.getWorksheet("Equivalence Mappings")!;
    expect(mappings.rowCount).toBe(2);
    expect(mappings.getCell("C2").value).toBe("OLD-1");
    expect(mappings.getCell("F2").value).toBe("NEW-1");
    expect(mappings.getCell("H2").value).toBe("Exact by definition");

    const warnings = workbook.getWorksheet("Reconciliation Warnings")!;
    expect(warnings.rowCount).toBe(2);
    expect(warnings.getCell("A2").value).toBe("Active");
    expect(warnings.getCell("E2").value).toBe("OLD-1");
  });
});
