// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ComparisonDetailSheet } from "@/components/comparison-detail-sheet";
import { ComparisonTable } from "@/components/comparison-table";
import { PeptideEvidenceTable } from "@/components/peptide-evidence-table";
import { SequenceAlignment } from "@/components/sequence-alignment";
import type {
  ComparisonProject,
  ComparisonRow,
  PeptideEvidence,
  ProteinGroup,
} from "@/lib/domain";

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
  return {
    id,
    sourceSide: source.side,
    source,
    target,
    metrics: {
      identity: classification === "exact" ? 100 : 80,
      positiveSimilarity: 90,
      queryCoverage: 100,
      targetCoverage: 90,
      alignedLength: source.length,
      queryStart: 1,
      queryEnd: source.length,
      targetStart: 1,
      targetEnd: target.length,
      queryAligned: source.sequence,
      targetAligned: target.sequence,
    },
    exact: classification === "exact",
    sequencePass: classification !== "unique",
    mappablePeptideCount: Math.round(
      (source.peptideCount * peptidePercent) / 100,
    ),
    mappablePeptidePercent: peptidePercent,
    peptidePass: classification === "exact",
    classification,
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
}

function project(rows: ComparisonRow[]): ComparisonProject {
  const oldProteins = [
    ...new Map(
      rows
        .flatMap((row) => [
          row.source.side === "old" ? [row.source.id, row.source] : undefined,
          row.target?.side === "old" ? [row.target.id, row.target] : undefined,
        ])
        .filter(
          (entry): entry is [string, ProteinGroup] => entry !== undefined,
        ),
    ).values(),
  ];
  const newProteins = [
    ...new Map(
      rows
        .flatMap((row) => [
          row.source.side === "new" ? [row.source.id, row.source] : undefined,
          row.target?.side === "new" ? [row.target.id, row.target] : undefined,
        ])
        .filter(
          (entry): entry is [string, ProteinGroup] => entry !== undefined,
        ),
    ).values(),
  ];
  return {
    version: 1,
    createdAt: new Date(0).toISOString(),
    engine: {
      name: "NCBI BLAST+",
      message: "test",
    },
    settings: {
      minimumPeptides: 3,
      identityThreshold: 90,
      queryCoverageThreshold: 80,
      targetCoverageThreshold: 80,
      minimumMappablePeptides: 3,
      minimumMappablePercent: 50,
      requireAllSequenceGates: true,
      requireAllPeptideGates: true,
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
    counts: {
      both: rows.filter((row) => row.exact).length,
      oldOnly: rows.filter((row) => row.sourceSide === "old" && !row.exact)
        .length,
      newOnly: rows.filter((row) => row.sourceSide === "new" && !row.exact)
        .length,
      likelyEquivalent: rows.filter(
        (row) => row.classification === "likely-equivalent",
      ).length,
      related: rows.filter((row) => row.classification === "related").length,
      unique: rows.filter((row) => row.classification === "unique").length,
    },
    rows,
  };
}

describe("comparison table grouping", () => {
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
      header.includes("Peptide match"),
    );
    const identityHeader = headers.findIndex((header) =>
      header.includes("Identity"),
    );
    const coverageHeader = headers.findIndex((header) =>
      header.includes("Coverage"),
    );
    expect(peptideHeader).toBeGreaterThan(-1);
    expect(peptideHeader).toBeLessThan(identityHeader);
    expect(identityHeader).toBeLessThan(coverageHeader);
    expect(headers.some((header) => header.includes("Actions"))).toBe(true);
    expect(headers.some((header) => header.includes("Details"))).toBe(false);
    const actionsHeader = headerElements.find((header) =>
      header.textContent?.includes("Actions"),
    );
    expect(actionsHeader?.dataset.pinned).toBe("end");
    expect(actionsHeader?.style.position).toBe("sticky");
    expect(actionsHeader?.className).toContain("[0.97]");
    expect(actionsHeader?.className).not.toContain("backdrop-blur");
    expect(
      headerElements.filter((header) => header.dataset.pinned).length,
    ).toBe(1);

    const comparisonRow = screen.getByText("NEW-1").closest("tr");
    expect(comparisonRow).toBeTruthy();
    const cells = Array.from(comparisonRow!.querySelectorAll("td"));
    expect(cells[3]?.textContent).toContain("1/1");
    expect(cells[4]?.textContent).toContain("100%");
    expect(cells[5]?.textContent).toContain("Old");
    expect(cells[5]?.textContent).toContain("New");
    expect(cells[6]?.dataset.pinned).toBe("end");
    expect(cells[6]?.style.position).toBe("sticky");
    expect(cells[6]?.className).toContain("[0.97]");
    expect(cells[6]?.className).not.toContain("backdrop-blur");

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
        name: "Change Peptide match sort to ascending",
      }),
    );
    expect(
      screen.getByRole("button", {
        name: "Change Peptide match sort to descending",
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
        name: "Change Peptide match sort to ascending",
      }),
    ).toBeTruthy();
  });

  it("shows every column by default and controls visibility from the columns menu", () => {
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
    expect(headerLabels()).toHaveLength(7);

    fireEvent.click(screen.getByRole("button", { name: "Choose columns" }));
    const identityToggle = screen.getByRole("checkbox", { name: "Identity" });
    expect(identityToggle.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(identityToggle);
    expect(headerLabels().some((header) => header.includes("Identity"))).toBe(
      false,
    );
    expect(headerLabels()).toHaveLength(6);

    fireEvent.click(identityToggle);
    expect(headerLabels().some((header) => header.includes("Identity"))).toBe(
      true,
    );
    expect(headerLabels()).toHaveLength(7);

    expect(
      screen
        .getByRole("button", { name: "Pin Actions to right" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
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
    expect(screen.getByText("Old coverage")).toBeTruthy();
    expect(screen.getByText("New coverage")).toBeTruthy();
    expect(screen.getByText("Shared detected peptides")).toBeTruthy();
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

  it("opens the full sequence explorer from the normalized alignment", () => {
    render(<SequenceAlignment row={row} />);

    fireEvent.click(screen.getByRole("button", { name: "Open full sequence" }));
    expect(screen.getByText("Full sequence explorer")).toBeTruthy();
    expect(
      screen.getByRole("slider", { name: "Full sequence viewport" }),
    ).toBeTruthy();
    expect(screen.getByText("100.0%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("110.0%")).toBeTruthy();
  });
});
