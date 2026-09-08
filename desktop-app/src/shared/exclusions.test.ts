import { describe, expect, it } from "vitest";

import type {
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  ProteinGroup,
} from "./domain";
import {
  balancedSettings,
  buildPeptidePairMetrics,
  deriveCounts,
} from "./domain";
import {
  applyExclusion,
  effectiveDatabases,
  restoreExclusion,
} from "./exclusions";
import {
  applyReconciliationDecision,
  initializeProjectReconciliation,
} from "./reconciliation";

function protein(
  side: DatabaseSide,
  id: string,
  sequences: string[],
): ProteinGroup {
  return {
    id,
    side,
    sequence: side === "old" ? "AAABBBCCCDDDEEE" : "XAAABBBCCCDDDEEE",
    length: 15,
    accessions: [`${id}-accession`],
    names: [],
    descriptions: [],
    preferredNames: [],
    peptides: sequences.map((sequence, index) => ({
      key: `${sequence}:${index + 1}-${index + 3}`,
      sequence,
      modifiedSequence: sequence,
      start: index + 1,
      end: index + 3,
      totalArea: 100 - index,
      proteotypic: true,
    })),
    peptideCount: sequences.length,
    uniquePeptideCount: sequences.length,
    totalArea: 300,
  };
}

function project(): ComparisonProject {
  const oldProtein = protein("old", "old-1", ["AAA", "BBB", "CCC"]);
  const newProtein = protein("new", "new-1", ["AAA", "BBB", "DDD"]);
  const row: ComparisonRow = {
    id: "pair:old-1:new-1",
    oldProtein,
    newProtein,
    candidateBasis: ["shared-peptide"],
    metrics: undefined,
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact: false,
    sequencePass: false,
    sharedPeptidePass: true,
    mappablePass: false,
    classification: "related",
    reviewStatus: "equivalent",
    reviewNote: "",
  };
  const database = (side: DatabaseSide, proteins: ProteinGroup[]) => ({
    side,
    summary: {
      fileName: `${side}.xlsx`,
      sheetName: "Sheet1",
      rowsRead: 3,
      identifiedRows: 3,
      proteinsBeforeFilter: 1,
      proteinsAfterFilter: 1,
      sequenceGroups: 1,
      warnings: [],
    },
    proteins,
  });
  const oldDatabase = database("old", [oldProtein]);
  const newDatabase = database("new", [newProtein]);
  return initializeProjectReconciliation({
    version: 2,
    createdAt: "2026-09-01T12:00:00.000Z",
    engine: {
      name: "NCBI BLAST+",
      message: "test",
      parameters: {
        task: "blastp",
        matrix: "BLOSUM62",
        wordSize: 3,
        gapOpen: 11,
        gapExtend: 1,
        seg: "yes",
        compositionBasedStatistics: 2,
        eValue: 10,
        maximumTargetSequences: 5,
      },
    },
    provenance: { algorithmVersion: "3.0" },
    settings: balancedSettings,
    oldDatabase,
    newDatabase,
    rows: [row],
    counts: deriveCounts([row], oldDatabase, newDatabase),
  });
}

it("removes a protein when a peptide exclusion drops it below the minimum", () => {
  const result = applyExclusion(
    project(),
    {
      targetType: "peptide-evidence",
      side: "old",
      proteinId: "old-1",
      peptideKey: "AAA:1-3",
      reason: "incorrect-identification",
      note: "False-positive peptide assignment.",
    },
    { exclusionId: "exclude-1", timestamp: "2026-09-01T13:00:00.000Z" },
  );

  expect(effectiveDatabases(result).oldDatabase.proteins).toHaveLength(0);
  expect(result.exclusions?.records[0]).toMatchObject({
    active: true,
    resultingPeptideCount: 2,
    proteinRemoved: true,
  });
  expect(result.exclusions?.includedProteinIds.old).toEqual([]);
  expect(result.rows.find((row) => row.id === "pair:old-1:new-1")?.active).toBe(
    false,
  );
  expect(result.reconciliation?.counts.old).toEqual({
    equivalent: 0,
    unique: 0,
    "needs-reconciliation": 0,
  });
});

it("restores excluded protein evidence without deleting the audit event", () => {
  const excluded = applyExclusion(
    project(),
    {
      targetType: "protein-group",
      side: "new",
      proteinId: "new-1",
      reason: "reverse-decoy",
      note: "Reverse-decoy accession was included by the search engine.",
    },
    { exclusionId: "exclude-2", timestamp: "2026-09-01T13:00:00.000Z" },
  );
  const restored = restoreExclusion(
    excluded,
    "exclude-2",
    "Confirmed this is a target protein and restored it.",
    { timestamp: "2026-09-01T14:00:00.000Z" },
  );

  expect(effectiveDatabases(restored).newDatabase.proteins).toHaveLength(1);
  expect(restored.exclusions?.records[0]).toMatchObject({
    active: false,
    restoredAt: "2026-09-01T14:00:00.000Z",
    restorationNote: "Confirmed this is a target protein and restored it.",
  });
  expect(
    restored.rows.find((row) => row.id === "pair:old-1:new-1")?.active,
  ).toBe(true);
});

it("caches effective databases and updates proteotypic ownership exactly", () => {
  const base = project();
  const sharedSequence = "PEPTIDE";
  const oldOne = protein("old", "old-1", [sharedSequence, "AAA", "BBB"]);
  oldOne.sequence = `XXX${sharedSequence}YYYAAABBB`;
  oldOne.peptides[0]!.proteotypic = false;
  const oldTwo = protein("old", "old-2", [sharedSequence, "CCC", "DDD"]);
  oldTwo.sequence = `ZZZ${sharedSequence}QQQCCCDDD`;
  oldTwo.peptides[0]!.proteotypic = false;
  const oldDatabase = {
    ...base.oldDatabase,
    proteins: [oldOne, oldTwo],
    summary: {
      ...base.oldDatabase.summary,
      proteinsBeforeFilter: 2,
      proteinsAfterFilter: 2,
      sequenceGroups: 2,
    },
  };
  const rows = [
    {
      ...base.rows[0]!,
      id: "old-one-only",
      oldProtein: oldOne,
      newProtein: undefined,
      peptideMetrics: buildPeptidePairMetrics(oldOne, undefined),
    },
    {
      ...base.rows[0]!,
      id: "old-two-only",
      oldProtein: oldTwo,
      newProtein: undefined,
      peptideMetrics: buildPeptidePairMetrics(oldTwo, undefined),
    },
  ];
  const prepared = initializeProjectReconciliation({
    ...base,
    oldDatabase,
    rows,
    counts: deriveCounts(rows, oldDatabase, base.newDatabase),
  });
  const excluded = applyExclusion(
    prepared,
    {
      targetType: "protein-group",
      side: "old",
      proteinId: "old-2",
      reason: "common-contaminant",
      note: "Remove the second sequence owner.",
    },
    { exclusionId: "exclude-owner", timestamp: "2026-09-08T12:00:00.000Z" },
  );

  const first = effectiveDatabases(excluded);
  const second = effectiveDatabases(excluded);
  expect(second).toBe(first);
  expect(first.oldDatabase.proteins).toHaveLength(1);
  expect(first.oldDatabase.proteins[0]?.peptides[0]).toMatchObject({
    sequence: sharedSequence,
    proteotypic: true,
  });
});

it("supersedes an analyst decision when its peptide evidence changes", () => {
  const reviewed = applyReconciliationDecision(
    project(),
    "pair:old-1:new-1",
    "rejected-distinct",
    "Manual review found the proteins distinct.",
    { eventId: "review-1", timestamp: "2026-09-01T12:30:00.000Z" },
  );
  const changed = applyExclusion(
    reviewed,
    {
      targetType: "peptide-evidence",
      side: "old",
      proteinId: "old-1",
      peptideKey: "AAA:1-3",
      reason: "incorrect-identification",
      note: "Evidence was assigned incorrectly.",
    },
    { exclusionId: "exclude-3", timestamp: "2026-09-01T13:00:00.000Z" },
  );
  expect(
    changed.rows.find((row) => row.id === "pair:old-1:new-1")?.reconciliation,
  ).toMatchObject({
    requiresReconfirmation: true,
    supersededDisposition: "rejected-distinct",
    evidenceChangeExclusionId: "exclude-3",
  });
});

describe("exclusion validation", () => {
  it("requires an audit note", () => {
    expect(() =>
      applyExclusion(project(), {
        targetType: "protein-group",
        side: "old",
        proteinId: "old-1",
        reason: "common-contaminant",
        note: "",
      }),
    ).toThrow("audit note");
  });
});
