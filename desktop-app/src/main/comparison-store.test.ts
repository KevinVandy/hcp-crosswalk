import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  createStoredComparison,
  listStoredComparisons,
  loadStoredComparison,
  saveStoredComparison,
} from "./comparison-store";
import { balancedSettings } from "../shared/domain";
import type {
  ComparisonProject,
  DatabaseSide,
  ParsedDatabase,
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
    version: 1,
    createdAt: "2026-07-20T12:00:00.000Z",
    engine: { name: "Local heuristic", message: "Test" },
    settings: balancedSettings,
    oldDatabase: emptyDatabase("old", "old.xlsx"),
    newDatabase: emptyDatabase("new", "new.xlsx"),
    counts: {
      both: 0,
      oldOnly: 0,
      newOnly: 0,
      likelyEquivalent: 0,
      related: 0,
      unique: 0,
    },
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
