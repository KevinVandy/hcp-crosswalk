import { describe, expect, it } from "vitest";

import {
  buildNormalizedAlignment,
  buildPeptideCrosswalk,
  compareBestCandidate,
  getOldProteinGroupKey,
  normalizeComparisonSides,
} from "./comparison-view";
import type { ComparisonRow, PeptideEvidence, ProteinGroup } from "./domain";

function peptide(sequence: string, start: number, area = 100): PeptideEvidence {
  return {
    key: `${sequence}:${start}`,
    sequence,
    modifiedSequence: sequence,
    start,
    end: start + sequence.length - 1,
    totalArea: area,
    proteotypic: true,
  };
}

function protein(
  side: "old" | "new",
  id: string,
  sequence: string,
  peptides: PeptideEvidence[] = [],
): ProteinGroup {
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [id],
    names: [`${id} name`],
    descriptions: [`${id} description`],
    preferredNames: [],
    peptides,
    peptideCount: peptides.length,
    totalArea: peptides.reduce((sum, item) => sum + item.totalArea, 0),
  };
}

function comparison(
  source: ProteinGroup,
  target: ProteinGroup | undefined,
  overrides: Partial<ComparisonRow> = {},
): ComparisonRow {
  return {
    id: `${source.side}:${source.id}`,
    sourceSide: source.side,
    source,
    target,
    metrics: {
      identity: 80,
      positiveSimilarity: 80,
      queryCoverage: 60,
      targetCoverage: 40,
      alignedLength: source.length,
      queryStart: 1,
      queryEnd: source.length,
      targetStart: 1,
      targetEnd: target?.length,
      queryAligned: source.sequence,
      targetAligned: target?.sequence,
    },
    exact: false,
    sequencePass: false,
    mappablePeptideCount: 0,
    mappablePeptidePercent: 0,
    peptidePass: false,
    classification: "unique",
    reviewStatus: "unreviewed",
    reviewNote: "",
    ...overrides,
  };
}

describe("comparison view helpers", () => {
  it("normalizes Old and New proteins and coverage from either source direction", () => {
    const oldProtein = protein("old", "OLD", "ABCDE");
    const newProtein = protein("new", "NEW", "ABCDE");
    const oldSource = comparison(oldProtein, newProtein);
    const newSource = comparison(newProtein, oldProtein);

    expect(normalizeComparisonSides(oldSource)).toMatchObject({
      oldProtein,
      newProtein,
      oldCoverage: 60,
      newCoverage: 40,
      evidenceBasis: "old",
    });
    expect(normalizeComparisonSides(newSource)).toMatchObject({
      oldProtein,
      newProtein,
      oldCoverage: 40,
      newCoverage: 60,
      evidenceBasis: "new",
    });
    expect(getOldProteinGroupKey(newSource)).toBe("OLD");
  });

  it("keeps rows without an Old candidate in separate fallback groups", () => {
    const first = comparison(protein("new", "NEW-1", "ABC"), undefined);
    const second = comparison(protein("new", "NEW-2", "ABC"), undefined);

    expect(getOldProteinGroupKey(first)).not.toBe(
      getOldProteinGroupKey(second),
    );
  });

  it("orders candidates by assessment and then peptide percentage", () => {
    const oldProtein = protein("old", "OLD", "ABCDE");
    const newProtein = protein("new", "NEW", "ABCDE");
    const exact = comparison(oldProtein, newProtein, {
      id: "exact",
      classification: "exact",
      mappablePeptidePercent: 20,
    });
    const likelyHigh = comparison(oldProtein, newProtein, {
      id: "likely-high",
      classification: "likely-equivalent",
      mappablePeptidePercent: 90,
    });
    const likelyLow = comparison(oldProtein, newProtein, {
      id: "likely-low",
      classification: "likely-equivalent",
      mappablePeptidePercent: 50,
    });

    expect([likelyLow, exact, likelyHigh].sort(compareBestCandidate)).toEqual([
      exact,
      likelyHigh,
      likelyLow,
    ]);
  });

  it("unions peptide evidence without combining repeated positions or areas", () => {
    const oldProtein = protein("old", "OLD", "ABCDEFGHIJKLM", [
      peptide("ABC", 1, 10),
      peptide("ABC", 8, 20),
      peptide("DEF", 4, 30),
    ]);
    const newProtein = protein("new", "NEW", "ABCDEFGHIJKLM", [
      peptide("ABC", 2, 40),
      peptide("GHI", 7, 50),
    ]);

    const rows = buildPeptideCrosswalk(oldProtein, newProtein);
    expect(rows.map((row) => row.sequence)).toEqual(["ABC", "DEF", "GHI"]);
    expect(rows[0].oldEvidence.map((item) => item.start)).toEqual([1, 8]);
    expect(rows[0].oldEvidence.map((item) => item.totalArea)).toEqual([10, 20]);
    expect(rows[0].newEvidence.map((item) => item.start)).toEqual([2]);
    expect(rows[1].newEvidence).toEqual([]);
    expect(rows[2].oldEvidence).toEqual([]);
  });

  it("normalizes alignment direction and tracks Old and New peptide spans independently", () => {
    const oldProtein = protein("old", "OLD", "ABCDE", [peptide("BC", 2)]);
    const newProtein = protein("new", "NEW", "ABXDE", [peptide("XD", 3)]);
    const row = comparison(newProtein, oldProtein, {
      metrics: {
        identity: 80,
        positiveSimilarity: 80,
        queryCoverage: 100,
        targetCoverage: 100,
        alignedLength: 5,
        queryStart: 1,
        queryEnd: 5,
        targetStart: 1,
        targetEnd: 5,
        queryAligned: "ABXDE",
        targetAligned: "ABCDE",
      },
    });

    const alignment = buildNormalizedAlignment(row);
    expect(alignment.columns.map((column) => column.oldResidue).join("")).toBe(
      "ABCDE",
    );
    expect(alignment.columns.map((column) => column.newResidue).join("")).toBe(
      "ABXDE",
    );
    expect(alignment.counts.substitution).toBe(1);
    expect(alignment.columns[1]).toMatchObject({
      oldPeptide: true,
      newPeptide: false,
    });
    expect(alignment.columns[2]).toMatchObject({
      oldPeptide: true,
      newPeptide: true,
    });
  });
});
