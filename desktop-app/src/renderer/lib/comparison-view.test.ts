import { describe, expect, it } from "vitest";

import {
  buildNormalizedAlignment,
  buildPeptideCrosswalk,
  compareBestCandidate,
  getOldProteinGroupKey,
  normalizeComparisonSides,
  summarizeDetectedPeptides,
  summarizeReviewDecisions,
} from "./comparison-view";
import {
  buildPeptidePairMetrics,
  type BlastHsp,
  type ComparisonRow,
  type PeptideEvidence,
  type ProteinGroup,
} from "./domain";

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

function hsp(oldProtein: ProteinGroup, newProtein: ProteinGroup): BlastHsp {
  return {
    id: "hsp",
    direction: "old-to-new",
    oldStart: 1,
    oldEnd: oldProtein.length,
    newStart: 1,
    newEnd: newProtein.length,
    oldAligned: oldProtein.sequence,
    newAligned: newProtein.sequence,
    identity: 80,
    positiveSimilarity: 80,
    alignedLength: oldProtein.length,
    identicalResidues: oldProtein.length - 1,
    positiveResidues: oldProtein.length - 1,
    gaps: 0,
    gapOpenings: 0,
    eValue: 1e-10,
    bitScore: 100,
    selected: true,
  };
}

function comparison(
  oldProtein: ProteinGroup | undefined,
  newProtein: ProteinGroup | undefined,
  overrides: Partial<ComparisonRow> = {},
): ComparisonRow {
  const alignment =
    oldProtein && newProtein ? hsp(oldProtein, newProtein) : undefined;
  return {
    id: `${oldProtein?.id ?? "none"}:${newProtein?.id ?? "none"}`,
    oldProtein,
    newProtein,
    candidateBasis: alignment ? ["blast-old-to-new"] : [],
    metrics: alignment
      ? {
          identity: 80,
          positiveSimilarity: 80,
          oldCoverage: 60,
          newCoverage: 40,
          alignedLength: alignment.alignedLength,
          bitScore: 100,
          eValue: 1e-10,
          primaryHspId: alignment.id,
          selectedHspIds: [alignment.id],
          hsps: [alignment],
          metricDirection: "old-to-new",
        }
      : undefined,
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact: false,
    sequencePass: false,
    sharedPeptidePass: false,
    mappablePass: false,
    classification: "unique",
    reviewStatus: "unreviewed",
    reviewNote: "",
    ...overrides,
  };
}

describe("comparison view helpers", () => {
  it("summarizes distinct detected peptides across Old and New searches", () => {
    const oldProteins = [
      protein("old", "OLD-1", "ABCDE", [
        peptide("SHARED", 1),
        peptide("OLDONLY", 2),
      ]),
      protein("old", "OLD-2", "FGHIJ", [peptide("SHARED", 1)]),
    ];
    const newProteins = [
      protein("new", "NEW-1", "ABCDE", [
        peptide("SHARED", 1),
        peptide("NEWONLY", 2),
      ]),
    ];

    expect(summarizeDetectedPeptides(oldProteins, newProteins)).toEqual({
      oldTotal: 2,
      newTotal: 2,
      oldUnique: 1,
      newUnique: 1,
    });
  });

  it("summarizes reviewed decisions into displayed categories", () => {
    const oldProtein = protein("old", "OLD", "ABCDE");
    const newProtein = protein("new", "NEW", "ABXDE");
    const statuses = [
      "exact-match",
      "equivalent",
      "unique",
      "unreviewed",
      "needs-review",
      "needs-review",
    ] as const;
    const rows = statuses.map((reviewStatus, index) => {
      const candidate = comparison(oldProtein, newProtein, {
        id: `decision-${index}`,
        reviewStatus,
      });
      return {
        ...candidate,
        peptideMetrics: {
          ...candidate.peptideMetrics,
          sharedDetectedCount:
            reviewStatus === "unreviewed"
              ? 1
              : reviewStatus === "needs-review" && index === 5
                ? 2
                : 0,
        },
      };
    });

    expect(summarizeReviewDecisions(rows)).toEqual({
      exactMatch: 1,
      equivalent: 1,
      unique: 1,
      unreviewed: 1,
      needsReview: 1,
    });
  });

  it("presents normalized Old and New proteins and metrics", () => {
    const oldProtein = protein("old", "OLD", "ABCDE");
    const newProtein = protein("new", "NEW", "ABXDE");
    const row = comparison(oldProtein, newProtein);

    expect(normalizeComparisonSides(row)).toMatchObject({
      oldProtein,
      newProtein,
      oldCoverage: 60,
      newCoverage: 40,
      evidenceBasis: "old",
    });
    expect(getOldProteinGroupKey(row)).toBe("OLD");
  });

  it("keeps rows without an Old candidate in separate fallback groups", () => {
    const first = comparison(undefined, protein("new", "NEW-1", "ABC"), {
      id: "first",
    });
    const second = comparison(undefined, protein("new", "NEW-2", "ABC"), {
      id: "second",
    });
    expect(getOldProteinGroupKey(first)).not.toBe(
      getOldProteinGroupKey(second),
    );
  });

  it("orders candidates by assessment and shared containment", () => {
    const oldProtein = protein("old", "OLD", "ABCDE");
    const newProtein = protein("new", "NEW", "ABXDE");
    const exact = comparison(oldProtein, newProtein, {
      id: "exact",
      classification: "exact",
    });
    const likelyHigh = comparison(oldProtein, newProtein, {
      id: "likely-high",
      classification: "likely-equivalent",
      peptideMetrics: {
        ...buildPeptidePairMetrics(oldProtein, newProtein),
        sharedContainmentPercent: 90,
      },
    });
    const likelyLow = comparison(oldProtein, newProtein, {
      id: "likely-low",
      classification: "likely-equivalent",
      peptideMetrics: {
        ...buildPeptidePairMetrics(oldProtein, newProtein),
        sharedContainmentPercent: 50,
      },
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
  });

  it("tracks Old and New peptide spans independently in refined alignment", () => {
    const oldProtein = protein("old", "OLD", "ABCDE", [peptide("BC", 2)]);
    const newProtein = protein("new", "NEW", "ABXDE", [peptide("XD", 3)]);
    const alignment = buildNormalizedAlignment(
      comparison(oldProtein, newProtein),
    );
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
