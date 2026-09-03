import { describe, expect, it } from "vitest";

import {
  alignmentEvidenceFingerprint,
  appendAlignmentRescueResults,
  isAlignmentResultCurrent,
  selectPreferredAlignment,
  summarizeSavedAlignment,
} from "./alignment-rescue";
import {
  balancedSettings,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
} from "./domain";
import type {
  AlignmentRescueResult,
  ComparisonProject,
  ComparisonRow,
  ProteinGroup,
} from "./domain";

function protein(
  side: "old" | "new",
  id: string,
  sequence: string,
): ProteinGroup {
  const peptide = {
    key: "BCD:2-4",
    sequence: "BCD",
    modifiedSequence: "BCD",
    start: 2,
    end: 4,
    totalArea: 100,
    proteotypic: true,
  };
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [id],
    names: [],
    descriptions: [],
    preferredNames: [],
    peptides: [peptide],
    peptideCount: 1,
    totalArea: 100,
  };
}

function fixture() {
  const oldProtein = protein("old", "OLD", "ABCDE");
  const newProtein = protein("new", "NEW", "ABXCDE");
  const row: ComparisonRow = {
    id: "pair",
    oldProtein,
    newProtein,
    candidateBasis: ["shared-peptide"],
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact: false,
    sequencePass: false,
    sharedPeptidePass: true,
    mappablePass: true,
    classification: "related",
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
  const oldDatabase = {
    side: "old" as const,
    proteins: [oldProtein],
    summary: {
      fileName: "old.xlsx",
      sheetName: "Results",
      rowsRead: 1,
      identifiedRows: 1,
      proteinsBeforeFilter: 1,
      proteinsAfterFilter: 1,
      sequenceGroups: 1,
      warnings: [],
    },
  };
  const newDatabase = {
    ...oldDatabase,
    side: "new" as const,
    proteins: [newProtein],
    summary: { ...oldDatabase.summary, fileName: "new.xlsx" },
  };
  const project: ComparisonProject = {
    version: 2,
    createdAt: "2026-09-02T12:00:00.000Z",
    engine: {
      name: "NCBI BLAST+",
      message: "Test",
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "3.0" },
    settings: balancedSettings,
    oldDatabase,
    newDatabase,
    rows: [row],
    counts: deriveCounts([row], oldDatabase, newDatabase),
  };
  return { row, project };
}

describe("alignment rescue persistence", () => {
  it("summarizes a gapped alignment and tracks shared peptide placement", () => {
    const { row } = fixture();
    expect(summarizeSavedAlignment(row, "AB-CDE", "ABXCDE")).toMatchObject({
      identity: 100,
      alignedResidues: 5,
      exactResidues: 5,
      gaps: 1,
      oldCoverage: 100,
      newCoverage: 100 * (5 / 6),
    });
  });

  it("retains rescue runs and audits preferred selection", () => {
    const { row, project } = fixture();
    const fingerprint = alignmentEvidenceFingerprint(row);
    const result: AlignmentRescueResult = {
      id: "sensitive-1",
      method: "sensitive-blast",
      generatedAt: "2026-09-02T13:00:00.000Z",
      algorithmVersion: "1.0",
      evidenceFingerprint: fingerprint,
      oldAligned: "AB-CDE",
      newAligned: "ABXCDE",
      statistics: summarizeSavedAlignment(row, "AB-CDE", "ABXCDE"),
      warnings: [],
      parameters: { matrix: "BLOSUM45" },
    };
    const rescued = appendAlignmentRescueResults(
      project,
      row.id,
      [result],
      result.generatedAt,
    );
    expect(rescued.alignmentRescue?.pairs.pair.results).toHaveLength(1);
    expect(isAlignmentResultCurrent(row, result)).toBe(true);
    const selected = selectPreferredAlignment(
      rescued,
      row.id,
      result.id,
      "2026-09-02T14:00:00.000Z",
    );
    expect(selected.alignmentRescue?.pairs.pair.preferredResultId).toBe(
      result.id,
    );
    expect(
      selected.alignmentRescue?.pairs.pair.history.map((event) => event.type),
    ).toEqual(["rescue-run", "preferred-alignment-changed"]);
  });

  it("marks saved results stale when peptide evidence changes", () => {
    const { row } = fixture();
    const result = {
      algorithmVersion: "1.0" as const,
      evidenceFingerprint: alignmentEvidenceFingerprint(row),
    } as AlignmentRescueResult;
    const changed = {
      ...row,
      oldProtein: {
        ...row.oldProtein!,
        peptides: [],
      },
    };
    expect(isAlignmentResultCurrent(changed, result)).toBe(false);
  });
});
