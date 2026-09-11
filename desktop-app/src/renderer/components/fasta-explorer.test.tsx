// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { FastaExplorer } from "./fasta-explorer";
import type { DesktopApi } from "@shared/ipc";

afterEach(() => cleanup());

it("loads and searches two FASTA files in standalone mode", async () => {
  const files = [
    { path: "C:\\old.fasta", name: "old.fasta", size: 100 },
    { path: "C:\\new.fasta", name: "new.fasta", size: 200 },
  ];
  const api = {
    selectInputFile: vi.fn(async () => files.shift()),
    loadFastaExplorer: vi.fn(async () => ({
      id: "session",
      oldFileName: "old.fasta",
      newFileName: "new.fasta",
      oldEntries: 10,
      newEntries: 20,
      oldWarnings: [],
      newWarnings: [],
      projectConnected: false,
      labels: { old: "Old DB", new: "New DB" },
    })),
    searchFastaExplorer: vi.fn(async () => ({
      total: 1,
      offset: 0,
      entries: [
        {
          side: "old" as const,
          accession: "G3IA12",
          identifier: "G3IA12_CRIGR",
          name: "Example protein",
          description: "Example protein OS=Cricetulus griseus",
          length: 123,
          detected: false,
          detectedPeptides: [],
        },
      ],
    })),
    closeFastaExplorer: vi.fn(async () => undefined),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(<FastaExplorer />);
  fireEvent.click(screen.getByRole("button", { name: /Old FASTA/ }));
  fireEvent.click(screen.getByRole("button", { name: /New FASTA/ }));
  await waitFor(() => expect(api.selectInputFile).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Load FASTA files" }));
  await screen.findByText("Standalone theoretical comparison");
  fireEvent.change(
    screen.getByLabelText("Search FASTA accessions and headers"),
    {
      target: { value: "G3IA12" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Search both" }));
  expect(await screen.findByText("G3IA12")).toBeTruthy();
  expect(api.loadFastaExplorer).toHaveBeenCalledWith(
    "C:\\old.fasta",
    "C:\\new.fasta",
    undefined,
    { old: "old", new: "new" },
  );
});
