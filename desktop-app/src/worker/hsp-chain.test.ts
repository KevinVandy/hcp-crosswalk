import { describe, expect, it } from "vitest";

import type { BlastHsp } from "../shared/domain";
import { aggregateHsps, selectHspChain } from "./hsp-chain";

function hsp(
  id: string,
  oldStart: number,
  oldEnd: number,
  newStart: number,
  newEnd: number,
  bitScore: number,
): BlastHsp {
  const length = oldEnd - oldStart + 1;
  return {
    id,
    direction: "old-to-new",
    oldStart,
    oldEnd,
    newStart,
    newEnd,
    oldAligned: "A".repeat(length),
    newAligned: "A".repeat(length),
    identity: 100,
    positiveSimilarity: 100,
    alignedLength: length,
    identicalResidues: length,
    positiveResidues: length,
    gaps: 0,
    gapOpenings: 0,
    eValue: 1e-10,
    bitScore,
    selected: false,
  };
}

describe("BLAST HSP chaining", () => {
  it("selects the strongest monotonic non-overlapping chain", () => {
    const first = hsp("first", 10, 30, 20, 40, 80);
    const second = hsp("second", 50, 80, 70, 100, 90);
    const overlapping = hsp("overlap", 20, 70, 30, 80, 120);
    const selected = selectHspChain([overlapping, second, first]);
    expect(
      selected.filter((entry) => entry.selected).map((entry) => entry.id),
    ).toEqual(["first", "second"]);
    expect(selected.find((entry) => entry.id === "overlap")?.selected).toBe(
      false,
    );
  });

  it("aggregates coverage by interval union and preserves alternate HSPs", () => {
    const metrics = aggregateHsps(
      [
        hsp("first", 1, 20, 11, 30, 80),
        hsp("second", 41, 60, 51, 70, 70),
        hsp("alternate", 10, 50, 20, 60, 90),
      ],
      100,
      100,
      "old-to-new",
    )!;
    expect(metrics.selectedHspIds).toEqual(["first", "second"]);
    expect(metrics.oldCoverage).toBe(40);
    expect(metrics.newCoverage).toBe(40);
    expect(metrics.hsps).toHaveLength(3);
  });
});
