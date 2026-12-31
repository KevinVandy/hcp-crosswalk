import { expect, it } from "vitest";
import {
  applyResultView,
  similarDefaults,
  similarRows,
  type ResultField,
  type ResultRow,
} from "./fasta-results";
import { theoreticalTrypsinDigest } from "./theoretical-digest";

const hit = (
  accession: string,
  side: "old" | "new",
  name: string,
  length: number,
  identity: number,
  queryCoverage: number,
): ResultRow => ({
  accession,
  side,
  name,
  length,
  identifier: accession,
  description: name,
  detected: true,
  detectedPeptides: ["UNRELATED"],
  similarity: { identity, queryCoverage, bitScore: 10, eValue: 0 },
});
const rows = similarRows(
  "AAAAKAAAAKCCCCR",
  [
    hit("Z", "new", "Beta", 15, 70.06, 99),
    hit("A", "old", "Alpha", 12, 95, 20),
  ],
  ["AAAAKAAAAKCCCCR", "CCCCRMMMMMKK"],
  similarDefaults,
);
const labels = { old: "Zeta", new: "Alpha" };

it("counts exact sequences once, retains every position and ignores experimental evidence", () => {
  expect(rows.map((row) => row.count)).toEqual([2, 1]);
  expect(rows[0].shared?.[0].leftPositions).toEqual([
    { start: 1, end: 5 },
    { start: 6, end: 10 },
  ]);
  const [repeats] = similarRows("AAAAKAAAAKAAAAK", [rows[0]], ["AAAAKAAAAK"], {
    ...similarDefaults,
    countOccurrences: true,
  });
  expect(repeats.count).toBe(2);
  expect(repeats.shared).toHaveLength(1);
  expect(
    similarRows("AAAIK", [rows[0]], ["AAALK"], similarDefaults)[0].count,
  ).toBe(0);
});

it("allows missed cleavages before filtering by length and retains the original zero-miss default", () => {
  const digest = (maximumMissedCleavages?: number) =>
    theoreticalTrypsinDigest("AAKBBRCCC", {
      ...similarDefaults,
      maximumMissedCleavages,
    }).map((p) => p.sequence);
  expect(digest()).toEqual([]);
  expect(digest(1)).toEqual(["AAKBBR", "BBRCCC"]);
  expect(digest(2)).toEqual(["AAKBBR", "AAKBBRCCC", "BBRCCC"]);
  expect(
    theoreticalTrypsinDigest("AAAAKPEPTR", similarDefaults).map(
      (p) => p.sequence,
    ),
  ).toEqual(["AAAAKPEPTR"]);
  expect(
    theoreticalTrypsinDigest("AAAAKPEPTR", {
      ...similarDefaults,
      cleaveBeforeProline: true,
    }).map((p) => p.sequence),
  ).toEqual(["AAAAK", "PEPTR"]);
});

it("sorts each field numerically or by label without changing BLAST ranks or tie order", () => {
  const first: Record<ResultField, string> = {
    name: "A",
    accession: "A",
    length: "A",
    database: "Z",
    identity: "Z",
    queryCoverage: "A",
    count: "A",
  };
  for (const field of Object.keys(first) as ResultField[]) {
    expect(
      applyResultView(rows, labels, { sort: { field, descending: false } })[0]
        .accession,
    ).toBe(first[field]);
    expect(
      applyResultView(rows, labels, { sort: { field, descending: true } })[1]
        .accession,
    ).toBe(first[field]);
  }
  expect(applyResultView(rows, labels).map((row) => row.rank)).toEqual([1, 2]);
  expect(
    applyResultView(
      rows.map((row) => ({ ...row, count: 0 })),
      labels,
      { sort: { field: "count", descending: true } },
    ).map((row) => row.rank),
  ).toEqual([1, 2]);
});

it("combines inclusive filters, including exact zero and displayed percentage boundaries", () => {
  expect(
    applyResultView(rows, labels, {
      filters: {
        name: "ET",
        accession: "z",
        database: "new",
        lengthMin: "15",
        lengthMax: "15",
        identityMin: "70.1",
        identityMax: "70.1",
        queryCoverageMin: "99",
        queryCoverageMax: "99",
        countMin: "2",
        countMax: "2",
      },
    }),
  ).toEqual([rows[0]]);
  for (const filters of [
    { countMax: "0" },
    { identityMin: "98" },
    { queryCoverageMax: "19" },
    { lengthMax: "10" },
    { database: "new", name: "alpha" },
    { accession: "Q" },
  ])
    expect(applyResultView(rows, labels, { filters })).toEqual([]);
});
