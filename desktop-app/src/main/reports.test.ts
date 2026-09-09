import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ExcelJS from "exceljs";
import { afterEach, describe, expect, it } from "vitest";

import {
  buildUniqueAbundanceSnapshot,
  writeComparisonWorkbook,
} from "./reports";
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
import { applyExclusion } from "../shared/exclusions";
import {
  alignmentEvidenceFingerprint,
  summarizeSavedAlignment,
} from "../shared/alignment-rescue";
import {
  applyReconciliationDecision,
  initializeProjectReconciliation,
} from "../shared/reconciliation";

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function expectedLocalTimestamp(timestamp: string) {
  const date = new Date(timestamp);
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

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
    let reportedProject = applyReconciliationDecision(
      project(),
      "accepted",
      "accepted-equivalent",
      "Initial note",
      {
        eventId: "review-event-1",
        timestamp: "2026-09-04T02:12:42.625Z",
      },
    );
    reportedProject = applyReconciliationDecision(
      reportedProject,
      "accepted",
      "accepted-equivalent",
      "Revised note",
      {
        eventId: "review-event-2",
        timestamp: "2026-09-04T02:12:50.798Z",
      },
    );
    const accepted = reportedProject.rows[0]!;
    const fingerprint = alignmentEvidenceFingerprint(accepted);
    const savedAlignment = {
      id: "saved-sensitive-alignment",
      method: "sensitive-blast" as const,
      generatedAt: "2026-09-01T12:00:00.000Z",
      algorithmVersion: "1.0" as const,
      evidenceFingerprint: fingerprint,
      oldAligned: accepted.oldProtein!.sequence,
      newAligned: accepted.newProtein!.sequence,
      statistics: summarizeSavedAlignment(
        accepted,
        accepted.oldProtein!.sequence,
        accepted.newProtein!.sequence,
      ),
      warnings: [],
      parameters: { matrix: "BLOSUM45", wordSize: 2 },
    };
    reportedProject.alignmentRescue = {
      pairs: {
        accepted: {
          pairId: accepted.id,
          preferredResultId: savedAlignment.id,
          recommendedResultId: savedAlignment.id,
          results: [savedAlignment],
          history: [
            {
              id: "alignment-audit-1",
              type: "rescue-run",
              timestamp: savedAlignment.generatedAt,
              resultIds: [savedAlignment.id],
              note: "Generated rescue alternatives.",
            },
          ],
        },
      },
    };
    await writeComparisonWorkbook(reportedProject, destination);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(destination);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "Report Guide",
      "Original Search Summary",
      "Old Search Proteins",
      "New Search Proteins",
      "Old Search Peptides",
      "New Search Peptides",
      "Exclusion Summary",
      "Excluded Proteins",
      "Excluded Peptides",
      "Exclusion Audit Log",
      "Reconciled Summary",
      "Reconciled Proteins",
      "Old Unique Abundance",
      "New Unique Abundance",
      "Equivalence Mappings",
      "Candidate Pair Details",
      "Equivalence Components",
      "Reconciliation Warnings",
      "Audit Trail",
      "Pair Peptide Evidence",
      "BLAST HSPs",
      "Alignment Results",
      "Settings and Provenance",
    ]);

    const original = workbook.getWorksheet("Original Search Summary")!;
    expect(original.getRow(6).values).toEqual([
      undefined,
      "Reported search-engine protein groups",
      2,
      2,
      expect.stringContaining("Native protein groups"),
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
    expect(
      workbook.getWorksheet("Exclusion Summary")!.getCell("B3").value,
    ).toBe(2);
    expect(workbook.getWorksheet("Excluded Proteins")!.rowCount).toBe(1);
    expect(workbook.getWorksheet("Excluded Peptides")!.rowCount).toBe(1);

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

    const oldUniqueAbundance = workbook.getWorksheet("Old Unique Abundance")!;
    expect(oldUniqueAbundance.getCell("B5").value).toBe(2);
    expect(oldUniqueAbundance.getCell("D5").value).toBe(1);
    expect(oldUniqueAbundance.getCell("A8").value).toBe(2);
    expect(oldUniqueAbundance.getCell("B8").value).toBe("2 of 2");
    expect(oldUniqueAbundance.getCell("C8").value).toBe(0);
    expect(oldUniqueAbundance.getCell("D8").value).toBe("0% to <10%");
    expect(oldUniqueAbundance.getCell("G8").value).toBe("OLD-2");
    expect(oldUniqueAbundance.getCell("P13").value).toBe(1);
    expect(
      (
        oldUniqueAbundance.model as unknown as {
          conditionalFormattings?: unknown[];
        }
      ).conditionalFormattings ?? [],
    ).toEqual([]);

    const newUniqueAbundance = workbook.getWorksheet("New Unique Abundance")!;
    expect(newUniqueAbundance.getCell("B5").value).toBe(2);
    expect(newUniqueAbundance.getCell("D5").value).toBe(1);
    expect(newUniqueAbundance.getCell("G8").value).toBe("NEW-2");

    const mappings = workbook.getWorksheet("Equivalence Mappings")!;
    expect(mappings.rowCount).toBe(2);
    expect(mappings.getCell("C2").value).toBe("OLD-1");
    expect(mappings.getCell("F2").value).toBe("NEW-1");
    expect(mappings.getCell("H2").value).toBe("Analyst confirmed");

    const warnings = workbook.getWorksheet("Reconciliation Warnings")!;
    expect(warnings.rowCount).toBe(2);
    expect(warnings.getCell("A2").value).toBe("Active");
    expect(warnings.getCell("E2").value).toBe("OLD-1");
    const alignments = workbook.getWorksheet("Alignment Results")!;
    expect(alignments.rowCount).toBe(3);
    expect(alignments.getCell("C3").value).toBe("Sensitive BLAST");
    expect(alignments.getCell("E3").value).toBe(true);
    const audit = workbook.getWorksheet("Audit Trail")!;
    expect(audit.getRow(1).values).toEqual([
      undefined,
      "Event type",
      "Event ID",
      "Revision",
      "Event status",
      "Local timestamp",
      "Time zone",
      "Timestamp (UTC)",
      "Comparison ID",
      "Old accessions",
      "New accessions",
      "Previous",
      "Next",
      "Origin",
      "Warning code",
      "Event note",
      "Current review note",
    ]);
    expect(audit.getCell("A2").value).toBe("Reconciliation decision");
    expect(audit.getCell("C2").value).toBe(1);
    expect(audit.getCell("D2").value).toBe("Superseded");
    expect(audit.getCell("E2").value).toBe(
      expectedLocalTimestamp("2026-09-04T02:12:42.625Z"),
    );
    expect(audit.getCell("F2").value).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone || "System local time",
    );
    expect(audit.getCell("G2").value).toBe("2026-09-04T02:12:42.625Z");
    expect(audit.getCell("O2").value).toBe("Initial note");
    expect(audit.getCell("P2").value).toBe("Revised note");
    expect(audit.getCell("A3").value).toBe("Review note revised");
    expect(audit.getCell("C3").value).toBe(2);
    expect(audit.getCell("D3").value).toBe("Current");
    expect(audit.getCell("O3").value).toBe("Revised note");
    expect(audit.getCell("P3").value).toBe("Revised note");
    expect(audit.getCell("D4").value).toBe("Recorded");
  });

  it("reports ProteinPilot normalization, review decisions, and retained standards", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "hcp-normalization-report-"),
    );
    directories.push(directory);
    const destination = join(directory, "normalization.xlsx");
    const normalized = project();
    const sideSummary = (side: "old" | "new") => ({
      side,
      resultFileName: `${side}.txt`,
      fastaFileName: `${side}.fasta`,
      rowsRead: 10,
      confidenceAcceptedRows: 8,
      shortPeptideRows: 1,
      acceptedChoRows: 6,
      reverseDecoyRows: 1,
      nonFastaRows: 1,
      mixedAssignmentRows: 0,
      fastaEntries: 2,
      fastaChoEntries: 2,
      sequenceMismatchRows: 0,
      reviewItemCount: 1,
    });
    normalized.normalization = {
      format: "proteinpilot",
      settings: {
        confidenceThreshold: 95,
        minimumPeptideLength: 6,
        confidenceInclusive: true,
        intensityAggregation: "mean",
        upstreamFiltered: true,
        upstreamFilteringNote: "Product proteins removed upstream.",
      },
      old: sideSummary("old"),
      new: sideSummary("new"),
      reviewItems: [
        {
          id: "old:non-fasta:1",
          side: "old",
          kind: "non-fasta",
          accessionField: "STANDARD-1",
          names: "Quantitation standard",
          choAccessions: [],
          externalAccessions: ["STANDARD-1"],
          rowCount: 1,
          distinctPeptideCount: 1,
          suggestedCategory: "unknown",
          suggestedDisposition: "exclude-evidence",
        },
      ],
      completedAt: "2026-09-01T20:00:00.000Z",
      decisions: [
        {
          itemId: "old:non-fasta:1",
          category: "quantitation-standard",
          disposition: "retain-quantitation-standard",
          note: "Known spike-in standard.",
        },
      ],
      oldResultSha256: "old-result",
      newResultSha256: "new-result",
      oldFastaSha256: "old-fasta",
      newFastaSha256: "new-fasta",
      quantitationStandards: [
        {
          side: "old",
          reviewItemId: "old:non-fasta:1",
          sourceRow: 12,
          accessionField: "STANDARD-1",
          names: "Quantitation standard",
          peptideSequence: "PEPTIDE",
          modifications: "",
          confidence: 99,
          intensity: 1234,
        },
      ],
    };

    await writeComparisonWorkbook(normalized, destination);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(destination);
    expect(
      workbook.getWorksheet("Normalization Summary")?.getCell("B2").value,
    ).toBe("ProteinPilot Peptide Summary");
    expect(workbook.getWorksheet("Import Review")?.getCell("J2").value).toBe(
      "quantitation-standard",
    );
    expect(
      workbook.getWorksheet("Quantitation Standards")?.getCell("F2").value,
    ).toBe("PEPTIDE");
    expect(
      workbook.getWorksheet("Settings and Provenance")?.getColumn(1).values,
    ).toContain("Minimum confidence (%)");
  });

  it("reports Skyline CSV identification and optional score rules", async () => {
    const directory = await mkdtemp(join(tmpdir(), "hcp-skyline-report-"));
    directories.push(directory);
    const destination = join(directory, "skyline-normalization.xlsx");
    const normalized = project();
    const sideSummary = (side: "old" | "new") => ({
      side,
      resultFileName: `${side}.csv`,
      fastaFileName: `${side}.fasta`,
      rowsRead: 20,
      confidenceAcceptedRows: 18,
      identifiedAcceptedRows: 18,
      optionalScoreRejectedRows: 2,
      shortPeptideRows: 1,
      acceptedChoRows: 15,
      reverseDecoyRows: 1,
      nonFastaRows: 1,
      mixedAssignmentRows: 0,
      fastaEntries: 2,
      fastaChoEntries: 2,
      sequenceMismatchRows: 0,
      reviewItemCount: 0,
    });
    normalized.normalization = {
      format: "skyline-csv",
      settings: {
        confidenceThreshold: 95,
        minimumPeptideLength: 6,
        confidenceInclusive: true,
        intensityAggregation: "maximum",
        upstreamFiltered: false,
        upstreamFilteringNote: "",
        skylineLibraryProbabilityEnabled: true,
        skylineLibraryProbabilityOperator: "less-than-or-equal",
        skylineLibraryProbabilityThreshold: 0.001,
        skylineLibraryScore1Enabled: false,
        skylineLibraryScore1Operator: "greater-than-or-equal",
        skylineLibraryScore1Threshold: 1,
      },
      old: sideSummary("old"),
      new: sideSummary("new"),
      reviewItems: [],
      completedAt: "2026-09-09T12:00:00.000Z",
      decisions: [],
      oldResultSha256: "old-result",
      newResultSha256: "new-result",
      oldFastaSha256: "old-fasta",
      newFastaSha256: "new-fasta",
      quantitationStandards: [],
    };

    await writeComparisonWorkbook(normalized, destination);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(destination);
    const summary = workbook.getWorksheet("Normalization Summary")!;
    expect(summary.getCell("B2").value).toBe("Skyline CSV + FASTA");
    expect(summary.getColumn(1).values).toContain(
      "Rows with Identified = True",
    );
    expect(summary.getColumn(1).values).toContain(
      "Rows rejected by optional score filters",
    );
    const settingsSheet = workbook.getWorksheet("Settings and Provenance")!;
    expect(settingsSheet.getColumn(1).values).toContain(
      "Primary peptide acceptance",
    );
    expect(settingsSheet.getColumn(2).values).toContain("≤ 0.001");
  });

  it("reports protein exclusions while preserving original-search counts", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "hcp-report-exclusion-test-"),
    );
    directories.push(directory);
    const destination = join(directory, "report.xlsx");
    const excluded = applyExclusion(
      project(),
      {
        targetType: "protein-group",
        side: "new",
        proteinId: "new:NEW-2",
        reason: "reverse-decoy",
        note: "Search-engine reverse decoy.",
      },
      { exclusionId: "exclude-report", timestamp: "2026-09-01T12:00:00.000Z" },
    );
    await writeComparisonWorkbook(excluded, destination);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(destination);
    const original = workbook.getWorksheet("Original Search Summary")!;
    expect(original.getCell("C6").value).toBe(2);
    const summary = workbook.getWorksheet("Exclusion Summary")!;
    expect(summary.getCell("C3").value).toBe(1);
    const proteins = workbook.getWorksheet("Excluded Proteins")!;
    expect(proteins.getCell("B2").value).toBe("Excluded");
    expect(proteins.getCell("E2").value).toBe("NEW-2");
    expect(proteins.getCell("F2").value).toBe("Reverse decoy");
    const audit = workbook.getWorksheet("Exclusion Audit Log")!;
    expect(audit.getCell("B2").value).toBe("Excluded");
    expect(audit.getCell("I2").value).toBe("Search-engine reverse decoy.");
    expect(
      workbook.getWorksheet("New Unique Abundance")!.getCell("B5").value,
    ).toBe(1);
  });
});

describe("unique protein Top3 ranking", () => {
  it("keeps source protein groups intact and uses every included group as the denominator", () => {
    const base = project();
    const grouped = protein("old", "GROUP-1", "ABCDEFGHI", [
      peptide("ABC", 100),
    ]);
    grouped.accessions = ["GROUP-1", "GROUP-1-ALT"];
    grouped.sourceGrouping = {
      origin: "search-engine",
      sourceFormat: "proteinpilot",
      representativeAccession: "GROUP-1",
    };
    const second = protein("old", "GROUP-2", "JKLMNOPQR", [peptide("JKL", 90)]);
    const tied = protein("old", "GROUP-3", "STUVWXYZ", [peptide("STU", 90)]);
    const fourth = protein("old", "GROUP-4", "ABCDEFGHIJ", [
      peptide("DEF", 80),
    ]);
    base.oldDatabase = database("old", [grouped, second, tied, fourth]);
    base.newDatabase = database("new", []);
    base.rows = [
      row("group-1", grouped, undefined),
      row("group-2", second, undefined),
      row("group-3", tied, undefined),
      row("group-4", fourth, undefined),
    ];
    base.counts = deriveCounts(base.rows, base.oldDatabase, base.newDatabase);
    const reconciled = initializeProjectReconciliation(base);

    const snapshot = buildUniqueAbundanceSnapshot(
      reconciled,
      reconciled.oldDatabase,
      "old",
    );

    expect(snapshot.populationSize).toBe(4);
    expect(snapshot.uniqueProteinCount).toBe(4);
    expect(snapshot.rows).toHaveLength(4);
    expect(snapshot.rows[0]?.protein.accessions).toEqual([
      "GROUP-1",
      "GROUP-1-ALT",
    ]);
    expect(snapshot.rows.map(({ rank }) => rank)).toEqual([1, 2, 2, 4]);
    expect(snapshot.rows.map(({ percentile }) => percentile)).toEqual([
      1,
      2 / 3,
      2 / 3,
      0,
    ]);
    expect(snapshot.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(4);
  });
});
