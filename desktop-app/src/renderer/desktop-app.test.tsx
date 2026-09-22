// @vitest-environment jsdom

import { afterEach, beforeAll, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { DesktopApp } from "@/desktop-app";
import type { DesktopApi } from "@shared/ipc";

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach(() => cleanup());

function diagnostics() {
  return {
    appVersion: "0.5.0",
    platform: "win32" as const,
    architecture: "x64",
    dataDirectory: "C:\\data",
    blast: { available: true, version: "test", message: "ready" },
  };
}

it("toggles the comparisons sidebar from the title-bar menu button", () => {
  const removeListener = vi.fn();
  const api = {
    listComparisons: vi.fn(async () => []),
    diagnostics: vi.fn(async () => ({
      appVersion: "0.1.4",
      platform: "linux",
      architecture: "x64",
      dataDirectory: "/tmp/hcp-crosswalk",
      blast: {
        available: true,
        version: "test",
        message: "ready",
      },
    })),
    onNewComparison: vi.fn(() => removeListener),
    onAnalysisProgress: vi.fn(() => removeListener),
    getUpdateState: vi.fn(async () => ({
      status: "idle",
      currentVersion: "0.1.4",
    })),
    onUpdateState: vi.fn(() => removeListener),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(<DesktopApp />);

  expect(screen.getByRole("complementary")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Hide comparisons sidebar" }),
  );
  expect(screen.queryByRole("complementary")).toBeNull();

  fireEvent.click(
    screen.getByRole("button", { name: "Show comparisons sidebar" }),
  );
  expect(screen.getByRole("complementary")).toBeTruthy();
});

it("reviews ProteinPilot normalization before enabling comparison", async () => {
  window.location.hash = "/new";
  const removeListener = vi.fn();
  const selections = [
    { path: "C:\\old.txt", name: "old.txt", size: 100 },
    { path: "C:\\new.txt", name: "new.txt", size: 100 },
    { path: "C:\\old.fasta", name: "old.fasta", size: 200 },
    { path: "C:\\new.fasta", name: "new.fasta", size: 200 },
  ];
  const preview = {
    format: "proteinpilot" as const,
    settings: {
      confidenceThreshold: 95,
      minimumPeptideLength: 6,
      confidenceInclusive: true as const,
      intensityAggregation: "mean" as const,
      upstreamFiltered: true,
      upstreamFilteringNote: "Product proteins removed upstream.",
    },
    old: {
      side: "old" as const,
      resultFileName: "old.txt",
      fastaFileName: "old.fasta",
      rowsRead: 10,
      confidenceAcceptedRows: 8,
      shortPeptideRows: 1,
      acceptedChoRows: 5,
      reverseDecoyRows: 1,
      nonFastaRows: 1,
      mixedAssignmentRows: 1,
      fastaEntries: 2,
      fastaChoEntries: 2,
      sequenceMismatchRows: 0,
      reviewItemCount: 1,
    },
    new: {
      side: "new" as const,
      resultFileName: "new.txt",
      fastaFileName: "new.fasta",
      rowsRead: 12,
      confidenceAcceptedRows: 9,
      shortPeptideRows: 1,
      acceptedChoRows: 6,
      reverseDecoyRows: 1,
      nonFastaRows: 0,
      mixedAssignmentRows: 0,
      fastaEntries: 3,
      fastaChoEntries: 3,
      sequenceMismatchRows: 0,
      reviewItemCount: 0,
    },
    reviewItems: [
      {
        id: "old:mixed:1",
        side: "old" as const,
        kind: "mixed-assignment" as const,
        accessionField: "sp|CHO1|CHO1_CRIGR; sp|MOUSE1|MOUSE1_MOUSE",
        names: "CHO and mouse keratin",
        choAccessions: ["CHO1"],
        externalAccessions: ["MOUSE1"],
        rowCount: 2,
        distinctPeptideCount: 1,
        suggestedCategory: "common-contaminant" as const,
        suggestedDisposition: "exclude-evidence" as const,
      },
    ],
  };
  const api = {
    listComparisons: vi.fn(async () => []),
    diagnostics: vi.fn(async () => diagnostics()),
    onNewComparison: vi.fn(() => removeListener),
    onAnalysisProgress: vi.fn(() => removeListener),
    getUpdateState: vi.fn(async () => ({
      status: "idle",
      currentVersion: "0.5.0",
    })),
    onUpdateState: vi.fn(() => removeListener),
    selectInputFile: vi.fn(async () => selections.shift()),
    previewNormalization: vi.fn(async () => preview),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(<DesktopApp />);
  fireEvent.click(
    screen.getByRole("button", { name: "ProteinPilot Peptide Summary" }),
  );
  for (const label of [
    "Database A search results",
    "Database B search results",
    "old clean FASTA",
    "new clean FASTA",
  ]) {
    fireEvent.click(screen.getByText(label).closest("button")!);
    await waitFor(() => expect(api.selectInputFile).toHaveBeenCalled());
  }
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByLabelText("Upstream filtering description"), {
    target: { value: "Product proteins removed upstream." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Review normalization" }));
  expect(await screen.findByText("Flagged protein assignments")).toBeTruthy();
  expect(screen.getByText("Reported protein name / description")).toBeTruthy();
  expect(screen.getByText("CHO and mouse keratin")).toBeTruthy();
  expect(
    (
      screen.getByRole("button", {
        name: "Run comparison",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Confirm all suggested exclusions" }),
  );
  expect(
    (
      screen.getByRole("button", {
        name: "Run comparison",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(false);
}, 15_000);
