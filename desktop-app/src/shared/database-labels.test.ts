import { describe, expect, it } from "vitest";

import {
  cleanDatabaseLabel,
  databaseRoleLabel,
  projectDatabaseLabels,
  suggestDatabaseLabel,
} from "./database-labels";

describe("database nicknames", () => {
  it("suggests a manageable label from a FASTA filename", () => {
    const label = suggestDatabaseLabel(
      "Uniprot_new_all_uniprot_UP001108280_all_sequences_2026_03.fasta",
      "New",
    );
    expect(label.toLowerCase()).toContain("uniprot new");
    expect(label).toContain("UP001108280");
    expect(label.length).toBeLessThanOrEqual(32);
  });

  it("falls back for existing projects without saved labels", () => {
    expect(projectDatabaseLabels()).toEqual({ old: "Old", new: "New" });
    expect(cleanDatabaseLabel("  NCBI_1  ", "Old")).toBe("NCBI_1");
  });

  it("suggests source, generation, and species without assuming Old/New", () => {
    expect(
      suggestDatabaseLabel("New_NCBI_CHO_RefSeq_2026_09.fasta", "Database B"),
    ).toBe("NCBI New CHO 2026 09");
    expect(suggestDatabaseLabel("UniProt_Mouse.faa", "Database A")).toBe(
      "UniProt Mouse",
    );
    expect(databaseRoleLabel("old")).toBe("Database A");
    expect(databaseRoleLabel("new")).toBe("Database B");
  });
});
