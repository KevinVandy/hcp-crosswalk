// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { AlignmentView, FastaExplorer } from "./fasta-explorer";
import type { DesktopApi, FastaExplorerAlignment } from "@shared/ipc";

afterEach(() => cleanup());

it("loads and searches two FASTA files in standalone mode", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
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
    getFastaExplorerDetails: vi.fn(async () => [
      {
        side: "old" as const,
        accession: "G3IA12",
        identifier: "G3IA12_CRIGR",
        name: "Example protein",
        description: "Example protein OS=Cricetulus griseus",
        header: "sp|G3IA12|G3IA12_CRIGR Example protein",
        sequence: "MPEPTIDE",
        fasta: ">sp|G3IA12|G3IA12_CRIGR Example protein\nMPEPTIDE\n",
        length: 8,
        detected: false,
        detectedPeptides: [],
      },
    ]),
    closeFastaExplorer: vi.fn(async () => undefined),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(<FastaExplorer />);
  fireEvent.click(screen.getByRole("button", { name: /Database A FASTA/ }));
  fireEvent.click(screen.getByRole("button", { name: /Database B FASTA/ }));
  await waitFor(() => expect(api.selectInputFile).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole("button", { name: "Load FASTA files" }));
  await screen.findByText("Standalone theoretical comparison");
  fireEvent.change(screen.getByLabelText("FASTA search terms"), {
    target: { value: 'G3IA12 or "transforming growth factor"' },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search both" }));
  expect(await screen.findByText("G3IA12")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Copy accession G3IA12" }),
  );
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("G3IA12"));
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Select G3IA12 for copying" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Copy FASTA entries" }));
  await waitFor(() =>
    expect(writeText).toHaveBeenCalledWith(
      ">sp|G3IA12|G3IA12_CRIGR Example protein\nMPEPTIDE\n",
    ),
  );
  expect(api.loadFastaExplorer).toHaveBeenCalledWith(
    "C:\\old.fasta",
    "C:\\new.fasta",
    undefined,
    { old: "old", new: "new" },
  );
  expect(api.searchFastaExplorer).toHaveBeenCalledWith(
    "session",
    expect.objectContaining({
      query: 'G3IA12 or "transforming growth factor"',
      side: "both",
      field: "all-text",
    }),
  );
  expect(screen.queryByLabelText("Match method")).toBeNull();
  expect(screen.queryByLabelText("Multiple-term logic")).toBeNull();
  expect(screen.getByText(/AND is evaluated before OR/)).toBeTruthy();
});

it("labels and exports a publication-quality FASTA alignment", async () => {
  const entry = (side: "old" | "new", accession: string) => ({
    side,
    accession,
    identifier: accession,
    name: accession,
    description: accession,
    length: 6,
    detected: true,
    detectedPeptides: ["AB"],
  });
  const alignment: FastaExplorerAlignment = {
    left: entry("old", "G3IA12"),
    right: entry("new", "A0A8C2MC57"),
    identity: 84.1,
    positiveSimilarity: 90,
    leftCoverage: 53.2,
    rightCoverage: 31.8,
    eValue: 1e-20,
    bitScore: 200,
    method: {
      name: "Sensitive pairwise BLAST",
      queryAccession: "G3IA12",
      subjectAccession: "A0A8C2MC57",
      parameters: { matrix: "BLOSUM45", wordSize: 2 },
    },
    completeStatistics: {
      identity: 14.4,
      leftCoverage: 79.3,
      rightCoverage: 48.2,
      alignedResidues: 5,
      gaps: 1,
    },
    qualityWarnings: [
      {
        code: "identity-divergence",
        title: "BLAST and complete-display identity differ substantially",
        message: "Inspect the complete alignment.",
      },
    ],
    fullLength: {
      leftAligned: "AB-CDE",
      rightAligned: "ABXCDE",
      warnings: [],
    },
    hsps: [],
  };
  const onExportFigure = vi.fn().mockResolvedValue(true);
  render(
    <AlignmentView
      alignment={alignment}
      labels={{ old: "UniProt Old", new: "UniProt New" }}
      onExportFigure={onExportFigure}
    />,
  );

  expect(screen.getByText("BLAST HSP metrics")).toBeTruthy();
  expect(screen.getByText("Complete-display metrics")).toBeTruthy();
  expect(screen.getAllByText(/G3IA12/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/^G3IA12$/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/^A0A8C2MC57$/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/^FASTA accession$/)).toHaveLength(2);
  expect(screen.getByText(/BLOSUM45/)).toBeTruthy();
  expect(
    screen.getByText(/This advisory does not reject the alignment/),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Export SVG figure" }));
  await waitFor(() => expect(onExportFigure).toHaveBeenCalledOnce());
  const [svg, fileName] = onExportFigure.mock.calls[0]!;
  expect(fileName).toBe(
    "HCP-Crosswalk-G3IA12-vs-A0A8C2MC57-fasta-explorer.svg",
  );
  expect(svg).toContain("UniProt Old FASTA record: G3IA12");
  expect(svg).toContain("UniProt New FASTA record: A0A8C2MC57");
  expect(svg).toContain(">G3IA12</text>");
  expect(svg).toContain(">A0A8C2MC57</text>");
  expect(svg).toContain("BLAST HSP —");
  expect(svg).toContain("Complete display —");
  expect(svg).toContain('stroke="#C62828"');
  expect(svg).toContain('stroke="#1565C0"');
});
