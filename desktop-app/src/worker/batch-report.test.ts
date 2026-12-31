import { it, expect } from "vitest";
import ExcelJS from "exceljs";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readProteinList, resolveInputs, describeProtein } from "./batch-input";
import { parseFasta } from "./proteinpilot";
import { appendMatches } from "./batch-search";
import { calculateDigests, type BatchProject } from "../shared/batch";
import { createReviewEvent } from "../shared/batch-review";
import { similarDefaults } from "../shared/fasta-results";
import { writeBatchReport } from "./batch-report";

function sample(): BatchProject {
  const proteins = Array.from(
    parseFasta(
      Buffer.from(
        ">sp|A1|ONE_X First OS=Species X OX=4 GN=One PE=1 SV=2\nMMMMMKMMMMMK\n>tr|A2|TWO_X Second OS=Species X OX=4\nAAAAAK\n",
      ),
    ).proteins.values(),
    (p, i) => describeProtein(p, "A", "0:" + i),
  );
  const rows = resolveInputs(
    readProteinList(
      "Input ID,Accession,Notes\n001,A1,=2+2\n001,A2,Other\n003,missing,",
    ),
    [proteins],
    ["A"],
  ).rows;
  const p: BatchProject = {
    kind: "theoretical",
    id: "test",
    version: 1,
    title: "Report",
    appVersion: "0.8.0",
    created: "2026-11-01",
    count: 2,
    limit: 25,
    blastVersion: "test",
    settings: { ...similarDefaults, countOccurrences: true },
    preview: {
      csv: "test.csv",
      csvHash: "abc",
      databases: [{ file: "test.fa", hash: "abcd", label: "A", count: 2 }],
      warnings: ["Example"],
      rows,
    },
    queries: proteins.map((protein, row) => ({ protein, row, hits: [] })),
  };
  appendMatches(
    [
      "q0 t0 12 12 100 100 6 6 6 0 0 0 1 6 1 6 1e-5 22 MMMMMK MMMMMK 50",
      "q0 t1 12 6 0 0 6 0 0 6 0 0 1 6 1 6 2 10 MMMMMK AAAAAK 50",
    ]
      .join("\n")
      .replaceAll(" ", "\t"),
    p.queries,
    proteins,
    [{ id: "0" }, { id: "1" }],
    25,
  );
  calculateDigests(p.queries, p.settings);
  return p;
}
async function check(p: BatchProject) {
  const dir = await mkdtemp(join(tmpdir(), "report-test-"));
  try {
    const path = join(dir, "test.xlsx");
    const before = structuredClone(p);
    await writeBatchReport(
      p,
      path,
      "0.8.2",
      new AbortController().signal,
      () => {},
    );
    expect(p).toEqual(before);
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(path);
    expect(book.worksheets).toHaveLength(11);
    for (const sheet of book.worksheets) {
      expect(sheet.views[0].state).toBe("frozen");
      if (sheet.rowCount > 1) expect(sheet.autoFilter).toBeTruthy();
    }
    return (tab: string, row: number, column?: string) => {
      const sheet = book.getWorksheet(tab)!;
      if (!column) return sheet.rowCount;
      const headers = sheet.getRow(1).values as string[];
      const index = headers.indexOf(column);
      expect(index, column).toBeGreaterThan(0);
      return sheet.getRow(row).getCell(index).value;
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
it("reports an unreviewed comparison with a missing input, a no-hit query, a zero-shared pair and repeated peptides", async () => {
  const p = sample();
  const cell = await check(p);
  expect(cell("Input List", 2, "Input ID")).toBe("001");
  expect(cell("Input List", 2, "CSV · Notes")).toBe("=2+2");
  expect(cell("Input List", 4, "Selected queries")).toBe(0);
  expect(cell("Reconciliation", 3, "BLAST best")).toBe("No hit");
  expect(cell("All Candidates", 2, "Query coverage %")).toBe(0.5);
  expect(cell("All Candidates", 3, "Shared peptides")).toBe(0);
  expect(cell("Shared Peptides", 2, "Counted")).toBe(2);
  expect(cell("Shared Peptides", 2, "Query positions")).toBe("1-6; 7-12");
  expect(cell("Audit History", 1)).toBe(1);
  expect(cell("Preferred Matches", 1)).toBe(1);
});
it("exports decisions, note revisions, preferred matches and digest snapshots independently of rank", async () => {
  const p = sample();
  p.reviewHistory = [];
  for (const [n, key] of ["0:0", "0:1", "0:1"].entries()) {
    p.reviewHistory.push(
      createReviewEvent(
        p,
        {
          action: "review",
          id: p.id,
          revision: n,
          change: {
            row: 0,
            queryKey: "0:0",
            database: "A",
            targetKey: key,
            preferred: true,
            decision: "accepted",
            analyst: "AB",
            note: "Note " + n,
            entryMethod: n ? "inspection" : "table",
          },
        },
        "0.8.2",
      ),
    );
  }
  p.settings = { ...p.settings, countOccurrences: false };
  calculateDigests(p.queries, p.settings);
  const cell = await check(p);
  expect(cell("Preferred Matches", 2, "BLAST rank")).toBe(2);
  expect(cell("Accepted Matches", 2)).toBe(3);
  expect(cell("Reconciliation", 2, "BLAST best")).toBe("A1");
  expect(cell("Reconciliation", 2, "Preferred")).toBe("A2");
  expect(cell("Audit History", 4, "Previous notes")).toBe("Note 1");
  expect(cell("Audit History", 2, "Entered via")).toBe("Candidate table");
  expect(cell("Audit History", 2, "Shared peptides")).toBe(2);
  expect(cell("Shared Peptides", 2, "Counted")).toBe(1);
});
it("leaves an existing workbook intact after failed or canceled export", async () => {
  const dir = await mkdtemp(join(tmpdir(), "export-error-"));
  try {
    const path = join(dir, "test.xlsx");
    await writeFile(path, "existing");
    const p = sample();
    p.queries[0].hits[0].shared = 5;
    await expect(
      writeBatchReport(
        p,
        path,
        "0.8.2",
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow(/disagree/);
    await expect(
      writeBatchReport(p, path, "0.8.2", AbortSignal.abort(), () => {}),
    ).rejects.toThrow();
    expect(await readFile(path, "utf8")).toBe("existing");
    expect(await readdir(dir)).toEqual(["test.xlsx"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
