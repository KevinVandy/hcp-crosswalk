import { it, expect } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readProteinList, describeProtein, resolveInputs } from "./batch-input";
import { parseFasta } from "./proteinpilot";
import { runBatch, listBatches } from "./batch-project";
import { similarDefaults } from "../shared/fasta-results";
import { calculateDigests, type BatchQuery } from "../shared/batch";
import { appendMatches } from "./batch-search";

const [a, b] = Array.from(
  parseFasta(
    Buffer.from(
      ">sp|A1|NAME_X Kinase, alpha OS=Mus musculus OX=10090 GN=X1 PE=1 SV=2\nMMMMMKMMMMMKAAAAAK\n>tr|A2|NAME2_X Kinase beta OS=Species X OX=4\nMMMMMKAAAAAK\n",
    ),
  ).proteins.values(),
  (p, i) => describeProtein(p, "A", "0:" + i),
);
it("retains raw fields, quoted values, leading zeros, duplicate rows and unresolved entries", () => {
  const inputs = readProteinList(
    '\uFEFFInput ID,Protein Accession,Protein Name,Notes\r\n001,A1,,"A,B"\r\n002,missing,,\r\n003,,"Kinase, alpha",\r\n004,,Kinase,\r\n005,A1,,',
  );
  const { rows } = resolveInputs(inputs, [[a, b]], ["A"]);
  expect(inputs[0]).toMatchObject({ id: "001", original: { Notes: "A,B" } });
  expect(rows.map((r) => r.selected.length)).toEqual([1, 0, 1, 0, 1]);
  expect(rows[3].candidates).toHaveLength(2);
  expect(a).toMatchObject({
    name: "Kinase, alpha",
    organism: "Mus musculus",
    db: "sp",
    taxonomy: "10090",
    gene: "X1",
    existence: "1",
    version: "2",
  });
  expect(b.gene).toBe("");
});
it("requires a choice for changed sequences and respects source and explicit sequence", () => {
  const rows = resolveInputs(
    readProteinList(
      "Protein Accession,Source Database,Sequence\nA1,,\nA1,B,\nA1,,MKQQQQK\nA1,Other,",
    ),
    [[a], [{ ...b, accession: "A1", database: "B", key: "1:0" }]],
    ["A", "B"],
  ).rows;
  expect(rows.map((r) => r.selected)).toEqual([[], ["1:0"], ["csv:2"], []]);
  expect(rows[0].reason).toBe("Different sequences");
});
it("keeps the first HSP and qcovs, merges overlap and recalculates counts without another search", () => {
  const queries: BatchQuery[] = [{ protein: a, row: 0, hits: [] }];
  const record =
    "q0 t0 18 12 100 100 6 6 6 0 0 0 1 6 1 6 1e-5 22 MMMMMK MMMMMK 67".replaceAll(
      " ",
      "\t",
    );
  appendMatches(record + "\n" + record, queries, [b], [{ id: "0" }], 25);
  calculateDigests(queries, similarDefaults);
  expect(queries[0].hits[0]).toMatchObject({
    rank: 1,
    queryCoverage: 67,
    targetCoverage: 50,
    shared: 2,
    queryTotal: 2,
    targetTotal: 2,
  });
  calculateDigests(queries, { ...similarDefaults, countOccurrences: true });
  expect(queries[0].hits[0]).toMatchObject({
    shared: 2,
    queryTotal: 3,
    targetTotal: 2,
  });
});

it.skipIf(!process.env.BATCH_TEST_CSV)(
  "round trips a local CSV through bundled BLAST and reloads without FASTA",
  async () => {
    const env = process.env;
    const directory = await mkdtemp(join(tmpdir(), "batch-test-"));
    const setup = {
      csv: env.BATCH_TEST_CSV!,
      sources: [
        { path: env.BATCH_TEST_A!, label: "A" },
        ...(env.BATCH_TEST_B ? [{ path: env.BATCH_TEST_B, label: "B" }] : []),
      ],
    };
    const job = {
      mode: "batch" as const,
      directory,
      bin: env.BATCH_TEST_BIN,
      appVersion: "test",
    };
    const signal = new AbortController().signal;
    try {
      const preview = await runBatch(
        { ...job, request: { action: "preview", setup } },
        signal,
        console.log,
      );
      if (!("rows" in preview)) throw Error();
      console.log(
        "Resolution",
        Object.fromEntries(
          [...new Set(preview.rows.map((r) => r.reason))].map((reason) => [
            reason,
            preview.rows.filter((r) => r.reason === reason).length,
          ]),
        ),
      );
      const project = await runBatch(
        {
          ...job,
          request: {
            action: "run",
            setup,
            hashes: [preview.csvHash, ...preview.databases.map((d) => d.hash)],
            selections: preview.rows.map((r) => r.selected),
            title: "Test",
            limit: 25,
            settings: similarDefaults,
          },
        },
        signal,
        console.log,
      );
      if (!("queries" in project)) throw Error();
      expect(project.count).toBeGreaterThan(0);
      expect(
        project.queries.every((q) =>
          q.hits.every(
            (h) =>
              h.queryCoverage <= 100 &&
              h.targetCoverage <= 100 &&
              h.shared <= h.queryTotal &&
              h.shared <= h.targetTotal,
          ),
        ),
      ).toBe(true);
      console.log(
        "Queries",
        project.count,
        "hits",
        project.queries.flatMap((q) => q.hits).length,
        project.preview.databases.map((db) => ({
          db: db.label,
          matched: project.queries.filter((q) =>
            q.hits.some((h) => h.target.database === db.label),
          ).length,
          identical: project.queries.filter((q) =>
            q.hits.some(
              (h) =>
                h.target.database === db.label &&
                h.target.sequence === q.protein.sequence,
            ),
          ).length,
        })),
      );
      const check = project.queries.find(
        (q) => q.protein.accession === "G3IA12",
      );
      if (check)
        console.log(
          "Check",
          check.hits
            .filter((h) =>
              ["A0A8C2MC57", "A0A3L7H5L6"].includes(h.target.accession),
            )
            .map((h) => [h.target.accession, h.shared, h.queryTotal, h.rank]),
        );
      expect(await listBatches(directory)).toHaveLength(1);
      const loaded = await runBatch(
        { ...job, request: { action: "load", id: project.id } },
        signal,
        console.log,
      );
      expect(loaded).toEqual(project);
      const updated = await runBatch(
        {
          ...job,
          request: {
            action: "digest",
            id: project.id,
            settings: { ...similarDefaults, minimumLength: 6 },
          },
        },
        signal,
        console.log,
      );
      expect("queries" in updated && updated.queries.length).toBe(
        project.count,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  300000,
);
