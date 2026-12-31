// @vitest-environment jsdom
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { DesktopApi } from "@shared/ipc";
import { similarDefaults } from "@shared/fasta-results";
import type { BatchProject, BatchProtein, BatchPreview } from "@shared/batch";
import { BatchWorkspace } from "./batch-workspace";
import { BatchTable } from "./batch-table";
import { createReviewEvent, type ReviewRequest } from "@shared/batch-review";

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => cleanup());
it("sorts and filters before pagination and copies the entire filtered table", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
  render(
    <BatchTable
      rows={Array.from({ length: 34 }, (_, i) => i + 1)}
      rowKey={String}
      columns={[{ label: "Length", value: (n) => n, numeric: true }]}
    />,
  );
  fireEvent.click(screen.getByText("Next"));
  expect(screen.getByText(/26–34/)).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Length min"), {
    target: { value: "5" },
  });
  fireEvent.click(screen.getByText(/Length ↕/));
  fireEvent.click(screen.getByText(/Length ↑/));
  fireEvent.click(screen.getByText("Copy filtered table"));
  expect(writeText.mock.calls[0]).toEqual([
    ["Length", ...Array.from({ length: 30 }, (_, i) => 34 - i)].join("\r\n"),
  ]);
});
it("requires confirmation for missing rows, runs one database, and inspects saved BLAST results and peptides", async () => {
  const protein: BatchProtein = {
    accession: "ABC",
    identifier: "ABC_X",
    key: "0:0",
    name: "Example alpha",
    sequence: "MAAAAK",
    length: 6,
    database: "FASTA A",
    db: "sp",
    gene: "",
    taxonomy: "",
    existence: "",
    version: "",
    organism: "",
    header: "sp|ABC|ABC_X Example alpha",
  };
  const preview: BatchPreview = {
    csv: "list.csv",
    csvHash: "hash",
    databases: [{ file: "A.fasta", label: "FASTA A", count: 1, hash: "x" }],
    warnings: [],
    rows: ["ABC", "missing"].map((accession, row) => ({
      input: {
        row,
        id: "00" + row,
        accession,
        name: "",
        source: "",
        sequence: "",
        gene: "",
        original: { accession },
      },
      reason: row ? "Missing accession or name" : "Ready",
      candidates: row ? [] : [protein],
      selected: row ? [] : [protein.key],
    })),
  };
  const project: BatchProject = {
    kind: "theoretical",
    version: 1,
    id: "project",
    title: "Test project",
    created: new Date().toISOString(),
    blastVersion: "test",
    appVersion: "test",
    count: 1,
    preview,
    settings: similarDefaults,
    limit: 25,
    queries: [
      {
        row: 0,
        protein,
        hits: [
          {
            target: protein,
            rank: 1,
            shared: 1,
            queryTotal: 1,
            targetTotal: 1,
            queryCoverage: 100,
            targetCoverage: 100,
            hsps: [
              {
                id: "a",
                direction: "old-to-new",
                oldStart: 1,
                oldEnd: 6,
                newStart: 1,
                newEnd: 6,
                oldAligned: protein.sequence,
                newAligned: protein.sequence,
                identity: 100,
                positiveSimilarity: 100,
                alignedLength: 6,
                identicalResidues: 6,
                positiveResidues: 6,
                gaps: 0,
                gapOpenings: 0,
                eValue: 0,
                bitScore: 10,
                selected: false,
              },
            ],
          },
        ],
      },
    ],
  };
  const batch = vi
    .fn()
    .mockResolvedValueOnce(preview)
    .mockResolvedValueOnce(project);
  const history: NonNullable<BatchProject["reviewHistory"]> = [];
  const exportBatchReport = vi.fn().mockResolvedValue({ canceled: true });
  const saveBatchReview = vi.fn(async (request: ReviewRequest) => {
    const event = createReviewEvent(
      { ...project, reviewHistory: history },
      request,
      "0.8.2",
    );
    history.push(event);
    return event;
  });
  window.hcpCrosswalk = {
    exportBatchReport,
    saveBatchReview,
    batch,
    selectInputFile: vi
      .fn()
      .mockResolvedValueOnce({ path: "list.csv", name: "list.csv" })
      .mockResolvedValueOnce({ path: "A.fasta", name: "A.fasta" }),
    onBatchProgress: () => () => {},
  } as unknown as DesktopApi;
  const onSaved = vi.fn();
  render(<BatchWorkspace onSaved={onSaved} />);
  fireEvent.click(screen.getByText("Protein list CSV"));
  await screen.findByText("list.csv");
  fireEvent.click(screen.getByText("Database A FASTA"));
  await screen.findByText("A.fasta");
  fireEvent.click(screen.getByText("Review input sequences"));
  const run = await screen.findByText("Run batch BLAST");
  expect(run.hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByLabelText(/Keep 1 unselected/));
  fireEvent.click(run);
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith("project"));
  expect(batch.mock.calls[1][0].selections).toEqual([["0:0"], []]);
  fireEvent.click(screen.getByText("All candidate pairs"));
  fireEvent.click(screen.getByText("Inspect"));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getByText("Database BLASTP")).toBeTruthy();
  expect(dialog.getByText("MAAAAK")).toBeTruthy();
  expect(dialog.queryByText(/detected peptide/)).toBeNull();
  fireEvent.change(dialog.getByRole("combobox", { name: "Decision" }), {
    target: { value: "accepted" },
  });
  fireEvent.click(dialog.getByLabelText(/Preferred match for/));
  fireEvent.change(dialog.getByLabelText("Audit notes"), {
    target: { value: "First decision" },
  });
  saveBatchReview.mockRejectedValueOnce(new Error("Write failed"));
  fireEvent.click(dialog.getByText("Save review and close"));
  expect(await dialog.findByText("Write failed")).toBeTruthy();
  fireEvent.click(dialog.getByText("Save review and close"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(saveBatchReview.mock.calls[1][0].change).toMatchObject({
    preferred: true,
    note: "First decision",
    decision: "accepted",
  });
  expect(screen.getByText("Reconciliation · 0 pending")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Hide self-matches"));
  expect(screen.queryByText("Inspect")).toBeNull();
  fireEvent.click(screen.getByText("Reconciliation · 0 pending"));
  fireEvent.click(screen.getByText("Review"));
  const review = within(await screen.findByRole("dialog"));
  fireEvent.change(review.getByRole("combobox", { name: "Decision" }), {
    target: { value: "none" },
  });
  expect(review.getByText("Save review").hasAttribute("disabled")).toBe(true);
  vi.spyOn(window, "confirm").mockReturnValueOnce(true);
  fireEvent.click(review.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByText("Audit history (1)"));
  expect(screen.getByText("First decision")).toBeTruthy();
  fireEvent.click(screen.getByText("All candidate pairs"));
  fireEvent.click(screen.getByLabelText("Hide self-matches"));
  fireEvent.click(screen.getByLabelText("Zero shared only"));
  expect(screen.queryByLabelText(/Review decision for/)).toBeNull();
  fireEvent.click(screen.getByLabelText("Zero shared only"));
  const menu = screen.getByLabelText(
    /Review decision for/,
  ) as HTMLSelectElement;
  expect(menu.value).toBe("accepted");
  vi.mocked(window.confirm)
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true)
    .mockReturnValueOnce(true);
  fireEvent.change(menu, { target: { value: "distinct" } });
  expect(history.length).toBe(1);
  saveBatchReview.mockRejectedValueOnce(new Error("Write failed"));
  fireEvent.change(menu, { target: { value: "distinct" } });
  await waitFor(() => expect(menu.disabled).toBe(false));
  expect(menu.value).toBe("accepted");
  fireEvent.change(menu, { target: { value: "distinct" } });
  await waitFor(() => expect(menu.value).toBe("distinct"));
  expect(history[1]).toMatchObject({
    previous: "accepted",
    decision: "distinct",
    entryMethod: "table",
    note: "First decision",
    preferred: false,
  });
  expect(screen.getByText("Reconciliation · 1 pending")).toBeTruthy();
  fireEvent.click(screen.getByText("Export Excel report"));
  await waitFor(() =>
    expect(exportBatchReport).toHaveBeenCalledWith(
      "project",
      "Test project",
      2,
    ),
  );
  vi.restoreAllMocks();
});
