import { it, expect } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { similarDefaults } from "../shared/fasta-results";
import type { BatchProject, BatchProtein, BatchHit } from "../shared/batch";
import {
  createReviewEvent,
  indexReviews,
  scopeKey,
  type ReviewChange,
} from "../shared/batch-review";
import { runBatch } from "./batch-project";

function fixture(): BatchProject {
  const protein: BatchProtein = {
    accession: "QUERY",
    key: "0:1",
    database: "A",
    name: "Test",
    sequence: "MMMMMK",
    length: 6,
    identifier: "QUERY",
    header: "QUERY",
    db: "",
    gene: "",
    organism: "",
    taxonomy: "",
    version: "",
    existence: "",
  };
  function hit(database: string, rank: number): BatchHit {
    return {
      rank,
      target: {
        ...protein,
        database,
        key: database + rank,
        accession: "P" + rank,
      },
      shared: 1,
      queryTotal: 1,
      targetTotal: 1,
      hsps: [],
      queryCoverage: 100,
      targetCoverage: 100,
    };
  }
  return {
    id: randomUUID(),
    kind: "theoretical",
    version: 1,
    title: "Test",
    created: "2026-12-01",
    count: 2,
    appVersion: "0.8.0",
    blastVersion: "test",
    limit: 25,
    settings: similarDefaults,
    preview: {
      csv: "inputs.csv",
      csvHash: "test",
      databases: ["A", "B"].map((label) => ({
        label,
        file: label,
        hash: label,
        count: 3,
      })),
      warnings: [],
      rows: [0, 1].map((row) => ({
        input: {
          row,
          id: "001",
          accession: "QUERY",
          name: "",
          gene: "",
          sequence: "",
          source: "",
          original: {},
        },
        reason: "Ready",
        candidates: [protein],
        selected: [protein.key],
      })),
    },
    queries: [
      {
        row: 0,
        protein,
        hits: [hit("A", 1), hit("B", 1), hit("B", 2), hit("B", 3)],
      },
      { row: 1, protein, hits: [] },
    ],
  };
}
const accept: ReviewChange = {
  row: 0,
  queryKey: "0:1",
  database: "B",
  targetKey: "B1",
  decision: "accepted",
  preferred: true,
  note: "Original",
  analyst: "Test",
};
function record(project: BatchProject, changes: Partial<ReviewChange> = {}) {
  const event = createReviewEvent(
    project,
    {
      action: "review",
      id: project.id,
      revision: project.reviewHistory?.length ?? 0,
      change: { ...accept, ...changes },
    },
    "0.8.1",
  );
  (project.reviewHistory ??= []).push(event);
  return event;
}
it("keeps query rows, database choices and BLAST ranking independent", () => {
  const p = fixture();
  const read = () => indexReviews(p).get(scopeKey(p.queries[0], "B"))!;
  expect(read().status).toBe("Needs reconciliation");
  record(p);
  record(p, { database: "A", targetKey: "A1" });
  const change = record(p, { targetKey: "B2" });
  expect(change).toMatchObject({
    preferredBefore: "P1",
    preferredAfter: "P2",
    number: 3,
  });
  expect(read().status).toBe("Accepted");
  expect(read().preferred?.rank).toBe(2);
  expect(read().accepted.map((h) => h.rank)).toEqual([1, 2]);
  expect(read().hits.map((h) => h.rank)).toEqual([1, 2, 3]);
  expect(indexReviews(p).get(scopeKey(p.queries[1], "B"))?.status).toBe(
    "Needs reconciliation",
  );
  record(p, { targetKey: "B3", decision: "pending", preferred: false });
  expect(read().status).toBe("Needs reconciliation");
  record(p, { targetKey: "B3", decision: "rejected", preferred: false });
  expect(read().status).toBe("Accepted");
  record(p, { targetKey: "B2", decision: "distinct", preferred: false });
  expect(read().preferred).toBeUndefined();
  expect(read().accepted).toHaveLength(1);
  expect(
    indexReviews(p).get(scopeKey(p.queries[0], "A"))?.preferred?.target.key,
  ).toBe("A1");
});
it("prevents contradictory decisions, allows no hits and reopens a conclusion", () => {
  const p = fixture();
  const none = {
    targetKey: undefined,
    decision: "none",
    preferred: false,
  } as const;
  expect(() => record(p, { decision: "distinct" })).toThrow(/accepted/);
  expect(() => record(p, { targetKey: "A1" })).toThrow(/valid candidate/);
  record(p, { ...none, row: 1 });
  expect(indexReviews(p).get(scopeKey(p.queries[1], "B"))?.status).toBe(
    "No acceptable counterpart",
  );
  record(p, none);
  expect(() => record(p)).toThrow(/Reopen/);
  record(p, { ...none, decision: "open" });
  record(p);
  expect(() => record(p, none)).toThrow(/flagged/);
  record(p, { decision: "pending", preferred: false });
  expect(() => record(p, none)).toThrow(/flagged/);
  record(p, { decision: "rejected", preferred: false });
  record(p, none);
  expect(p.reviewHistory).toHaveLength(7);
});
it("saves v0.8.0 reviews atomically, keeps note changes, and preserves the digest at each save", async () => {
  const p = fixture();
  const directory = await mkdtemp(join(tmpdir(), "batch-review-"));
  const run = async (request: import("../shared/batch").BatchRequest) => {
    const result = await runBatch(
      { mode: "batch", request, directory, appVersion: "0.8.1" },
      new AbortController().signal,
      () => {},
    );
    if (!("queries" in result)) throw Error();
    return result;
  };
  try {
    await writeFile(join(directory, p.id + ".json"), JSON.stringify(p));
    const first = {
      action: "review",
      id: p.id,
      revision: 0,
      change: accept,
    } as const;
    const saved = await run(first);
    expect(saved.queries).toEqual(p.queries);
    await expect(run(first)).rejects.toThrow(/changed/);
    await run({
      action: "digest",
      id: p.id,
      settings: { ...similarDefaults, minimumLength: 7 },
    });
    await run({
      ...first,
      revision: 1,
      change: { ...accept, note: "Revised" },
    });
    const restored = await run({ action: "load", id: p.id });
    expect(restored.reviewHistory?.[0]).toEqual(saved.reviewHistory?.[0]);
    expect(restored.reviewHistory?.[1]).toMatchObject({
      previousNote: "Original",
      note: "Revised",
      shared: 0,
      settings: { minimumLength: 7 },
    });
    expect(restored.reviewHistory?.[0]).toMatchObject({
      shared: 1,
      settings: { minimumLength: 5 },
    });
    expect(restored.appVersion).toBe("0.8.0");
    expect(restored.reviewHistory?.[0].at).toMatch(/Z$/);
    expect(
      indexReviews(restored).get(scopeKey(restored.queries[0], "B"))?.preferred
        ?.rank,
    ).toBe(1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
