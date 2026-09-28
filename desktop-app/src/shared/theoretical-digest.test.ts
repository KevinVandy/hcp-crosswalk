import { describe, expect, it } from "vitest";

import {
  compareTheoreticalTrypsinDigests,
  monoisotopicNeutralMass,
  theoreticalDigestTsv,
  theoreticalTrypsinDigest,
} from "./theoretical-digest";

const settings = {
  minimumLength: 1,
  maximumLength: 30,
  cleaveBeforeProline: false,
};

describe("theoretical tryptic digestion", () => {
  it("cleaves after K/R with the standard proline exception", () => {
    expect(
      theoreticalTrypsinDigest("AAKPEPRGGK", settings).map((peptide) => [
        peptide.sequence,
        peptide.start,
        peptide.end,
      ]),
    ).toEqual([
      ["AAKPEPR", 1, 7],
      ["GGK", 8, 10],
    ]);
    expect(
      theoreticalTrypsinDigest("AAKPEPRGGK", {
        ...settings,
        cleaveBeforeProline: true,
      }).map((peptide) => peptide.sequence),
    ).toEqual(["AAK", "PEPR", "GGK"]);
  });

  it("filters by length and calculates neutral monoisotopic mass", () => {
    const digest = theoreticalTrypsinDigest("PEPTIDERAAK", {
      ...settings,
      minimumLength: 4,
      maximumLength: 8,
    });
    expect(digest.map((peptide) => peptide.sequence)).toEqual(["PEPTIDER"]);
    expect(digest[0]!.monoisotopicMass).toBeCloseTo(955.461075, 6);
    expect(monoisotopicNeutralMass("PEPX").mass).toBeUndefined();
  });

  it("counts distinct shared and unique sequences while retaining positions", () => {
    const comparison = compareTheoreticalTrypsinDigests(
      "AAAKAAAKLEFTK",
      "AAAKNOVELK",
      settings,
    );
    expect(comparison.counts).toEqual({
      leftDistinct: 2,
      rightDistinct: 2,
      sharedDistinct: 1,
      leftOnlyDistinct: 1,
      rightOnlyDistinct: 1,
      leftOccurrences: 3,
      rightOccurrences: 2,
    });
    expect(
      comparison.rows.find((row) => row.sequence === "AAAK")?.leftPositions,
    ).toEqual([
      { start: 1, end: 4 },
      { start: 5, end: 8 },
    ]);
  });

  it("copies the visible comparison with parameters as tab-delimited text", () => {
    const comparison = compareTheoreticalTrypsinDigests(
      "AAAKLEFTK",
      "AAAKNOVELK",
      settings,
    );
    const tsv = theoreticalDigestTsv({
      rows: comparison.rows,
      leftAccession: "LEFT",
      rightAccession: "RIGHT",
      leftLabel: "Database A",
      rightLabel: "Database B",
      settings,
      leftDetectedPeptides: ["AAAK"],
    });
    expect(tsv).toContain("Monoisotopic Neutral Mass (Da)");
    expect(tsv).toContain("Shared\tAAAK");
    expect(tsv).toContain("After K/R, except before P");
    expect(tsv).toContain("Database A Position(s)");
    expect(tsv).toContain("Detected in Database A");
    expect(tsv).toContain("Yes\tNo");
  });
});
