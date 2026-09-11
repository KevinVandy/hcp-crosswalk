import { expect, it } from "vitest";

import type { BlastHsp } from "./domain";
import { buildFullLengthBlastAlignment } from "./refined-alignment";

it("retains terminal residues outside a BLAST HSP", () => {
  const hsp: BlastHsp = {
    id: "hsp",
    direction: "pairwise",
    oldStart: 3,
    oldEnd: 7,
    newStart: 1,
    newEnd: 5,
    oldAligned: "ABCDE",
    newAligned: "ABCDE",
    identity: 100,
    positiveSimilarity: 100,
    alignedLength: 5,
    identicalResidues: 5,
    positiveResidues: 5,
    gaps: 0,
    gapOpenings: 0,
    eValue: 0,
    bitScore: 10,
    selected: true,
  };
  const alignment = buildFullLengthBlastAlignment("XXABCDEYY", "ABCDE", [hsp]);
  expect(alignment.oldAligned).toBe("XXABCDEYY");
  expect(alignment.newAligned).toBe("--ABCDE--");
  expect(alignment.oldAligned.replaceAll("-", "")).toBe("XXABCDEYY");
  expect(alignment.newAligned.replaceAll("-", "")).toBe("ABCDE");
});
