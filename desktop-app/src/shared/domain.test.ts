import { describe, expect, it } from "vitest";

import {
  applyAutomaticReviewStatus,
  applyThresholds,
  balancedSettings,
  buildPeptidePairMetrics,
  deriveProteinGroupPartition,
  type ComparisonRow,
  type ParsedDatabase,
  type PeptideEvidence,
  type ProteinGroup,
} from "./domain";

function evidence(
  sequence: string,
  start: number,
  proteotypic = true,
): PeptideEvidence {
  return {
    key: `${sequence}:${start}`,
    sequence,
    modifiedSequence: sequence,
    start,
    end: start + sequence.length - 1,
    totalArea: 100,
    proteotypic,
  };
}

function protein(
  side: "old" | "new",
  id: string,
  sequence: string,
  peptides: PeptideEvidence[],
): ProteinGroup {
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [id],
    names: [],
    descriptions: [],
    preferredNames: [],
    peptides,
    peptideCount: peptides.length,
    totalArea: 100,
  };
}

function row(
  oldProtein: ProteinGroup,
  newProtein: ProteinGroup,
): ComparisonRow {
  return {
    id: "pair",
    oldProtein,
    newProtein,
    candidateBasis: ["shared-peptide"],
    metrics: {
      identity: 95,
      positiveSimilarity: 97,
      oldCoverage: 90,
      newCoverage: 90,
      alignedLength: 20,
      bitScore: 50,
      eValue: 1e-10,
      selectedHspIds: [],
      hsps: [],
      metricDirection: "old-to-new",
    },
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact: false,
    sequencePass: false,
    sharedPeptidePass: false,
    mappablePass: false,
    classification: "unique",
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
}

describe("version-2 evidence classification", () => {
  it("partitions exact relationships in protein-group units", () => {
    const oldOne = protein("old", "old-1", "ABCDEFGHIJK", []);
    const oldTwo = protein("old", "old-2", "ABCDEFGHIJK", []);
    const oldOnly = protein("old", "old-only", "OLDSEQUENCE", []);
    const newOne = protein("new", "new-1", "ABCDEFGHIJK", []);
    const newOnly = protein("new", "new-only", "NEWSEQUENCE", []);
    const exactRow = (oldProtein: ProteinGroup): ComparisonRow => ({
      ...row(oldProtein, newOne),
      id: `exact:${oldProtein.id}:${newOne.id}`,
      exact: true,
    });
    const database = (
      side: "old" | "new",
      proteins: ProteinGroup[],
    ): ParsedDatabase => ({
      side,
      summary: {
        fileName: `${side}.txt`,
        sheetName: "test",
        rowsRead: 0,
        identifiedRows: 0,
        proteinsBeforeFilter: proteins.length,
        proteinsAfterFilter: proteins.length,
        sequenceGroups: proteins.length,
        warnings: [],
      },
      proteins,
    });

    expect(
      deriveProteinGroupPartition(
        [exactRow(oldOne), exactRow(oldTwo)],
        database("old", [oldOne, oldTwo, oldOnly]),
        database("new", [newOne, newOnly]),
      ),
    ).toEqual({
      old: { exactCounterpart: 2, noExactCounterpart: 1, total: 3 },
      new: { exactCounterpart: 1, noExactCounterpart: 1, total: 2 },
    });
  });

  it("uses the requested new-comparison defaults", () => {
    expect(balancedSettings).toMatchObject({
      minimumPeptides: 3,
      identityThreshold: 50,
      oldCoverageThreshold: 50,
      newCoverageThreshold: 50,
      minimumSharedPeptides: 1,
      minimumSharedPercent: 50,
    });
  });

  it("automatically reviews identical sequences regardless of detected peptide equality", () => {
    const oldProtein = protein("old", "old", "ABCDEFGHIJK", [
      evidence("ABC", 1),
      evidence("DEF", 4),
    ]);
    const newProtein = protein("new", "new", "ABCDEFGHIJK", [
      evidence("DEF", 4),
      evidence("ABC", 1),
    ]);
    const exactRow = {
      ...row(oldProtein, newProtein),
      exact: true,
      classification: "exact" as const,
    };

    expect(applyAutomaticReviewStatus(exactRow).reviewStatus).toBe(
      "exact-match",
    );
    expect(
      applyAutomaticReviewStatus({
        ...exactRow,
        reviewStatus: "different" as never,
      }).reviewStatus,
    ).toBe("unique");

    const unequalPeptides = row(
      oldProtein,
      protein("new", "unequal", "ABCDEFGHIJK", [evidence("ABC", 1)]),
    );
    expect(
      applyAutomaticReviewStatus({ ...unequalPeptides, exact: true })
        .reviewStatus,
    ).toBe("exact-match");
  });

  it("automatically reviews non-identical sequences with two or more shared peptides", () => {
    const shared = ["AAA", "CCC", "DDD", "EEE", "FFF", "GGG"].map(
      (sequence, index) => evidence(sequence, index * 3 + 1),
    );
    const equivalentRow = row(
      protein("old", "old", "AAACCCDDDEEEFFFGGG", shared),
      protein("new", "new", "XAAACCCDDDEEEFFFGGG", shared),
    );

    expect(equivalentRow.peptideMetrics).toMatchObject({
      sharedDetectedCount: 6,
      sharedContainmentPercent: 100,
    });
    expect(applyAutomaticReviewStatus(equivalentRow).reviewStatus).toBe(
      "equivalent",
    );
    expect(
      applyAutomaticReviewStatus({
        ...equivalentRow,
        reviewStatus: "unique",
      }).reviewStatus,
    ).toBe("unique");

    const fiveShared = row(
      equivalentRow.oldProtein!,
      protein("new", "five", "XAAACCCDDDEEEFFF", shared.slice(0, 5)),
    );
    expect(applyAutomaticReviewStatus(fiveShared).reviewStatus).toBe(
      "equivalent",
    );
  });

  it("computes shared detection and containment from unique observed sequences", () => {
    const oldProtein = protein("old", "old", "ABCDEFGHIJK", [
      evidence("ABC", 1),
      evidence("ABC", 5),
      evidence("DEF", 4),
    ]);
    const newProtein = protein("new", "new", "ABCDEFGHIJK", [
      evidence("ABC", 1),
      evidence("GHI", 7),
    ]);
    expect(buildPeptidePairMetrics(oldProtein, newProtein)).toMatchObject({
      oldDetectedCount: 2,
      newDetectedCount: 2,
      sharedDetectedCount: 1,
      sharedContainmentPercent: 50,
      sharedSequences: ["ABC"],
    });
  });

  it("uses five evidence tiers without calling sequence-only evidence peptide-related", () => {
    const strictPeptideSettings = {
      ...balancedSettings,
      minimumSharedPeptides: 3,
    };
    const shared = ["AAA", "BBB", "CCC"];
    const oldProtein = protein(
      "old",
      "old",
      "AAABBBCCCDDDEEE",
      shared.map((sequence, index) => evidence(sequence, index * 3 + 1)),
    );
    const newProtein = protein(
      "new",
      "new",
      "AAABBBCCCDDDEEE",
      shared.map((sequence, index) => evidence(sequence, index * 3 + 1)),
    );
    expect(
      applyThresholds(row(oldProtein, newProtein), strictPeptideSettings)
        .classification,
    ).toBe("likely-equivalent");

    const oneSharedNew = protein("new", "one", "AAAXXXXXXXXXXXX", [
      evidence("AAA", 1),
    ]);
    expect(
      applyThresholds(row(oldProtein, oneSharedNew), strictPeptideSettings)
        .classification,
    ).toBe("related");

    const noSharedNew = protein("new", "none", "AAABBBCCCDDDEEE", [
      evidence("EEE", 13),
    ]);
    const sequenceOnly = row(oldProtein, noSharedNew);
    sequenceOnly.metrics = {
      ...sequenceOnly.metrics!,
      identity: 99,
      oldCoverage: 99,
      newCoverage: 99,
    };
    expect(
      applyThresholds(sequenceOnly, strictPeptideSettings).classification,
    ).toBe("sequence-related");
  });
});
