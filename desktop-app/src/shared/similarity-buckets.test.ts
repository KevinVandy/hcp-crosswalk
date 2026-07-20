import { describe, expect, it } from "vitest";

import { getSimilarityBucket } from "./similarity-buckets";

describe("similarity score buckets", () => {
  it.each([
    [undefined, "no-score"],
    [Number.NaN, "no-score"],
    [100, "exact"],
    [99.9, "95-to-100"],
    [95, "95-to-100"],
    [94.9, "90-to-95"],
    [90, "90-to-95"],
    [89.9, "80-to-90"],
    [80, "80-to-90"],
    [79.9, "50-to-80"],
    [50, "50-to-80"],
    [49.9, "under-50"],
  ])("places %s in %s", (value, expected) => {
    expect(getSimilarityBucket(value)).toBe(expected);
  });
});
