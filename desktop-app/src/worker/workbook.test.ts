import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";

import { parseProteinWorkbook } from "./workbook";

describe("Skyline workbook import", () => {
  it("deduplicates peptide sequence and position before applying the protein filter", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Results");
    sheet.addRow([
      "Protein Accession",
      "Protein Name",
      "Protein Description",
      "Protein Preferred Name",
      "Protein Sequence",
      "First Position",
      "Last Position",
      "Peptide Modified Sequence Full Names",
      "Identified",
      "Total Area",
    ]);
    const protein = [
      "P1",
      "Protein 1",
      "Synthetic protein",
      "SYN1",
      "AAAPEPTIDEKBBSECONDKCCCTHIRDR",
    ];
    sheet.addRow([...protein, 4, 11, "PEPTIDEK", true, 100]);
    sheet.addRow([...protein, 4, 11, "PEPTIDEK", true, 250]);
    sheet.addRow([...protein, 14, 20, "SECONDK", true, 200]);
    sheet.addRow([...protein, 23, 28, "THIRDR", true, 300]);
    sheet.addRow([...protein, 1, 3, "AAA", false, 900]);

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const parsed = await parseProteinWorkbook(
      buffer,
      "synthetic.xlsx",
      "old",
      3,
    );

    expect(parsed.summary.proteinsBeforeFilter).toBe(1);
    expect(parsed.summary.proteinsAfterFilter).toBe(1);
    expect(parsed.proteins[0]?.peptideCount).toBe(3);
    expect(parsed.proteins[0]?.uniquePeptideCount).toBe(3);
    expect(parsed.proteins[0]?.top3Sum).toBe(750);
    expect(
      parsed.proteins[0]?.peptides.find(
        (peptide) => peptide.sequence === "PEPTIDEK",
      )?.totalArea,
    ).toBe(250);
    expect(parsed.proteins[0]?.sourceGrouping).toEqual({
      origin: "search-engine",
      sourceFormat: "skyline",
      representativeAccession: "P1",
    });
  });

  it("retains Skyline accessions that belong to the same reported sequence group", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Results");
    sheet.addRow([
      "Protein Accession",
      "Protein Name",
      "Protein Description",
      "Protein Preferred Name",
      "Protein Sequence",
      "First Position",
      "Last Position",
      "Peptide Modified Sequence Full Names",
      "Identified",
      "Total Area",
    ]);
    const sequence = "AAAPEPTIDEKBB";
    sheet.addRow([
      "P1",
      "Protein 1",
      "First member",
      "ONE",
      sequence,
      4,
      11,
      "PEPTIDEK",
      true,
      100,
    ]);
    sheet.addRow([
      "P2",
      "Protein 2",
      "Second member",
      "TWO",
      sequence,
      4,
      11,
      "PEPTIDEK",
      true,
      200,
    ]);

    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const parsed = await parseProteinWorkbook(buffer, "grouped.xlsx", "old", 1);

    expect(parsed.proteins).toHaveLength(1);
    expect(parsed.proteins[0]?.accessions).toEqual(["P1", "P2"]);
    expect(parsed.proteins[0]?.sourceGrouping?.representativeAccession).toBe(
      "P1",
    );
  });

  it.skipIf(
    !existsSync(resolve(process.cwd(), "../UniProtOLD Results.xlsx")) ||
      !existsSync(resolve(process.cwd(), "../UniProtNEW Results.xlsx")),
  )(
    "reproduces the supplied sequence-level partition after filtering",
    async () => {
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

      const oldSequences = new Set(
        oldDatabase.proteins.map((protein) => protein.sequence),
      );
      const newSequences = new Set(
        newDatabase.proteins.map((protein) => protein.sequence),
      );
      const both = [...oldSequences].filter((sequence) =>
        newSequences.has(sequence),
      ).length;

      expect(oldDatabase.summary.rowsRead).toBe(7_379);
      expect(newDatabase.summary.rowsRead).toBe(9_186);
      expect(oldSequences.size).toBe(624);
      expect(newSequences.size).toBe(702);
      expect(both).toBe(170);
      expect(oldSequences.size - both).toBe(454);
      expect(newSequences.size - both).toBe(532);
    },
    30_000,
  );
});
