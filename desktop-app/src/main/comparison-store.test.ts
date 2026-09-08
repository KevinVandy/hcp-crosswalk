import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  createStoredComparison,
  listStoredComparisons,
  loadStoredComparison,
  saveReconciliationDecision,
  saveStoredComparison,
  saveWarningAcknowledgement,
} from "./comparison-store";
import {
  balancedSettings,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
} from "../shared/domain";
import type {
  ComparisonRow,
  ComparisonProject,
  DatabaseSide,
  ParsedDatabase,
  ProteinGroup,
} from "../shared/domain";

const temporaryDirectories: string[] = [];
const originalStorageDirectory = process.env.HCP_CROSSWALK_DATA_DIR;

function emptyDatabase(side: DatabaseSide, fileName: string): ParsedDatabase {
  return {
    side,
    proteins: [],
    summary: {
      fileName,
      sheetName: "Results",
      rowsRead: 0,
      identifiedRows: 0,
      proteinsBeforeFilter: 0,
      proteinsAfterFilter: 0,
      sequenceGroups: 0,
      warnings: [],
    },
  };
}

function project(): ComparisonProject {
  return {
    version: 2,
    createdAt: "2026-07-20T12:00:00.000Z",
    engine: {
      name: "NCBI BLAST+",
      message: "Test",
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "2.0" },
    settings: balancedSettings,
    oldDatabase: emptyDatabase("old", "old.xlsx"),
    newDatabase: emptyDatabase("new", "new.xlsx"),
    counts: deriveCounts([]),
    rows: [],
  };
}

afterEach(async () => {
  if (originalStorageDirectory == null)
    delete process.env.HCP_CROSSWALK_DATA_DIR;
  else process.env.HCP_CROSSWALK_DATA_DIR = originalStorageDirectory;
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("local comparison storage", () => {
  it("applies automatic exact-match review when an existing project loads", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "hcp-crosswalk-store-test-"),
    );
    temporaryDirectories.push(directory);
    process.env.HCP_CROSSWALK_DATA_DIR = directory;

    const peptide = {
      key: "ABC:1",
      sequence: "ABC",
      modifiedSequence: "ABC",
      start: 1,
      end: 3,
      totalArea: 100,
      proteotypic: true,
    };
    const oldProtein: ProteinGroup = {
      id: "old",
      side: "old",
      sequence: "ABCDE",
      length: 5,
      accessions: ["OLD"],
      names: [],
      descriptions: [],
      preferredNames: [],
      peptides: [peptide],
      peptideCount: 1,
      totalArea: 100,
    };
    const newProtein: ProteinGroup = {
      ...oldProtein,
      id: "new",
      side: "new",
      accessions: ["NEW"],
    };
    const exactRow: ComparisonRow = {
      id: "exact",
      oldProtein,
      newProtein,
      candidateBasis: [],
      peptideMetrics: buildPeptidePairMetrics(oldProtein, newProtein),
      exact: true,
      sequencePass: true,
      sharedPeptidePass: true,
      mappablePass: true,
      classification: "exact",
      reviewStatus: "unreviewed",
      reviewNote: "",
    };
    const base = project();
    const stored: ComparisonProject = {
      ...base,
      oldDatabase: { ...base.oldDatabase, proteins: [oldProtein] },
      newDatabase: { ...base.newDatabase, proteins: [newProtein] },
      rows: [exactRow],
      counts: deriveCounts([exactRow], base.oldDatabase, base.newDatabase),
    };

    const id = await createStoredComparison(stored);
    const loaded = await loadStoredComparison(id);
    expect(loaded.version).toBe(2);
    expect(loaded.rows[0]?.reviewStatus).toBe("exact-match");
    if (loaded.version !== 2) throw new Error("Expected a version-2 project.");
    const warningId = loaded.reconciliation?.warnings[0]?.id;
    if (!warningId) throw new Error("Expected an evidence warning.");
    const acknowledged = await saveWarningAcknowledgement(
      id,
      warningId,
      "Reviewed the peptide evidence and accepted the exact-sequence result.",
    );
    expect(acknowledged.reconciliation?.warnings).toHaveLength(0);
    expect(acknowledged.reconciliation?.acknowledgedWarnings).toHaveLength(1);
    const updated = await saveReconciliationDecision(
      id,
      "exact",
      "rejected-distinct",
      "Analyst override for persistence test.",
    );
    expect(updated.rows[0]?.reconciliation?.history).toHaveLength(1);
    const reloaded = await loadStoredComparison(id);
    if (reloaded.version !== 2)
      throw new Error("Expected a version-2 project.");
    expect(reloaded.rows[0]?.reconciliation).toMatchObject({
      current: "rejected-distinct",
      confirmed: true,
      note: "Analyst override for persistence test.",
    });
    expect(reloaded.warningAcknowledgements?.[0]?.note).toContain(
      "Reviewed the peptide evidence",
    );
    expect(await loadStoredComparison(id)).toBe(reloaded);
  });

  it("creates, lists, reloads, and updates an atomic JSON project", async () => {
    const directory = await mkdtemp(
      join(tmpdir(), "hcp-crosswalk-store-test-"),
    );
    temporaryDirectories.push(directory);
    process.env.HCP_CROSSWALK_DATA_DIR = directory;

    const original = project();
    const id = await createStoredComparison(original);
    expect((await loadStoredComparison(id)).createdAt).toBe(original.createdAt);
    expect(await listStoredComparisons()).toMatchObject([
      { id, oldFileName: "old.xlsx", newFileName: "new.xlsx" },
    ]);

    const updated = {
      ...original,
      settings: { ...original.settings, identityThreshold: 95 },
    };
    await saveStoredComparison(id, updated);
    expect((await loadStoredComparison(id)).settings.identityThreshold).toBe(
      95,
    );
  });
});
