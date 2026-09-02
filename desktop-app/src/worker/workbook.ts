import ExcelJS from "exceljs";

import type {
  DatabaseSide,
  ParsedDatabase,
  PeptideEvidence,
  ProteinGroup,
} from "../shared/domain";

type CellValue = ExcelJS.CellValue;

type ProteinAccumulator = {
  accession: string;
  name: string;
  description: string;
  preferredName: string;
  sequence: string;
  peptides: Map<string, PeptideEvidence>;
  totalArea: number;
};

const requiredColumns = [
  "protein accession",
  "protein name",
  "protein description",
  "protein sequence",
  "first position",
  "last position",
  "peptide modified sequence full names",
  "identified",
] as const;

function displayValue(value: CellValue): string {
  if (value == null) return "";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if ("richText" in value)
    return value.richText.map((part) => part.text).join("");
  if ("text" in value) return value.text;
  if ("result" in value) return displayValue(value.result);
  return "";
}

function normalizedHeader(value: CellValue): string {
  return displayValue(value).trim().toLowerCase().replace(/\s+/g, " ");
}

function numberValue(value: CellValue): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(displayValue(value).replaceAll(",", ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function isIdentified(value: CellValue): boolean {
  if (typeof value === "boolean") return value;
  const normalized = displayValue(value).trim().toLowerCase();
  return normalized === "true" || normalized === "yes" || normalized === "1";
}

export function barePeptideSequence(modifiedSequence: string): string {
  return modifiedSequence
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\{[^}]*\}/g, "")
    .replace(/[^A-Za-z]/g, "")
    .toUpperCase();
}

function chooseWorksheet(workbook: ExcelJS.Workbook): ExcelJS.Worksheet {
  const populated = workbook.worksheets.filter((sheet) => sheet.rowCount > 1);
  if (!populated.length)
    throw new Error("The workbook does not contain a populated worksheet.");
  return populated.sort((a, b) => {
    const rowDifference = b.actualRowCount - a.actualRowCount;
    if (rowDifference) return rowDifference;
    const aAll = /all/i.test(a.name) ? 1 : 0;
    const bAll = /all/i.test(b.name) ? 1 : 0;
    return bAll - aAll;
  })[0];
}

export async function parseProteinWorkbook(
  buffer: Buffer,
  fileName: string,
  side: DatabaseSide,
  minimumPeptides: number,
): Promise<ParsedDatabase> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const sheet = chooseWorksheet(workbook);
  const headers = new Map<string, number>();
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, column) => {
    headers.set(normalizedHeader(cell.value), column);
  });

  const missing = requiredColumns.filter((column) => !headers.has(column));
  if (missing.length) {
    throw new Error(
      `Missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
    );
  }

  const column = (name: string) => headers.get(name) ?? 0;
  const proteinMap = new Map<string, ProteinAccumulator>();
  let identifiedRows = 0;
  const warnings: string[] = [];

  for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber += 1) {
    const row = sheet.getRow(rowNumber);
    if (!isIdentified(row.getCell(column("identified")).value)) continue;
    identifiedRows += 1;

    const accession = displayValue(
      row.getCell(column("protein accession")).value,
    ).trim();
    const sequence = displayValue(row.getCell(column("protein sequence")).value)
      .replace(/\s+/g, "")
      .toUpperCase();
    if (!accession || !sequence) {
      if (warnings.length < 20)
        warnings.push(
          `Skipped row ${rowNumber}: missing accession or sequence.`,
        );
      continue;
    }

    const modifiedSequence = displayValue(
      row.getCell(column("peptide modified sequence full names")).value,
    ).trim();
    const peptideSequence = barePeptideSequence(modifiedSequence);
    const start = Math.trunc(
      numberValue(row.getCell(column("first position")).value),
    );
    const end = Math.trunc(
      numberValue(row.getCell(column("last position")).value),
    );
    const key = `${peptideSequence}:${start}-${end}`;
    const area = numberValue(row.getCell(column("total area")).value);

    let protein = proteinMap.get(accession);
    if (!protein) {
      protein = {
        accession,
        name: displayValue(row.getCell(column("protein name")).value).trim(),
        description: displayValue(
          row.getCell(column("protein description")).value,
        ).trim(),
        preferredName: displayValue(
          row.getCell(column("protein preferred name")).value,
        ).trim(),
        sequence,
        peptides: new Map(),
        totalArea: 0,
      };
      proteinMap.set(accession, protein);
    }
    protein.totalArea += area;
    if (peptideSequence && start > 0 && end >= start) {
      const current = protein.peptides.get(key);
      if (!current || area > current.totalArea) {
        protein.peptides.set(key, {
          key,
          sequence: peptideSequence,
          modifiedSequence,
          start,
          end,
          totalArea: Math.max(area, current?.totalArea ?? 0),
          proteotypic: false,
        });
      }
    }
  }

  const proteinsBeforeFilter = proteinMap.size;
  const filteredProteins = [...proteinMap.values()].filter(
    (protein) => protein.peptides.size >= minimumPeptides,
  );
  const sequenceOwners = new Map<string, Set<string>>();
  for (const protein of filteredProteins) {
    for (const peptide of protein.peptides.values()) {
      let owners = sequenceOwners.get(peptide.sequence);
      if (!owners) {
        owners = new Set();
        sequenceOwners.set(peptide.sequence, owners);
      }
      for (const candidate of filteredProteins) {
        if (candidate.sequence.includes(peptide.sequence))
          owners.add(candidate.sequence);
      }
    }
  }

  const groups = new Map<string, ProteinGroup>();
  for (const protein of filteredProteins) {
    let group = groups.get(protein.sequence);
    if (!group) {
      group = {
        id: `${side}:${protein.sequence.slice(0, 18)}:${groups.size}`,
        side,
        sequence: protein.sequence,
        length: protein.sequence.length,
        accessions: [],
        names: [],
        descriptions: [],
        preferredNames: [],
        peptides: [],
        peptideCount: 0,
        totalArea: 0,
        sourceGrouping: {
          origin: "search-engine",
          sourceFormat: "skyline",
          representativeAccession: protein.accession,
        },
      };
      groups.set(protein.sequence, group);
    }
    group.accessions.push(protein.accession);
    if (protein.name) group.names.push(protein.name);
    if (protein.description) group.descriptions.push(protein.description);
    if (protein.preferredName) group.preferredNames.push(protein.preferredName);
    group.totalArea += protein.totalArea;
    const existingKeys = new Set(group.peptides.map((peptide) => peptide.key));
    for (const peptide of protein.peptides.values()) {
      if (!existingKeys.has(peptide.key)) {
        group.peptides.push({
          ...peptide,
          proteotypic: (sequenceOwners.get(peptide.sequence)?.size ?? 0) === 1,
        });
      }
    }
    group.peptideCount = group.peptides.length;
  }

  for (const group of groups.values()) {
    group.uniquePeptideCount = group.peptides.length;
    group.top3Sum = [...group.peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0);
  }

  return {
    side,
    summary: {
      fileName,
      sheetName: sheet.name,
      rowsRead: Math.max(0, sheet.actualRowCount - 1),
      identifiedRows,
      proteinsBeforeFilter,
      proteinsAfterFilter: filteredProteins.length,
      sequenceGroups: groups.size,
      warnings,
    },
    proteins: [...groups.values()],
  };
}
