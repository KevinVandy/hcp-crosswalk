import { describe, expect, it } from "vitest";

import {
  balancedSettings,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
  type ComparisonProject,
  type ComparisonRow,
  type PeptideEvidence,
  type ProteinGroup,
} from "./domain";
import {
  acknowledgeReconciliationWarning,
  applyReconciliationDecision,
  initializeProjectReconciliation,
} from "./reconciliation";

function peptide(sequence: string, start: number): PeptideEvidence {
  return {
    key: `${sequence}:${start}`,
    sequence,
    modifiedSequence: sequence,
    start,
    end: start + sequence.length - 1,
    totalArea: 100,
    proteotypic: true,
  };
}

function protein(
  side: "old" | "new",
  id: string,
  peptides: string[],
  sequence = "ABCDEFGHIJKLMNO",
): ProteinGroup {
  const evidence = peptides.map((entry, index) => peptide(entry, index + 1));
  return {
    id,
    side,
    sequence,
    length: sequence.length,
    accessions: [id],
    names: [],
    descriptions: [],
    preferredNames: [],
    peptides: evidence,
    peptideCount: evidence.length,
    totalArea: evidence.length * 100,
  };
}

function pair(
  id: string,
  oldProtein: ProteinGroup,
  newProtein: ProteinGroup,
  exact = false,
): ComparisonRow {
  return {
    id,
    oldProtein,
    newProtein,
    candidateBasis: ["shared-peptide"],
    peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
    exact,
    sequencePass: exact,
    sharedPeptidePass: false,
    mappablePass: false,
    classification: exact ? "exact" : "related",
    reviewStatus: "unreviewed",
    reviewNote: "",
  };
}

function project(
  oldProteins: ProteinGroup[],
  newProteins: ProteinGroup[],
  rows: ComparisonRow[],
): ComparisonProject {
  const database = (side: "old" | "new", proteins: ProteinGroup[]) => ({
    side,
    summary: {
      fileName: `${side}.xlsx`,
      sheetName: "Data",
      rowsRead: proteins.length,
      identifiedRows: proteins.length,
      proteinsBeforeFilter: proteins.length,
      proteinsAfterFilter: proteins.length,
      sequenceGroups: proteins.length,
      warnings: [],
    },
    proteins,
  });
  const oldDatabase = database("old", oldProteins);
  const newDatabase = database("new", newProteins);
  return {
    version: 2,
    createdAt: "2026-01-01T00:00:00.000Z",
    engine: {
      name: "NCBI BLAST+",
      message: "test",
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "2.0" },
    settings: balancedSettings,
    oldDatabase,
    newDatabase,
    rows,
    counts: deriveCounts(rows, oldDatabase, newDatabase),
  };
}

describe("graph reconciliation", () => {
  it("accepts exact sequences regardless of detected-peptide equality and warns below three shared", () => {
    const oldProtein = protein("old", "O1", ["ABC", "DEF"]);
    const newProtein = protein("new", "N1", ["ABC", "GHI"]);
    const result = initializeProjectReconciliation(
      project(
        oldProtein ? [oldProtein] : [],
        [newProtein],
        [pair("exact", oldProtein, newProtein, true)],
      ),
    );
    expect(result.rows[0].reconciliation?.current).toBe("accepted-equivalent");
    expect(result.reconciliation?.counts.old.equivalent).toBe(1);
    expect(result.reconciliation?.warnings[0]?.code).toBe(
      "exact-low-shared-peptides",
    );
  });

  it("makes zero-shared proteins unique even when a candidate pair exists", () => {
    const oldProtein = protein("old", "O1", ["ABC"]);
    const newProtein = protein("new", "N1", ["XYZ"]);
    const result = initializeProjectReconciliation(
      project(
        [oldProtein],
        [newProtein],
        [pair("blast", oldProtein, newProtein)],
      ),
    );
    expect(result.rows[0].reconciliation?.current).toBe("rejected-distinct");
    expect(result.reconciliation?.counts.old.unique).toBe(1);
    expect(result.reconciliation?.counts.new.unique).toBe(1);
  });

  it("leaves one-shared pairs needing reconciliation and accepts two-shared provisionally", () => {
    const oldProtein = protein("old", "O1", ["ABC", "DEF"]);
    const one = protein("new", "N1", ["ABC", "XYZ"]);
    const two = protein("new", "N2", ["ABC", "DEF"]);
    const result = initializeProjectReconciliation(
      project(
        [oldProtein],
        [one, two],
        [pair("one", oldProtein, one), pair("two", oldProtein, two)],
      ),
    );
    expect(result.rows[0].reconciliation?.current).toBe("needs-reconciliation");
    expect(result.rows[1].reconciliation).toMatchObject({
      current: "accepted-equivalent",
      confirmed: false,
    });
    expect(result.reconciliation?.counts.old.equivalent).toBe(1);
    expect(result.reconciliation?.counts.new["needs-reconciliation"]).toBe(1);
  });

  it("does not designate a protein unique until its last pending candidate is rejected", () => {
    const oldProtein = protein("old", "O1", ["ABC"]);
    const first = protein("new", "N1", ["ABC"]);
    const second = protein("new", "N2", ["ABC"]);
    let result = initializeProjectReconciliation(
      project(
        [oldProtein],
        [first, second],
        [pair("first", oldProtein, first), pair("second", oldProtein, second)],
      ),
    );
    result = applyReconciliationDecision(
      result,
      "first",
      "rejected-distinct",
      "Peptide is not discriminating.",
      { timestamp: "2026-01-02T00:00:00.000Z", eventId: "event-1" },
    );
    expect(result.reconciliation?.counts.old["needs-reconciliation"]).toBe(1);
    result = applyReconciliationDecision(
      result,
      "second",
      "rejected-distinct",
      "Second candidate was also rejected.",
      { timestamp: "2026-01-03T00:00:00.000Z", eventId: "event-2" },
    );
    expect(result.reconciliation?.counts.old.unique).toBe(1);
    expect(result.rows[1].reconciliation?.history).toHaveLength(1);
  });

  it("reports many-to-many accepted mappings as protein, pair, and component counts", () => {
    const old1 = protein("old", "O1", ["ABC", "DEF"]);
    const old2 = protein("old", "O2", ["ABC", "DEF"]);
    const new1 = protein("new", "N1", ["ABC", "DEF"]);
    const new2 = protein("new", "N2", ["ABC", "DEF"]);
    const rows = [
      pair("p11", old1, new1),
      pair("p12", old1, new2),
      pair("p21", old2, new1),
      pair("p22", old2, new2),
    ];
    const result = initializeProjectReconciliation(
      project([old1, old2], [new1, new2], rows),
    );
    expect(result.reconciliation?.counts).toMatchObject({
      old: { equivalent: 2 },
      new: { equivalent: 2 },
      acceptedPairs: 4,
      equivalenceComponents: 1,
      provisionalAcceptedPairs: 4,
    });
  });

  it("requires and records an audit note for an analyst override", () => {
    const oldProtein = protein("old", "O1", ["ABC", "DEF"]);
    const newProtein = protein("new", "N1", ["ABC", "DEF"]);
    const input = project(
      [oldProtein],
      [newProtein],
      [pair("pair", oldProtein, newProtein)],
    );
    expect(() =>
      applyReconciliationDecision(input, "pair", "rejected-distinct", ""),
    ).toThrow(/audit note/i);
    const result = applyReconciliationDecision(
      input,
      "pair",
      "rejected-distinct",
      "Isoform-specific evidence supports distinct proteins.",
      { timestamp: "2026-01-02T00:00:00.000Z", eventId: "event-1" },
    );
    expect(result.rows[0].reconciliation).toMatchObject({
      current: "rejected-distinct",
      confirmed: true,
      history: [
        {
          id: "event-1",
          previous: "accepted-equivalent",
          next: "rejected-distinct",
          origin: "analyst",
        },
      ],
    });
  });

  it("acknowledges exact low-peptide evidence warnings without erasing them", () => {
    const oldProtein = protein("old", "O1", ["ABC"]);
    const newProtein = protein("new", "N1", ["ABC"]);
    const input = initializeProjectReconciliation(
      project(
        [oldProtein],
        [newProtein],
        [pair("exact", oldProtein, newProtein, true)],
      ),
    );
    const warning = input.reconciliation?.warnings[0];
    expect(warning?.code).toBe("exact-low-shared-peptides");
    expect(() =>
      acknowledgeReconciliationWarning(input, warning!.id, ""),
    ).toThrow(/audit note/i);
    const result = acknowledgeReconciliationWarning(
      input,
      warning!.id,
      "Exact sequence equivalence reviewed despite limited shared evidence.",
      {
        timestamp: "2026-01-04T00:00:00.000Z",
        acknowledgementId: "ack-1",
      },
    );
    expect(result.reconciliation?.warnings).toHaveLength(0);
    expect(result.reconciliation?.acknowledgedWarnings[0]).toMatchObject({
      id: warning!.id,
      acknowledgement: {
        id: "ack-1",
        note: "Exact sequence equivalence reviewed despite limited shared evidence.",
      },
    });
  });

  it("automatically clears matched-elsewhere conflicts after the decision is corrected", () => {
    const oldProtein = protein("old", "O1", ["ABC"]);
    const newProtein = protein("new", "N1", ["ABC"]);
    let result = applyReconciliationDecision(
      project(
        [oldProtein],
        [newProtein],
        [pair("pair", oldProtein, newProtein)],
      ),
      "pair",
      "rejected-old-matched-elsewhere",
      "Old was believed to have an alternate mapping.",
    );
    expect(result.reconciliation?.warnings[0]?.code).toBe(
      "matched-elsewhere-without-accepted-pair",
    );
    result = applyReconciliationDecision(
      result,
      "pair",
      "rejected-distinct",
      "No accepted alternate mapping was found.",
    );
    expect(result.reconciliation?.warnings).toHaveLength(0);
  });
});
