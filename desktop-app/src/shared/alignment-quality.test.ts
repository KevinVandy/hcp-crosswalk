import { describe, expect, it } from "vitest";

import {
  alignmentQualityWarnings,
  summarizeAlignmentStrings,
} from "./alignment-quality";
import type { PairMetrics } from "./domain";

const rawMetrics: PairMetrics = {
  identity: 84.1,
  positiveSimilarity: 90,
  oldCoverage: 53.2,
  newCoverage: 31.8,
  alignedLength: 100,
  bitScore: 200,
  eValue: 1e-20,
  selectedHspIds: ["hsp"],
  hsps: [],
  metricDirection: "pairwise",
};

describe("alignment transparency diagnostics", () => {
  it("summarizes complete displayed residue pairs independently of BLAST", () => {
    expect(summarizeAlignmentStrings("AB-CDE", "ABXCDE", 5, 6)).toEqual({
      identity: 100,
      alignedResidues: 5,
      exactResidues: 5,
      gaps: 1,
      oldCoverage: 100,
      newCoverage: 100 * (5 / 6),
    });
  });

  it("adds advisory warnings without changing either metric set", () => {
    const complete = {
      identity: 14.4,
      alignedResidues: 200,
      exactResidues: 29,
      gaps: 125,
      oldCoverage: 79.3,
      newCoverage: 48.2,
      sharedPeptidesAligned: 1,
    };
    const warnings = alignmentQualityWarnings(rawMetrics, complete, 3);
    expect(warnings.map((warning) => warning.code)).toEqual([
      "identity-divergence",
      "gap-heavy-complete-alignment",
      "shared-peptide-coordinate-loss",
    ]);
    expect(rawMetrics.identity).toBe(84.1);
    expect(complete.identity).toBe(14.4);
  });
});
