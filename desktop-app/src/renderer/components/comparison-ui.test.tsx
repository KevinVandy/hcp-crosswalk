// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { ComparisonDetailSheet } from "@/components/comparison-detail-sheet";
import { ComparisonTable } from "@/components/comparison-table";
import { PeptideEvidenceTable } from "@/components/peptide-evidence-table";
import { buildPeptideEvidenceTsv } from "@/components/peptide-evidence-table";
import { ProteinDashboard } from "@/components/protein-dashboard";
import { SequenceAlignment } from "@/components/sequence-alignment";
import { representativeAccession } from "@/components/unique-proteins-dialog";
import type {
  ComparisonProject,
  ComparisonRow,
  PeptideEvidence,
  ProteinGroup,
} from "@/lib/domain";
import {
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
} from "@/lib/domain";
import {
  alignmentEvidenceFingerprint,
  summarizeSavedAlignment,
} from "@shared/alignment-rescue";

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.setPointerCapture = vi.fn();
  HTMLElement.prototype.releasePointerCapture = vi.fn();
  Element.prototype.getAnimations = vi.fn(() => []);
});

afterEach(() => cleanup());

function peptide(
  sequence: string,
  start: number,
  area: number,
): PeptideEvidence {
  return {
    key: `${sequence}:${start}`,
    sequence,
    modifiedSequence: sequence,
    start,
    end: start + sequence.length - 1,
    totalArea: area,
    proteotypic: true,
  };
}

function protein(
  side: "old" | "new",
  id: string,
  sequence: string,
  peptides: PeptideEvidence[] = [],
): ProteinGroup {
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [id],
    names: [`${id} full protein name`],
    descriptions: [`${id} protein description`],
    preferredNames: [`${id} preferred`],
    peptides,
    peptideCount: peptides.length,
    totalArea: peptides.reduce((sum, item) => sum + item.totalArea, 0),
  };
}

function comparison(
  id: string,
  source: ProteinGroup,
  target: ProteinGroup,
  classification: ComparisonRow["classification"],
  peptidePercent: number,
): ComparisonRow {
  const oldProtein = source.side === "old" ? source : target;
  const newProtein = source.side === "new" ? source : target;
  const alignment = {
    id: `hsp:${id}`,
    direction:
      source.side === "old" ? ("old-to-new" as const) : ("new-to-old" as const),
    oldStart: 1,
    oldEnd: oldProtein.length,
    newStart: 1,
    newEnd: newProtein.length,
    oldAligned: oldProtein.sequence,
    newAligned: newProtein.sequence,
    identity: classification === "exact" ? 100 : 80,
    positiveSimilarity: 90,
    alignedLength: oldProtein.length,
    identicalResidues: oldProtein.length,
    positiveResidues: oldProtein.length,
    gaps: 0,
    gapOpenings: 0,
    eValue: 0,
    bitScore: 100,
    selected: true,
  };
  const peptideMetrics = buildPeptidePairMetrics(oldProtein, newProtein);
  return {
    id,
    oldProtein,
    newProtein,
    candidateBasis: [
      source.side === "old" ? "blast-old-to-new" : "blast-new-to-old",
    ],
    metrics: {
      identity: classification === "exact" ? 100 : 80,
      positiveSimilarity: 90,
      oldCoverage: 100,
      newCoverage: 90,
      alignedLength: oldProtein.length,
      bitScore: 100,
      eValue: 0,
      primaryHspId: alignment.id,
      selectedHspIds: [alignment.id],
      hsps: [alignment],
      metricDirection: alignment.direction,
    },
    peptideMetrics: {
      ...peptideMetrics,
      oldDetectedCount: Math.max(2, peptideMetrics.oldDetectedCount),
      newDetectedCount: Math.max(2, peptideMetrics.newDetectedCount),
      sharedDetectedCount: Math.max(2, peptideMetrics.sharedDetectedCount),
      sharedContainmentPercent: peptidePercent,
    },
    exact: classification === "exact",
    sequencePass: classification !== "unique",
    sharedPeptidePass: classification === "exact",
    mappablePass: classification !== "unique",
    classification,
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
}

function project(rows: ComparisonRow[]): ComparisonProject {
  const oldProteins = [
    ...new Map(
      rows
        .map((row) =>
          row.oldProtein
            ? ([row.oldProtein.id, row.oldProtein] as const)
            : undefined,
        )
        .filter(
          (entry): entry is [string, ProteinGroup] => entry !== undefined,
        ),
    ).values(),
  ];
  const newProteins = [
    ...new Map(
      rows
        .map((row) =>
          row.newProtein
            ? ([row.newProtein.id, row.newProtein] as const)
            : undefined,
        )
        .filter(
          (entry): entry is [string, ProteinGroup] => entry !== undefined,
        ),
    ).values(),
  ];
  return {
    version: 2,
    createdAt: new Date(0).toISOString(),
    engine: {
      name: "NCBI BLAST+",
      message: "test",
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "2.0" },
    settings: {
      minimumPeptides: 3,
      identityThreshold: 90,
      oldCoverageThreshold: 80,
      newCoverageThreshold: 80,
      minimumSharedPeptides: 3,
      minimumSharedPercent: 50,
      minimumMappablePeptides: 3,
      minimumMappablePercent: 50,
      requireAllSequenceGates: true,
      requireAllMappableGates: true,
      proteotypicOnly: false,
    },
    oldDatabase: {
      side: "old",
      summary: {
        fileName: "old.xlsx",
        sheetName: "Sheet1",
        rowsRead: 0,
        identifiedRows: 0,
        proteinsBeforeFilter: oldProteins.length,
        proteinsAfterFilter: oldProteins.length,
        sequenceGroups: oldProteins.length,
        warnings: [],
      },
      proteins: oldProteins,
    },
    newDatabase: {
      side: "new",
      summary: {
        fileName: "new.xlsx",
        sheetName: "Sheet1",
        rowsRead: 0,
        identifiedRows: 0,
        proteinsBeforeFilter: newProteins.length,
        proteinsAfterFilter: newProteins.length,
        sequenceGroups: newProteins.length,
        warnings: [],
      },
      proteins: newProteins,
    },
    counts: deriveCounts(rows),
    rows,
  };
}

describe("comparison table grouping", () => {
  it("advances and returns pages at 25, 50, and 100 rows per page", async () => {
    const rows = Array.from({ length: 101 }, (_, index) => {
      const suffix = String(index).padStart(3, "0");
      return comparison(
        `page-${suffix}`,
        protein("old", `OLD-PAGE-${suffix}`, "ABCDE"),
        protein("new", `NEW-PAGE-${suffix}`, "ABCDE"),
        "exact",
        100,
      );
    });
    render(<ComparisonTable project={project(rows)} onSelect={vi.fn()} />);

    for (const [size, pageCount] of [
      [25, 5],
      [50, 3],
      [100, 2],
    ] as const) {
      if (size !== 25) {
        fireEvent.click(
          screen.getByRole("combobox", { name: "Rows per page" }),
        );
        const option = screen.getByRole("option", { name: String(size) });
        fireEvent.pointerDown(option, { pointerType: "mouse", button: 0 });
        fireEvent.click(option);
      }
      await waitFor(() =>
        expect(screen.getByText(`Page 1 of ${pageCount}`)).toBeTruthy(),
      );
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      await waitFor(() =>
        expect(screen.getByText(`Page 2 of ${pageCount}`)).toBeTruthy(),
      );
      expect(
        (
          screen.getByRole("button", {
            name: "Previous",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      await waitFor(() =>
        expect(screen.getByText(`Page 1 of ${pageCount}`)).toBeTruthy(),
      );
    }
  }, 30_000);

  it("keeps the current page when a saved review updates project data", async () => {
    const rows = Array.from({ length: 30 }, (_, index) => {
      const suffix = String(index).padStart(3, "0");
      return comparison(
        `review-page-${suffix}`,
        protein("old", `OLD-REVIEW-${suffix}`, "ABCDE"),
        protein("new", `NEW-REVIEW-${suffix}`, "ABCDE"),
        "exact",
        100,
      );
    });
    const view = render(
      <ComparisonTable project={project(rows)} onSelect={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByText("Page 2 of 2")).toBeTruthy());

    view.rerender(
      <ComparisonTable
        project={project(
          rows.map((row, index) =>
            index === 25
              ? {
                  ...row,
                  reviewStatus: "equivalent",
                  reviewNote: "Saved from the inspection panel.",
                }
              : row,
          ),
        )}
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByText("Page 2 of 2")).toBeTruthy());
    expect(screen.getByText("OLD-REVIEW-025")).toBeTruthy();
  });

  it("numbers candidate pairs across pages and grouped rows", async () => {
    const rows = Array.from({ length: 27 }, (_, index) => {
      const suffix = String(index).padStart(3, "0");
      return comparison(
        `number-${suffix}`,
        protein("old", `OLD-NUMBER-${suffix}`, "ABCDE"),
        protein("new", `NEW-NUMBER-${suffix}`, "ABCDE"),
        "exact",
        100,
      );
    });
    const view = render(
      <ComparisonTable project={project(rows)} onSelect={vi.fn()} />,
    );

    expect(screen.getByLabelText("Comparison numbers 1")).toBeTruthy();
    expect(screen.getByLabelText("Comparison numbers 25")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Comparison numbers 26")).toBeTruthy(),
    );

    const sharedOld = protein("old", "OLD-GROUPED", "ABCDE");
    view.rerender(
      <ComparisonTable
        project={project(
          [0, 1, 2].map((index) =>
            comparison(
              `grouped-number-${index}`,
              sharedOld,
              protein("new", `NEW-GROUPED-${index}`, "ABCDE"),
              "exact",
              100,
            ),
          ),
        )}
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(screen.getByLabelText("Comparison numbers 1–3")).toBeTruthy(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    expect(screen.getByLabelText("Comparison number 1")).toBeTruthy();
    expect(screen.getByLabelText("Comparison number 3")).toBeTruthy();
  });

  it("marks and reopens the last inspected comparison", () => {
    const oldProtein = protein("old", "OLD-LAST", "ABCDE");
    const newProtein = protein("new", "NEW-LAST", "ABCDE");
    const inspected = comparison(
      "last-inspected",
      oldProtein,
      newProtein,
      "exact",
      100,
    );
    const onSelect = vi.fn();

    const view = render(
      <ComparisonTable
        project={project([inspected])}
        onSelect={onSelect}
        lastInspectedId="last-inspected"
      />,
    );

    expect(screen.getByText("Last inspected pair")).toBeTruthy();
    expect(screen.getByText("Contains last inspected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
    expect(onSelect).toHaveBeenCalledWith(inspected);

    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    expect(
      view.container.querySelector('[data-last-inspected="true"]'),
    ).toBeTruthy();
    expect(screen.getByText("Last inspected")).toBeTruthy();
  });

  it("starts with the routine LC-MS view and can restore zero-shared pairs", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const rows = [0, 1, 2].map((sharedDetectedCount) => {
      const row = comparison(
        `shared-${sharedDetectedCount}`,
        oldProtein,
        protein("new", `NEW-${sharedDetectedCount}`, "ABCDE"),
        "related",
        100,
      );
      return {
        ...row,
        peptideMetrics: {
          ...row.peptideMetrics,
          sharedDetectedCount,
        },
      };
    });

    render(<ComparisonTable project={project(rows)} onSelect={vi.fn()} />);

    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 2 comparison rows") === true,
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Filter by shared detected peptide count",
      }).textContent,
    ).toContain("Shared peptides > 0");
    expect(screen.queryByText("Shared detected peptide count")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Filter by Pair review queue" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Filter by Protein outcome" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 3 comparison rows") === true,
      ),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Filter by shared detected peptide count",
      }),
    );
    fireEvent.change(screen.getByRole("spinbutton", { name: "Peptides" }), {
      target: { value: "1" },
    });
    expect(
      screen.getByRole("button", {
        name: "Filter by shared detected peptide count",
      }).textContent,
    ).toContain("Shared peptides = 1");
    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 1 comparison rows") === true,
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Greater than" }));
    expect(
      screen.getByRole("button", {
        name: "Filter by shared detected peptide count",
      }).textContent,
    ).toContain("Shared peptides > 1");
  });

  it("selects filtered rows and exports XLSX by default", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");
    const comparisonProject = project([
      comparison("one", oldProtein, newProtein, "exact", 100),
    ]);
    const onExport = vi.fn();

    render(
      <ComparisonTable
        project={comparisonProject}
        onSelect={vi.fn()}
        onExport={onExport}
      />,
    );

    expect(
      screen.getByRole("combobox", { name: "Export format" }).textContent,
    ).toContain("XLSX");
    fireEvent.click(
      screen.getByRole("checkbox", {
        name: "Select up to 25 filtered comparisons for detailed PDF report",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Export XLSX" }));
    expect(onExport).toHaveBeenCalledWith("xlsx", {
      filteredIds: ["one"],
      selectedIds: ["one"],
    });
  });

  it("edits review decisions inline and reveals saved notes", async () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");
    const baseRow = comparison("one", oldProtein, newProtein, "exact", 100);
    const reviewedRow = {
      ...baseRow,
      reviewStatus: "equivalent" as const,
      reviewNote: "Confirmed against the historical sample.",
    };
    const onReview = vi.fn();

    render(
      <ComparisonTable
        project={project([reviewedRow])}
        onSelect={vi.fn()}
        onReview={onReview}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    const editableDecision = screen
      .getAllByRole("combobox", { name: /Review decision for/ })
      .find((element) => !(element as HTMLButtonElement).disabled);
    expect(editableDecision).toBeTruthy();
    fireEvent.click(editableDecision!);
    const uniqueOption = screen.getByRole("option", { name: "Unique" });
    fireEvent.pointerDown(uniqueOption, { pointerType: "mouse", button: 0 });
    fireEvent.click(uniqueOption);
    await waitFor(() =>
      expect(onReview).toHaveBeenCalledWith(
        "one",
        "unique",
        "Confirmed against the historical sample.",
      ),
    );

    fireEvent.focus(screen.getAllByLabelText("Show review note")[0]!);
    expect(
      await screen.findByText("Confirmed against the historical sample."),
    ).toBeTruthy();
  });

  it("filters comparisons by review decision and note presence", () => {
    const rows = [
      {
        ...comparison(
          "equivalent-with-note",
          protein("old", "OLD-1", "ABCDE"),
          protein("new", "NEW-1", "ABCDE"),
          "related",
          100,
        ),
        reviewStatus: "equivalent" as const,
        reviewNote: "Confirmed from historical evidence.",
      },
      {
        ...comparison(
          "equivalent-without-note",
          protein("old", "OLD-2", "ABCDE"),
          protein("new", "NEW-2", "ABCDE"),
          "related",
          100,
        ),
        reviewStatus: "equivalent" as const,
        reviewNote: "",
      },
      {
        ...comparison(
          "unique-without-note",
          protein("old", "OLD-3", "ABCDE"),
          protein("new", "NEW-3", "ABCDE"),
          "unique",
          100,
        ),
        reviewStatus: "unique" as const,
        reviewNote: "",
      },
    ];

    render(<ComparisonTable project={project(rows)} onSelect={vi.fn()} />);

    fireEvent.click(
      screen.getByRole("button", { name: "Filter by Review decision" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /Equivalent/ }));

    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 2 comparison rows") === true,
      ),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: "Filter by Review notes" }),
    );
    fireEvent.click(screen.getByRole("option", { name: /^Has notes/ }));

    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 1 comparison rows") === true,
      ),
    ).toBeTruthy();
    expect(screen.getByText("OLD-1")).toBeTruthy();
    expect(screen.queryByText("OLD-2")).toBeNull();
    expect(screen.queryByText("OLD-3")).toBeNull();
  });

  it("keeps expanded groups open when comparison data changes", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");
    const baseRow = comparison("one", oldProtein, newProtein, "exact", 100);
    const view = render(
      <ComparisonTable project={project([baseRow])} onSelect={vi.fn()} />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    expect(
      screen.getByRole("button", { name: "Collapse comparison group" }),
    ).toBeTruthy();

    view.rerender(
      <ComparisonTable
        project={project([
          {
            ...baseRow,
            reviewStatus: "unique",
            reviewNote: "Updated without closing the group.",
          },
        ])}
        onSelect={vi.fn()}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Collapse comparison group" }),
    ).toBeTruthy();
  });

  it("labels both toolbars and places peptide evidence before sequence metrics", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE", [
      peptide("ABC", 1, 10),
    ]);
    const newProtein = protein("new", "NEW-1", "ABCDE", [
      peptide("ABC", 1, 20),
    ]);

    render(
      <ComparisonTable
        project={project([
          comparison("one", oldProtein, newProtein, "exact", 100),
        ])}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByText("Filter by")).toBeTruthy();
    expect(screen.getByText("Group by")).toBeTruthy();
    expect(screen.getByText("Sort by")).toBeTruthy();
    expect(
      screen.queryByText("Facet counts update with other active filters"),
    ).toBeNull();
    const assessmentFilter = screen.getByRole("button", {
      name: "Filter by Assessment",
    });
    expect(
      assessmentFilter.querySelector('[aria-label="More information"]'),
    ).toBeNull();

    const headerElements = screen.getAllByRole("columnheader");
    const headers = headerElements.map((header) => header.textContent ?? "");
    const peptideHeader = headers.findIndex((header) =>
      header.includes("Shared detected"),
    );
    const assessmentHeader = headers.findIndex((header) =>
      header.includes("Assessment"),
    );
    const decisionHeader = headers.findIndex((header) =>
      header.includes("Decision"),
    );
    const identityHeader = headers.findIndex((header) =>
      header.includes("Identity"),
    );
    expect(assessmentHeader).toBeGreaterThan(-1);
    expect(decisionHeader).toBe(assessmentHeader + 1);
    expect(peptideHeader).toBeGreaterThan(-1);
    expect(peptideHeader).toBeLessThan(identityHeader);
    expect(headers.some((header) => header.includes("Coverage"))).toBe(false);
    expect(
      headers.some((header) => header.includes("Candidate evidence")),
    ).toBe(false);
    expect(headers.some((header) => header.includes("Report"))).toBe(false);
    expect(
      screen.getByRole("checkbox", {
        name: "Select up to 25 filtered comparisons for detailed PDF report",
      }),
    ).toBeTruthy();
    expect(headers.some((header) => header.includes("Actions"))).toBe(true);
    expect(headers.some((header) => header.includes("Details"))).toBe(false);
    const actionsHeader = headerElements.find((header) =>
      header.textContent?.includes("Actions"),
    );
    expect(actionsHeader?.dataset.pinned).toBeUndefined();
    expect(actionsHeader?.style.position).toBe("relative");
    expect(actionsHeader?.className).not.toContain("[0.97]");
    expect(actionsHeader?.className).not.toContain("backdrop-blur");
    expect(
      headerElements.filter((header) => header.dataset.pinned).length,
    ).toBe(1);
    expect(screen.getByText("#").closest("th")?.dataset.pinned).toBe("start");

    const comparisonRow = screen.getByText("NEW-1").closest("tr");
    expect(comparisonRow).toBeTruthy();
    const cells = Array.from(comparisonRow!.querySelectorAll("td"));
    expect(cells[0]?.dataset.pinned).toBe("start");
    expect(cells[6]?.textContent).toContain("2 shared");
    expect(cells[7]?.textContent).toContain("100%");
    expect(cells[8]?.dataset.pinned).toBeUndefined();
    expect(cells[8]?.style.position).toBe("relative");
    expect(cells[8]?.className).not.toContain("[0.97]");
    expect(cells[7]?.className).not.toContain("backdrop-blur");

    expect(screen.queryByRole("button", { name: "Full Sequence" })).toBeNull();
    const expandAll = screen.getByRole("button", {
      name: "Expand all Old protein groups",
    });
    const collapseAll = screen.getByRole("button", {
      name: "Collapse all Old protein groups",
    });
    expect((collapseAll as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(expandAll);
    expect(screen.getByRole("button", { name: "Full Sequence" })).toBeTruthy();
    fireEvent.click(collapseAll);
    expect(screen.queryByRole("button", { name: "Full Sequence" })).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    expect(screen.getByRole("button", { name: "Inspect" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Full Sequence" }));
    expect(screen.getByText("Full sequence explorer")).toBeTruthy();
  });

  it("controls multi-column sorting from the Sort by toolbar", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");

    render(
      <ComparisonTable
        project={project([
          comparison("one", oldProtein, newProtein, "exact", 100),
        ])}
        onSelect={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Change Shared detected sort to ascending",
      }),
    );
    expect(
      screen.getByRole("button", {
        name: "Change Shared detected sort to descending",
      }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reset sorting" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Add sort" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Identity sort" }));
    expect(
      screen.getByRole("button", {
        name: "Change Identity sort to ascending",
      }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Reset sorting" }));
    expect(
      screen.queryByRole("button", { name: "Remove Identity sort" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "Change Shared detected sort to ascending",
      }),
    ).toBeTruthy();
  });

  it("hides secondary evidence columns by default and controls visibility", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");

    render(
      <ComparisonTable
        project={project([
          comparison("one", oldProtein, newProtein, "exact", 100),
        ])}
        onSelect={vi.fn()}
      />,
    );

    const headerLabels = () =>
      screen
        .getAllByRole("columnheader")
        .map((header) => header.textContent ?? "");
    expect(headerLabels()).toHaveLength(9);

    fireEvent.click(screen.getByRole("button", { name: "Choose columns" }));
    const identityToggle = screen.getByRole("checkbox", { name: "Identity" });
    const candidateEvidenceToggle = screen.getByRole("checkbox", {
      name: "Candidate evidence",
    });
    const coverageToggle = screen.getByRole("checkbox", { name: "Coverage" });
    expect(identityToggle.getAttribute("aria-checked")).toBe("true");
    expect(candidateEvidenceToggle.getAttribute("aria-checked")).toBe("false");
    expect(coverageToggle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(identityToggle);
    expect(headerLabels().some((header) => header.includes("Identity"))).toBe(
      false,
    );
    expect(headerLabels()).toHaveLength(8);

    fireEvent.click(identityToggle);
    expect(headerLabels().some((header) => header.includes("Identity"))).toBe(
      true,
    );
    expect(headerLabels()).toHaveLength(9);

    fireEvent.click(candidateEvidenceToggle);
    fireEvent.click(coverageToggle);
    expect(
      headerLabels().some((header) => header.includes("Candidate evidence")),
    ).toBe(true);
    expect(headerLabels().some((header) => header.includes("Coverage"))).toBe(
      true,
    );
    expect(headerLabels()).toHaveLength(11);

    expect(
      screen
        .getByRole("button", { name: "Pin Actions to right" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.click(
      screen.getByRole("button", { name: "Pin Identity to left" }),
    );
    const pinnedIdentityHeader = screen
      .getAllByRole("columnheader")
      .find((header) => header.textContent?.includes("Identity"));
    expect(pinnedIdentityHeader?.dataset.pinned).toBe("start");
    expect(pinnedIdentityHeader?.style.position).toBe("sticky");

    fireEvent.click(screen.getByRole("button", { name: "Unpin Identity" }));
    const unpinnedIdentityHeader = screen
      .getAllByRole("columnheader")
      .find((header) => header.textContent?.includes("Identity"));
    expect(unpinnedIdentityHeader?.dataset.pinned).toBeUndefined();
  });

  it("uses normalized substring matching for global protein searches", () => {
    const alphaOld = protein("old", "ALPHA-KINASE", "ABCDE");
    const alphaNew = protein("new", "ALPHA-KINASE-NEW", "ABCDE");
    const betaOld = protein("old", "BETA-PROTEASE", "FGHIJ");
    const betaNew = protein("new", "BETA-PROTEASE-NEW", "FGHIJ");

    render(
      <ComparisonTable
        project={project([
          comparison("alpha", alphaOld, alphaNew, "exact", 100),
          comparison("beta", betaOld, betaNew, "exact", 100),
        ])}
        onSelect={vi.fn()}
      />,
    );

    fireEvent.change(
      screen.getByRole("textbox", { name: "Search protein comparisons" }),
      { target: { value: "alp kinse" } },
    );

    expect(screen.queryByText("ALPHA-KINASE")).toBeNull();
    expect(screen.getByText("No proteins match these filters.")).toBeTruthy();

    fireEvent.change(
      screen.getByRole("textbox", { name: "Search protein comparisons" }),
      { target: { value: "  ALPHA-KINASE  " } },
    );

    expect(screen.getByText("ALPHA-KINASE")).toBeTruthy();
    expect(screen.queryByText("BETA-PROTEASE")).toBeNull();
  });

  it("starts collapsed by Old protein and exposes candidates in biological order", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDEFGHIJ", [
      peptide("ABC", 1, 10),
    ]);
    const exactNew = protein("new", "NEW-EXACT", "ABCDEFGHIJ", [
      peptide("ABC", 1, 20),
    ]);
    const relatedNew = protein("new", "NEW-RELATED", "ABXDEFGHIJ", [
      peptide("ABX", 1, 30),
    ]);
    const rows = [
      comparison("related", relatedNew, oldProtein, "related", 100),
      comparison("exact", oldProtein, exactNew, "exact", 20),
    ];

    render(<ComparisonTable project={project(rows)} onSelect={vi.fn()} />);

    expect(
      screen.getByText(
        (_content, element) =>
          element?.tagName === "P" &&
          element.textContent?.includes("2 candidates") === true,
      ),
    ).toBeTruthy();
    expect(screen.getByText("NEW-EXACT")).toBeTruthy();
    expect(screen.queryByText("NEW-RELATED")).toBeNull();

    const parentRow = screen.getByText("NEW-EXACT").closest("tr");
    expect(parentRow).toBeTruthy();
    fireEvent.click(parentRow!);

    expect(screen.getAllByText("NEW-EXACT").length).toBeGreaterThan(0);
    expect(screen.getByText("NEW-RELATED")).toBeTruthy();
    const relatedRow = screen.getByText("NEW-RELATED").closest("tr");
    expect(relatedRow?.className).toContain("animate-in");
    expect(
      (relatedRow?.querySelector("td > div") as HTMLElement | null)?.style
        .paddingLeft,
    ).toBe("96px");
    expect(
      screen.getByRole("button", { name: "Collapse comparison group" }),
    ).toBeTruthy();
  });

  it("adds, reorders, removes, and resets grouping pills", () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const newProtein = protein("new", "NEW-1", "ABCDE");
    render(
      <ComparisonTable
        project={project([
          comparison("one", oldProtein, newProtein, "exact", 100),
        ])}
        onSelect={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Add group" }));
    fireEvent.click(screen.getByRole("button", { name: "Assessment" }));
    expect(
      screen.getByRole("button", {
        name: "Move Assessment grouping left",
      }),
    ).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Move Assessment grouping left",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove Old protein grouping",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reset grouping" }));

    expect(
      screen.getByRole("button", {
        name: "Remove Old protein grouping",
      }),
    ).toBeTruthy();
  });
});

describe("dashboard summaries", () => {
  it("records the pair that was open when the detail panel closes", async () => {
    const inspected = comparison(
      "dashboard-inspected",
      protein("old", "OLD-DASHBOARD", "ABCDE"),
      protein("new", "NEW-DASHBOARD", "ABCDE"),
      "exact",
      100,
    );
    render(
      <ProteinDashboard
        project={project([inspected])}
        onProjectChange={vi.fn()}
        onExportJson={vi.fn()}
        onNewProject={vi.fn()}
        exporting={false}
        saveState="saved"
        desktopShell
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Expand comparison group" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
    expect(screen.getByText("Protein comparison")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    await waitFor(() =>
      expect(screen.getByText("Last inspected pair")).toBeTruthy(),
    );
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("shows actionable reconciliation work and the three evidence charts", async () => {
    const oldProtein = protein("old", "OLD-1", "ABCDE");
    const rows = [0, 1, 2].map((sharedDetectedCount) => {
      const row = comparison(
        `summary-${sharedDetectedCount}`,
        oldProtein,
        protein("new", `NEW-${sharedDetectedCount}`, "ABCDE"),
        "related",
        100,
      );
      return {
        ...row,
        peptideMetrics: { ...row.peptideMetrics, sharedDetectedCount },
      };
    });

    render(
      <ProteinDashboard
        project={project(rows)}
        onProjectChange={vi.fn()}
        onExportJson={vi.fn()}
        onNewProject={vi.fn()}
        exporting={false}
        saveState="saved"
        desktopShell
      />,
    );

    const workCard = screen
      .getByText("Reconciliation work remaining")
      .closest('[data-slot="card"]');
    expect(workCard?.querySelector(".text-3xl")?.textContent).toBe("1");
    expect(workCard?.textContent).toContain(
      "protein group needs reconciliation",
    );
    expect(workCard?.textContent).toContain("1 affected comparison pair");
    expect(
      screen.getByText("Protein groups included in comparison"),
    ).toBeTruthy();
    expect(
      screen.getByText(/Eligible source groups with ≥1 qualifying peptide/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Removed by the minimum 3 distinct-peptide rule/),
    ).toBeTruthy();
    expect(screen.getByText("Database partition")).toBeTruthy();
    expect(screen.queryByText("Sequence only")).toBeNull();
    expect(screen.getByText("Current peptide summary")).toBeTruthy();
    expect(screen.queryByText("Best crosswalk assessment")).toBeNull();
    expect(screen.queryByText("Reviewed decisions summary")).toBeNull();
    expect(screen.getAllByText("Old total").length).toBeGreaterThan(0);
    expect(screen.getAllByText("New total").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Old unique").length).toBeGreaterThan(0);
    expect(screen.getAllByText("New unique").length).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Show affected proteins and pairs",
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Filter by Protein outcome" })
          .textContent,
      ).toContain("1"),
    );
  });

  it("monitors current unique protein groups and reveals their candidate pairs", async () => {
    const oldProtein = protein("old", "OLD-UNIQUE", "ABCDE", [
      peptide("ABC", 1, 100),
    ]);
    oldProtein.accessions = ["OLD-UNIQUE", "OLD-GROUP-MEMBER"];
    oldProtein.sourceGrouping = {
      origin: "search-engine",
      sourceFormat: "proteinpilot",
      representativeAccession: "OLD-UNIQUE",
    };
    const uniquePair = comparison(
      "unique-monitor-pair",
      oldProtein,
      protein("new", "NEW-UNIQUE", "ABXDE"),
      "related",
      0,
    );
    uniquePair.peptideMetrics = {
      ...uniquePair.peptideMetrics,
      sharedDetectedCount: 0,
      sharedSequences: [],
    };

    render(
      <ProteinDashboard
        project={project([uniquePair])}
        onProjectChange={vi.fn()}
        onExportJson={vi.fn()}
        onNewProject={vi.fn()}
        exporting={false}
        saveState="saved"
        desktopShell
      />,
    );

    expect(
      screen.getByRole("button", { name: "View current unique proteins" }),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "View current unique proteins" }),
    );
    expect(screen.getByText("Current unique protein groups")).toBeTruthy();
    expect(
      screen
        .getByTestId("unique-proteins-scroll-region")
        .className.includes("overflow-auto"),
    ).toBe(true);
    expect(screen.getByText("OLD-UNIQUE; OLD-GROUP-MEMBER")).toBeTruthy();
    expect(
      screen.getByText("All 1 candidate pair has 0 shared detected peptides"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show 1 pair" }));
    await waitFor(() =>
      expect(screen.queryByText("Current unique protein groups")).toBeNull(),
    );
    expect(
      (
        screen.getByRole("textbox", {
          name: "Search protein comparisons",
        }) as HTMLInputElement
      ).value,
    ).toBe("OLD-UNIQUE");
    expect(
      screen.getByText(
        (_content, element) =>
          element?.getAttribute("data-slot") === "card-description" &&
          element.textContent?.includes("· 1 comparison rows") === true,
      ),
    ).toBeTruthy();
  });

  it("uses one representative when an older project stored a grouped accession string", () => {
    const grouped = protein("new", "NEW-GROUP", "ABCDE");
    grouped.accessions = ["NEW-ONE", "NEW-TWO", "NEW-THREE"];
    grouped.sourceGrouping = {
      origin: "search-engine",
      sourceFormat: "skyline-csv",
      representativeAccession: "NEW-ONE / NEW-TWO / NEW-THREE",
    };

    expect(representativeAccession(grouped)).toBe("NEW-ONE");
  });

  it("opens warning pairs and records an evidence-warning acknowledgement", () => {
    const exact = comparison(
      "warning-pair",
      protein("old", "OLD-WARNING", "ABCDE"),
      protein("new", "NEW-WARNING", "ABCDE"),
      "exact",
      100,
    );
    exact.peptideMetrics = { ...exact.peptideMetrics, sharedDetectedCount: 1 };
    const onProjectChange = vi.fn();
    render(
      <ProteinDashboard
        project={project([exact])}
        onProjectChange={onProjectChange}
        onExportJson={vi.fn()}
        onNewProject={vi.fn()}
        exporting={false}
        saveState="saved"
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "View warning pairs" }));
    expect(screen.getByText("Warning pairs")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open pair" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Acknowledge" }));
    fireEvent.change(screen.getByLabelText("Required audit note"), {
      target: { value: "Reviewed and accepted the exact-sequence evidence." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save acknowledgement" }),
    );

    expect(onProjectChange).toHaveBeenCalledWith(
      expect.objectContaining({
        warningAcknowledgements: [
          expect.objectContaining({ pairId: "warning-pair" }),
        ],
      }),
    );
  });
});

describe("dual-source comparison detail", () => {
  const oldProtein = protein("old", "OLD-ACCESSION", "ABCDEFGHIJKL", [
    peptide("ABC", 1, 100),
    peptide("DEF", 4, 200),
  ]);
  const newProtein = protein("new", "NEW-ACCESSION", "ABXDEFGHIJKL", [
    peptide("DEF", 4, 300),
    peptide("GHI", 7, 400),
  ]);
  const row = comparison("detail", newProtein, oldProtein, "related", 50);

  it("shows Old and New protein records and normalized summary labels", () => {
    render(
      <ComparisonDetailSheet row={row} onClose={vi.fn()} onReview={vi.fn()} />,
    );

    expect(screen.getByText("OLD-ACCESSION")).toBeTruthy();
    expect(screen.getByText("NEW-ACCESSION")).toBeTruthy();
    expect(screen.getAllByText("Old coverage").length).toBeGreaterThan(0);
    expect(screen.getAllByText("New coverage").length).toBeGreaterThan(0);
    expect(screen.getByText("Shared detected peptides")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Equivalent" })).toBeTruthy();
  });

  it("saves a review and closes only after the save succeeds", async () => {
    const onClose = vi.fn();
    const onReconcile = vi.fn().mockResolvedValue(true);
    render(
      <ComparisonDetailSheet
        row={row}
        onClose={onClose}
        onReview={vi.fn()}
        onReconcile={onReconcile}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText(/Add rationale/), {
      target: { value: "Reviewed before returning to the table." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Save review and close" }),
    );

    await waitFor(() => expect(onReconcile).toHaveBeenCalledTimes(1));
    expect(onReconcile).toHaveBeenCalledWith(
      row.id,
      "needs-reconciliation",
      "Reviewed before returning to the table.",
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it("keeps the inspection screen open when save and close fails", async () => {
    const onClose = vi.fn();
    const onReconcile = vi.fn().mockResolvedValue(false);
    render(
      <ComparisonDetailSheet
        row={row}
        onClose={onClose}
        onReview={vi.fn()}
        onReconcile={onReconcile}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Save review and close" }),
    );

    await waitFor(() => expect(onReconcile).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Save review and close" }),
    ).toBeTruthy();
  });

  it("shows stronger alternate candidates independent of table filters", () => {
    const alternateNew = protein("new", "NEW-STRONGER", "ABCDEFGHIJKL");
    const stronger = comparison(
      "stronger-pair",
      oldProtein,
      alternateNew,
      "likely-equivalent",
      100,
    );
    stronger.peptideMetrics = {
      ...stronger.peptideMetrics,
      sharedDetectedCount: 4,
    };
    const onSelectPair = vi.fn();

    render(
      <ComparisonDetailSheet
        row={row}
        allRows={[row, stronger]}
        onClose={vi.fn()}
        onReview={vi.fn()}
        onSelectPair={onSelectPair}
      />,
    );

    expect(
      screen.getByText("All candidate mappings for these proteins"),
    ).toBeTruthy();
    expect(screen.getByText("NEW-STRONGER")).toBeTruthy();
    expect(screen.getByText(/4 shared peptides/)).toBeTruthy();
    fireEvent.click(
      screen
        .getAllByRole("button", { name: "Open pair" })
        .find((button) => !(button as HTMLButtonElement).disabled)!,
    );
    expect(onSelectPair).toHaveBeenCalledWith("stronger-pair");
  });

  it("shows separate detection columns and expandable sequence context", () => {
    render(<PeptideEvidenceTable row={row} />);

    expect(screen.queryByText("Maps to target")).toBeNull();
    expect(screen.queryByText("Proteotypic")).toBeNull();
    expect(screen.getByRole("button", { name: /DEF/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /DEF/ }));
    expect(screen.getByText("Old sequence context")).toBeTruthy();
    expect(screen.getByText("New sequence context")).toBeTruthy();
    expect(screen.getByText("Area 200")).toBeTruthy();
    expect(screen.getByText("Area 300")).toBeTruthy();
  });

  it("copies an Excel-ready peptide evidence table with protein groups intact", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(
      <PeptideEvidenceTable
        row={row}
        databaseLabels={{ old: "UniProt 2025", new: "UniProt 2026" }}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Copy table for Excel" }),
    );
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const copied = writeText.mock.calls[0]![0] as string;
    expect(copied).toContain(
      "UniProt 2025 Protein Accession(s)\tUniProt 2026 Protein Accession(s)\tPeptide",
    );
    expect(copied).toContain(
      "OLD-ACCESSION\tNEW-ACCESSION\tDEF\tYes\t4-6\t200\tDEF\tYes",
    );
  });

  it("serializes multiple evidence values into single Excel cells", () => {
    const repeated = peptide("DEF", 7, 225);
    const repeatedRow = {
      ...row,
      oldProtein: {
        ...row.oldProtein!,
        peptides: [...row.oldProtein!.peptides, repeated],
      },
    };
    const tsv = buildPeptideEvidenceTsv(repeatedRow);
    expect(tsv).toContain("4-6; 7-9\t200; 225\tDEF; DEF");
  });

  it("opens the full sequence explorer from the normalized alignment", () => {
    render(<SequenceAlignment row={row} />);

    const inlineAnnotation = screen.getByLabelText(
      "Inline alignment annotation",
    );
    expect(inlineAnnotation.children).toHaveLength(12);
    expect(inlineAnnotation.textContent).toBe("||·|||||||||");
    expect(inlineAnnotation.children[0]?.className).toContain("w-[1ch]");
    expect(
      inlineAnnotation.querySelector(
        '[data-alignment-annotation="substitution"]',
      )?.className,
    ).toContain("text-rose-700");

    fireEvent.click(screen.getByRole("button", { name: "Open full sequence" }));
    expect(screen.getByText("Full sequence explorer")).toBeTruthy();
    const fullAnnotation = screen.getByLabelText(
      "Full sequence alignment annotation",
    );
    expect(fullAnnotation.children).toHaveLength(12);
    expect((fullAnnotation.children[0] as HTMLElement).style.width).toBe(
      "11px",
    );
    expect(
      screen.getByRole("slider", { name: "Full sequence viewport" }),
    ).toBeTruthy();
    expect(screen.getByText("100.0%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("110.0%")).toBeTruthy();
    expect((fullAnnotation.children[0] as HTMLElement).style.width).toBe(
      "12.1px",
    );
  });

  it("exports the displayed alignment as a publication-quality SVG", async () => {
    const onExportFigure = vi.fn().mockResolvedValue(true);
    render(<SequenceAlignment row={row} onExportFigure={onExportFigure} />);
    fireEvent.click(screen.getByRole("button", { name: "Export SVG figure" }));
    await waitFor(() => expect(onExportFigure).toHaveBeenCalledOnce());
    expect(onExportFigure.mock.calls[0]![0]).toContain(
      "HCP Crosswalk sequence alignment",
    );
    expect(onExportFigure.mock.calls[0]![1]).toMatch(/\.svg$/);
  });

  it("runs pair-only alignment rescue and identifies the saved preferred result", async () => {
    const result = {
      id: "sensitive-saved",
      method: "sensitive-blast" as const,
      generatedAt: "2026-09-02T12:00:00.000Z",
      algorithmVersion: "1.0" as const,
      evidenceFingerprint: alignmentEvidenceFingerprint(row),
      oldAligned: row.oldProtein!.sequence,
      newAligned: row.newProtein!.sequence,
      statistics: summarizeSavedAlignment(
        row,
        row.oldProtein!.sequence,
        row.newProtein!.sequence,
      ),
      warnings: [],
      parameters: { matrix: "BLOSUM45" },
    };
    const onRunRescue = vi.fn().mockResolvedValue(undefined);
    render(
      <SequenceAlignment
        row={row}
        rescue={{
          pairId: row.id,
          preferredResultId: result.id,
          recommendedResultId: result.id,
          results: [result],
          history: [],
        }}
        onRunRescue={onRunRescue}
        onSavePreferred={vi.fn()}
      />,
    );

    expect(screen.getAllByText("Sensitive BLAST").length).toBeGreaterThan(0);
    expect(screen.getByText("Complete-display metrics")).toBeTruthy();
    expect(screen.getByText("Opens first")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Run alignment rescue" }),
    );
    await waitFor(() => expect(onRunRescue).toHaveBeenCalledOnce());
  });

  it("preserves blank annotation cells for alignment gaps", () => {
    const gapOld = protein("old", "OLD-GAP", "ABCDE");
    const gapNew = protein("new", "NEW-GAP", "ABXCDE");
    const gapRow = comparison("gap", gapOld, gapNew, "related", 50);
    gapRow.metrics!.hsps[0] = {
      ...gapRow.metrics!.hsps[0],
      oldStart: 1,
      oldEnd: 5,
      newStart: 1,
      newEnd: 6,
      oldAligned: "AB-CDE",
      newAligned: "ABXCDE",
      alignedLength: 6,
      gaps: 1,
      gapOpenings: 1,
    };

    render(<SequenceAlignment row={gapRow} />);

    const annotation = screen.getByLabelText("Inline alignment annotation");
    expect(annotation.children).toHaveLength(6);
    expect([...annotation.children].map((cell) => cell.textContent)).toEqual([
      "|",
      "|",
      "\u00a0",
      "|",
      "|",
      "|",
    ]);
    expect(
      annotation.children[2]?.getAttribute("data-alignment-annotation"),
    ).toBe("only-new");
  });
});
