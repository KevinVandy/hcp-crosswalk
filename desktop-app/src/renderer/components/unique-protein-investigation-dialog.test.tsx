// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { UniqueProteinInvestigationDialog } from "./unique-protein-investigation-dialog";
import type { DesktopApi, UniqueProteinInvestigationResult } from "@shared/ipc";

afterEach(() => cleanup());

it("runs a New-to-Old batch investigation and displays undetected Old matches", async () => {
  const writeText = vi.fn(async (_value: string) => undefined);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const files = [
    { path: "C:\\new.fasta", name: "new.fasta", size: 100 },
    { path: "C:\\old.fasta", name: "old.fasta", size: 100 },
  ];
  const result: UniqueProteinInvestigationResult = {
    id: "investigation-1",
    sourceSide: "new",
    targetKind: "project-old",
    sourceLabel: "New DB",
    targetLabel: "Old DB",
    sourceFastaFileName: "new.fasta",
    targetFastaFileName: "old.fasta",
    sourceFastaSha256: "new-hash",
    targetFastaSha256: "old-hash",
    generatedAt: "2026-09-21T00:00:00.000Z",
    targetEntryCount: 500,
    uniqueGroupCount: 1,
    queriedMemberCount: 1,
    parameters: { task: "blastp", maxTargetSequences: 5 },
    groups: [
      {
        proteinId: "new-group",
        representativeAccession: "NEW1",
        groupedAccessions: ["NEW1"],
        proteinName: "New unique protein",
        detectedPeptideCount: 1,
        missingSourceAccessions: [],
        members: [
          {
            accession: "NEW1",
            name: "New unique protein",
            length: 100,
            mappedDetectedPeptides: ["PEPTIDE"],
            hits: [
              {
                queryAccession: "NEW1",
                targetAccession: "OLD_UNDETECTED",
                targetIdentifier: "OLD_UNDETECTED_CRIGR",
                targetName: "Undetected Old homolog",
                targetDescription: "Undetected Old homolog",
                targetLength: 100,
                targetStatus: "not-detected",
                targetProteinGroupAccessions: [],
                identity: 99,
                queryCoverage: 100,
                targetCoverage: 100,
                eValue: 1e-50,
                bitScore: 300,
                mappedDetectedPeptides: 1,
                conservedDetectedPeptides: 1,
                querySpecificDetectedPeptides: 0,
                interpretation:
                  "Strong undetected Old-database homolog; all mapped New detected peptides are conserved.",
              },
            ],
          },
        ],
        bestHit: undefined,
      },
    ],
  };
  result.groups[0]!.bestHit = result.groups[0]!.members[0]!.hits[0];
  const removeProgress = vi.fn();
  const api = {
    selectInputFile: vi.fn(async () => files.shift()),
    runUniqueProteinInvestigation: vi.fn(async () => result),
    onUniqueProteinInvestigationProgress: vi.fn(() => removeProgress),
    closeUniqueProteinInvestigation: vi.fn(async () => undefined),
    cancelUniqueProteinInvestigation: vi.fn(async () => true),
  } as unknown as DesktopApi;
  Object.defineProperty(window, "hcpCrosswalk", {
    configurable: true,
    value: api,
  });

  render(
    <UniqueProteinInvestigationDialog
      open
      onOpenChange={vi.fn()}
      comparisonId="comparison-1"
      sourceSide="new"
      labels={{ old: "Old DB", new: "New DB" }}
    />,
  );

  const chooseButtons = screen.getAllByRole("button", { name: "Choose FASTA" });
  fireEvent.click(chooseButtons[0]!);
  await waitFor(() => expect(api.selectInputFile).toHaveBeenCalledTimes(1));
  fireEvent.click(chooseButtons[1]!);
  await waitFor(() => expect(api.selectInputFile).toHaveBeenCalledTimes(2));
  fireEvent.click(
    screen.getByRole("button", { name: "Run batch BLAST investigation" }),
  );

  expect((await screen.findAllByText("OLD_UNDETECTED")).length).toBeGreaterThan(
    0,
  );
  expect(screen.getAllByText("Not detected").length).toBeGreaterThan(0);
  expect(
    screen.getByText("Why table and inspected alignment metrics can differ"),
  ).toBeTruthy();
  expect(screen.getAllByText("Batch identity").length).toBeGreaterThan(0);
  expect(screen.getAllByText("New unique protein").length).toBeGreaterThan(0);
  expect(
    screen.getByText(/all mapped New detected peptides are conserved/),
  ).toBeTruthy();
  expect(api.runUniqueProteinInvestigation).toHaveBeenCalledWith(
    "comparison-1",
    "new",
    "C:\\new.fasta",
    "C:\\old.fasta",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Copy visible table for Excel" }),
  );
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  expect(writeText.mock.calls[0]![0]).toContain(
    "New DB Representative\tNew DB Protein Name\tMembers",
  );
  expect(writeText.mock.calls[0]![0]).toContain(
    "NEW1\tNew unique protein\t1\tOLD_UNDETECTED",
  );

  fireEvent.click(
    screen.getByRole("button", { name: "Copy matches for Excel" }),
  );
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
  expect(writeText.mock.calls[1]![0]).toContain(
    "New DB Member\tOld DB Match\tOld DB Protein Name",
  );
  expect(writeText.mock.calls[1]![0]).toContain("Batch-screening Identity (%)");
});
