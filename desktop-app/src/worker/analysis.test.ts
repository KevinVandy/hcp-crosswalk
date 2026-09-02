import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  balancedSettings,
  type ParsedDatabase,
  type ProteinGroup,
} from "../shared/domain";

import { compareDatabases } from "./analysis";
import { parseProteinWorkbook } from "./workbook";
import { buildRefinedAlignment } from "../shared/refined-alignment";

function columnAtResidue(aligned: string, position: number) {
  let residues = 0;
  for (let index = 0; index < aligned.length; index += 1) {
    if (aligned[index] !== "-") residues += 1;
    if (residues === position) return index;
  }
  return -1;
}

describe("protein comparison", () => {
  const blastDirectory = resolve(
    process.cwd(),
    "resources",
    "blast",
    `${process.platform}-${process.arch}`,
    "bin",
  );
  it("keeps distinct source groups when representative sequences are identical", async () => {
    const protein = (
      id: string,
      side: "old" | "new",
      accession: string,
    ): ProteinGroup => ({
      id,
      side,
      sequence: "MPEPTIDEK",
      length: 9,
      accessions: [accession],
      names: [],
      descriptions: [],
      preferredNames: [],
      peptides: [],
      peptideCount: 0,
      totalArea: 0,
    });
    const database = (
      side: "old" | "new",
      proteins: ProteinGroup[],
    ): ParsedDatabase => ({
      side,
      summary: {
        fileName: `${side}.txt`,
        sheetName: "test",
        rowsRead: 0,
        identifiedRows: 0,
        proteinsBeforeFilter: proteins.length,
        proteinsAfterFilter: proteins.length,
        sequenceGroups: proteins.length,
        warnings: [],
      },
      proteins,
    });
    const project = await compareDatabases(
      database("old", [
        protein("old:1", "old", "O1"),
        protein("old:2", "old", "O2"),
      ]),
      database("new", [protein("new:1", "new", "N1")]),
      balancedSettings,
    );

    expect(project.rows.filter((row) => row.exact)).toHaveLength(2);
    expect(project.counts.databasePartition).toEqual({
      both: 1,
      oldOnly: 0,
      newOnly: 0,
    });
  });
  it.skipIf(
    !existsSync(resolve(process.cwd(), "../UniProtOLD Results.xlsx")) ||
      !existsSync(resolve(process.cwd(), "../UniProtNEW Results.xlsx")) ||
      !existsSync(
        resolve(
          blastDirectory,
          process.platform === "win32" ? "blastp.exe" : "blastp",
        ),
      ),
  )(
    "creates a complete auditable row set from the supplied workbooks",
    async () => {
      process.env.BLAST_BIN_DIR = blastDirectory;
      const [oldDatabase, newDatabase] = await Promise.all([
        readFile(resolve(process.cwd(), "../UniProtOLD Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtOLD Results.xlsx", "old", 3),
        ),
        readFile(resolve(process.cwd(), "../UniProtNEW Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtNEW Results.xlsx", "new", 3),
        ),
      ]);
      const project = await compareDatabases(
        oldDatabase,
        newDatabase,
        balancedSettings,
      );

      expect(project.rows.length).toBeGreaterThan(1_156);
      expect(project.counts.databasePartition.both).toBe(170);
      expect(project.counts.databasePartition.oldOnly).toBe(454);
      expect(project.counts.databasePartition.newOnly).toBe(532);
      expect(project.rows.filter((row) => row.exact)).toHaveLength(170);
      expect(
        project.rows.some(
          (row) =>
            !row.exact &&
            row.oldProtein != null &&
            row.newProtein != null &&
            row.oldProtein.sequence === row.newProtein.sequence,
        ),
      ).toBe(false);
      const exactSequences = new Set(
        project.rows
          .filter((row) => row.exact)
          .map((row) => row.oldProtein!.sequence),
      );
      expect(
        project.rows.some(
          (row) =>
            !row.exact &&
            ((row.oldProtein && exactSequences.has(row.oldProtein.sequence)) ||
              (row.newProtein && exactSequences.has(row.newProtein.sequence))),
        ),
      ).toBe(false);
      const canonicalPairs = project.rows
        .filter((row) => row.oldProtein && row.newProtein)
        .map((row) => `${row.oldProtein!.id}\u0000${row.newProtein!.id}`);
      expect(new Set(canonicalPairs).size).toBe(canonicalPairs.length);

      const largeGap = project.rows.filter(
        (row) =>
          row.oldProtein?.accessions.includes("G3IA10") &&
          row.newProtein?.accessions.some((accession) =>
            accession.includes("A0A9J7GGH7"),
          ),
      );
      expect(largeGap).toHaveLength(1);
      expect(largeGap[0].classification).toBe("related");
      expect(largeGap[0].peptideMetrics.sharedSequences).toContain(
        "VPLQGTLLGYR",
      );
      expect(largeGap[0].metrics?.hsps.length).toBeGreaterThanOrEqual(2);
      expect(
        largeGap[0].metrics?.hsps.filter((hsp) => hsp.selected).length,
      ).toBeGreaterThanOrEqual(2);
      const refined = buildRefinedAlignment(largeGap[0]);
      const oldColumn = columnAtResidue(refined.oldAligned, 604);
      const newColumn = columnAtResidue(refined.newAligned, 334);
      expect(oldColumn).toBe(newColumn);
      expect(
        refined.oldAligned
          .slice(oldColumn, oldColumn + "VPLQGTLLGYR".length)
          .replaceAll("-", ""),
      ).toBe("VPLQGTLLGYR");
      expect(
        refined.newAligned
          .slice(newColumn, newColumn + "VPLQGTLLGYR".length)
          .replaceAll("-", ""),
      ).toBe("VPLQGTLLGYR");
    },
    180_000,
  );
});
