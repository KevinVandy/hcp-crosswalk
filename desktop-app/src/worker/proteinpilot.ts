import { createHash } from "node:crypto";

import type {
  DatabaseSide,
  NormalizationReviewDecision,
  NormalizationReviewItem,
  NormalizationQuantitationStandardObservation,
  NormalizationSettings,
  NormalizationSideSummary,
  ParsedDatabase,
  PeptideEvidence,
  ProteinGroup,
} from "../shared/domain";

export type FastaProtein = {
  accession: string;
  header: string;
  identifier: string;
  name: string;
  description: string;
  preferredName: string;
  sequence: string;
  organismId?: string;
};

export type ParsedFasta = {
  proteins: Map<string, FastaProtein>;
  entries: number;
  choEntries: number;
  warnings: string[];
};

type ProteinPilotRow = {
  rowNumber: number;
  accessionField: string;
  names: string;
  confidence: number;
  sequence: string;
  modifications: string;
  intensity: number;
};

type ReviewAccumulator = Omit<
  NormalizationReviewItem,
  "rowCount" | "distinctPeptideCount"
> & {
  rows: number;
  peptides: Set<string>;
};

type PeptideAccumulator = {
  sequence: string;
  modifications: Set<string>;
  intensities: Map<number, number>;
  occurrences: PeptideEvidence["occurrences"];
};

type ProteinGroupAccumulator = {
  accessions: string[];
  references: FastaProtein[];
  peptides: Map<string, PeptideAccumulator>;
};

type RowResolution = {
  accessions: string[];
  choAccessions: string[];
  externalAccessions: string[];
} & (
  | {
      kind: NormalizationReviewItem["kind"];
      id: string;
    }
  | { kind?: never; id?: never }
);

const requiredColumns = [
  "Accessions",
  "Names",
  "Conf",
  "Sequence",
  "Modifications",
  "Intensity (Peptide)",
] as const;

export function sha256(buffer: Buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export function stableReviewId(
  side: DatabaseSide,
  kind: NormalizationReviewItem["kind"],
  accessionField: string,
) {
  return `${side}:${kind}:${createHash("sha256")
    .update(accessionField)
    .digest("hex")
    .slice(0, 16)}`;
}

export function parseFasta(buffer: Buffer): ParsedFasta {
  const proteins = new Map<string, FastaProtein>();
  const warnings: string[] = [];
  let currentHeader = "";
  let sequenceParts: string[] = [];
  let entries = 0;
  let choEntries = 0;

  const finish = () => {
    if (!currentHeader) return;
    const [token = "", ...descriptionParts] = currentHeader.split(/\s+/);
    const tokenParts = token.split("|");
    const accession = tokenParts.length >= 2 ? tokenParts[1] : token;
    const identifier = tokenParts.length >= 3 ? tokenParts[2] : accession;
    const fullDescription = descriptionParts.join(" ").trim();
    const organismId = fullDescription.match(/\bOX=(\d+)/)?.[1];
    const preferredName = fullDescription.match(/\bGN=([^\s]+)/)?.[1] ?? "";
    const name = fullDescription.split(/\s+OS=/, 1)[0]?.trim() ?? "";
    const sequence = sequenceParts.join("").replace(/\s+/g, "").toUpperCase();
    entries += 1;
    if (organismId === "10029") choEntries += 1;
    if (!accession || !sequence) {
      if (warnings.length < 20)
        warnings.push(
          `Skipped FASTA entry ${entries}: missing accession or sequence.`,
        );
      return;
    }
    if (proteins.has(accession)) {
      if (warnings.length < 20)
        warnings.push(
          `Duplicate FASTA accession ${accession}; the first entry was retained.`,
        );
      return;
    }
    proteins.set(accession, {
      accession,
      header: currentHeader,
      identifier,
      name,
      description: fullDescription,
      preferredName,
      sequence,
      organismId,
    });
  };

  for (const line of buffer.toString("utf8").split(/\r?\n/)) {
    if (line.startsWith(">")) {
      finish();
      currentHeader = line.slice(1).trim();
      sequenceParts = [];
    } else if (currentHeader && line.trim()) {
      sequenceParts.push(line.trim());
    }
  }
  finish();
  if (!entries)
    throw new Error("The selected FASTA does not contain any entries.");
  return { proteins, entries, choEntries, warnings };
}

function parseAccessions(field: string) {
  return [
    ...new Set(
      field
        .split(/\s*;\s*/)
        .filter(Boolean)
        .map((token) => {
          const parts = token.split("|");
          return parts.length >= 2 ? parts[1] : token.replace(/^RRRRR/i, "");
        }),
    ),
  ];
}

function parseRows(buffer: Buffer) {
  const lines = buffer.toString("utf8").split(/\r?\n/);
  const headers = (lines.shift() ?? "").split("\t");
  const indexes = new Map(
    headers.map((header, index) => [header.trim(), index]),
  );
  const missing = requiredColumns.filter((column) => !indexes.has(column));
  if (missing.length) {
    throw new Error(
      `ProteinPilot Peptide Summary is missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
    );
  }
  const rows: ProteinPilotRow[] = [];
  const warnings: string[] = [];
  let malformedRows = 0;
  for (const [offset, line] of lines.entries()) {
    if (!line.trim()) continue;
    const cells = line.split("\t");
    if (cells.length !== headers.length) {
      malformedRows += 1;
      continue;
    }
    const value = (column: (typeof requiredColumns)[number]) =>
      cells[indexes.get(column)!]?.trim() ?? "";
    const confidence = Number(value("Conf"));
    const intensity = Number(value("Intensity (Peptide)"));
    const sequence = value("Sequence")
      .replace(/[^A-Za-z]/g, "")
      .toUpperCase();
    if (
      !Number.isFinite(confidence) ||
      !Number.isFinite(intensity) ||
      !sequence
    ) {
      if (warnings.length < 20)
        warnings.push(
          `Skipped row ${offset + 2}: invalid confidence, intensity, or sequence.`,
        );
      continue;
    }
    rows.push({
      rowNumber: offset + 2,
      accessionField: value("Accessions"),
      names: value("Names"),
      confidence,
      sequence,
      modifications: value("Modifications"),
      intensity,
    });
  }
  if (malformedRows)
    warnings.push(
      `${malformedRows} row(s) had an unexpected number of tab-delimited columns.`,
    );
  return {
    rows,
    rowsRead: lines.filter((line) => line.trim()).length,
    warnings,
  };
}

export function suggestedReview(
  kind: NormalizationReviewItem["kind"],
  accessionField: string,
  names: string,
): Pick<NormalizationReviewItem, "suggestedCategory" | "suggestedDisposition"> {
  if (kind === "reverse-decoy") {
    return {
      suggestedCategory: "reverse-decoy",
      suggestedDisposition: "exclude-evidence",
    };
  }
  const text = `${accessionField} ${names}`;
  if (/P00761|TRYP_PIG|^Trypsin\b/i.test(text)) {
    return {
      suggestedCategory: "digestion-enzyme",
      suggestedDisposition: "exclude-evidence",
    };
  }
  if (/\bkeratin\b|\bKRT\d*\b|\bK\d+C\d/i.test(text)) {
    return {
      suggestedCategory: "common-contaminant",
      suggestedDisposition: "exclude-evidence",
    };
  }
  return {
    suggestedCategory:
      kind === "mixed-assignment" ? "accession-resolution" : "other-non-hcp",
    suggestedDisposition: "exclude-evidence",
  };
}

function reviewForRow(
  side: DatabaseSide,
  row: ProteinPilotRow,
  fasta: ParsedFasta,
): RowResolution {
  const accessions = parseAccessions(row.accessionField);
  const choAccessions = accessions.filter(
    (accession) => fasta.proteins.get(accession)?.organismId === "10029",
  );
  const externalAccessions = accessions.filter(
    (accession) => !choAccessions.includes(accession),
  );
  const reverse =
    /^RRRRR/i.test(row.accessionField) || /\bREVERSED\b/i.test(row.names);
  const kind: NormalizationReviewItem["kind"] | undefined = reverse
    ? "reverse-decoy"
    : choAccessions.length && externalAccessions.length
      ? "mixed-assignment"
      : externalAccessions.length
        ? "non-fasta"
        : undefined;
  if (!kind) return { accessions, choAccessions, externalAccessions };
  return {
    accessions,
    choAccessions,
    externalAccessions,
    kind,
    id: stableReviewId(side, kind, row.accessionField),
  };
}

function confidencePass(value: number, threshold: number) {
  return value + 1e-6 >= threshold;
}

export function allOccurrences(protein: string, peptide: string) {
  const occurrences: NonNullable<PeptideEvidence["occurrences"]> = [];
  let offset = 0;
  while (offset <= protein.length - peptide.length) {
    const index = protein.indexOf(peptide, offset);
    if (index < 0) break;
    const start = index + 1;
    const end = index + peptide.length;
    occurrences.push({
      start,
      end,
      previousAminoAcid: index > 0 ? protein[index - 1] : undefined,
      nextAminoAcid: end < protein.length ? protein[end] : undefined,
    });
    offset = index + 1;
  }
  return occurrences;
}

export function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function createReviewItems(
  side: DatabaseSide,
  rows: ProteinPilotRow[],
  fasta: ParsedFasta,
  settings: NormalizationSettings,
) {
  const review = new Map<string, ReviewAccumulator>();
  for (const row of rows) {
    if (!confidencePass(row.confidence, settings.confidenceThreshold)) continue;
    if (row.sequence.length < settings.minimumPeptideLength) continue;
    const resolved = reviewForRow(side, row, fasta);
    if (!resolved.kind) continue;
    let item = review.get(resolved.id);
    if (!item) {
      item = {
        id: resolved.id,
        side,
        kind: resolved.kind,
        accessionField: row.accessionField,
        names: row.names,
        choAccessions: resolved.choAccessions,
        externalAccessions: resolved.externalAccessions,
        ...suggestedReview(resolved.kind, row.accessionField, row.names),
        rows: 0,
        peptides: new Set(),
      };
      review.set(item.id, item);
    }
    item.rows += 1;
    item.peptides.add(row.sequence);
  }
  return [...review.values()].map(({ rows, peptides, ...item }) => ({
    ...item,
    rowCount: rows,
    distinctPeptideCount: peptides.size,
  }));
}

function sideSummary(
  side: DatabaseSide,
  resultFileName: string,
  fastaFileName: string,
  rowsRead: number,
  rows: ProteinPilotRow[],
  fasta: ParsedFasta,
  settings: NormalizationSettings,
  reviewItems: NormalizationReviewItem[],
): NormalizationSideSummary {
  let confidenceAcceptedRows = 0;
  let shortPeptideRows = 0;
  let acceptedChoRows = 0;
  let reverseDecoyRows = 0;
  let nonFastaRows = 0;
  let mixedAssignmentRows = 0;
  let sequenceMismatchRows = 0;
  for (const row of rows) {
    const confidenceAccepted = confidencePass(
      row.confidence,
      settings.confidenceThreshold,
    );
    if (confidenceAccepted) confidenceAcceptedRows += 1;
    if (row.sequence.length < settings.minimumPeptideLength)
      shortPeptideRows += 1;
    const resolved = reviewForRow(side, row, fasta);
    if (resolved.kind) {
      if (resolved.kind === "reverse-decoy") reverseDecoyRows += 1;
      else if (resolved.kind === "mixed-assignment") mixedAssignmentRows += 1;
      else nonFastaRows += 1;
      continue;
    }
    if (
      !confidenceAccepted ||
      row.sequence.length < settings.minimumPeptideLength
    )
      continue;
    let matched = false;
    for (const accession of resolved.choAccessions) {
      if (fasta.proteins.get(accession)?.sequence.includes(row.sequence))
        matched = true;
    }
    if (matched) acceptedChoRows += 1;
    else sequenceMismatchRows += 1;
  }
  return {
    side,
    resultFileName,
    fastaFileName,
    rowsRead,
    confidenceAcceptedRows,
    shortPeptideRows,
    acceptedChoRows,
    reverseDecoyRows,
    nonFastaRows,
    mixedAssignmentRows,
    fastaEntries: fasta.entries,
    fastaChoEntries: fasta.choEntries,
    sequenceMismatchRows,
    reviewItemCount: reviewItems.length,
  };
}

export function previewProteinPilotSide(input: {
  side: DatabaseSide;
  resultBuffer: Buffer;
  resultFileName: string;
  fastaBuffer: Buffer;
  fastaFileName: string;
  settings: NormalizationSettings;
}) {
  const fasta = parseFasta(input.fastaBuffer);
  const parsed = parseRows(input.resultBuffer);
  const reviewItems = createReviewItems(
    input.side,
    parsed.rows,
    fasta,
    input.settings,
  );
  return {
    summary: sideSummary(
      input.side,
      input.resultFileName,
      input.fastaFileName,
      parsed.rowsRead,
      parsed.rows,
      fasta,
      input.settings,
      reviewItems,
    ),
    reviewItems,
  };
}

export function parseProteinPilotSide(input: {
  side: DatabaseSide;
  resultBuffer: Buffer;
  resultFileName: string;
  fastaBuffer: Buffer;
  fastaFileName: string;
  settings: NormalizationSettings;
  minimumProteinPeptides: number;
  decisions: NormalizationReviewDecision[];
}): {
  database: ParsedDatabase;
  summary: NormalizationSideSummary;
  quantitationStandards: NormalizationQuantitationStandardObservation[];
} {
  const fasta = parseFasta(input.fastaBuffer);
  if (fasta.choEntries !== fasta.entries) {
    throw new Error(
      `${input.fastaFileName} contains ${fasta.entries - fasta.choEntries} non-CHO or unclassified entries. Use a clean CHO FASTA containing OX=10029 only.`,
    );
  }
  const parsed = parseRows(input.resultBuffer);
  const reviewItems = createReviewItems(
    input.side,
    parsed.rows,
    fasta,
    input.settings,
  );
  const summary = sideSummary(
    input.side,
    input.resultFileName,
    input.fastaFileName,
    parsed.rowsRead,
    parsed.rows,
    fasta,
    input.settings,
    reviewItems,
  );
  const decisions = new Map(
    input.decisions.map((decision) => [decision.itemId, decision]),
  );
  const missingDecisions = reviewItems.filter(
    (item) => !decisions.has(item.id),
  );
  if (missingDecisions.length) {
    throw new Error(
      `${missingDecisions.length} ${input.side === "old" ? "Old" : "New"} normalization review item(s) still require confirmation.`,
    );
  }
  const excludedChoAccessions = new Set(
    reviewItems.flatMap((item) =>
      decisions.get(item.id)?.disposition === "exclude-cho-proteins"
        ? item.choAccessions
        : [],
    ),
  );
  const groups = new Map<string, ProteinGroupAccumulator>();
  const warnings = [...fasta.warnings, ...parsed.warnings];
  let acceptedRows = 0;
  const quantitationStandards: NormalizationQuantitationStandardObservation[] =
    [];

  for (const row of parsed.rows) {
    if (!confidencePass(row.confidence, input.settings.confidenceThreshold))
      continue;
    if (row.sequence.length < input.settings.minimumPeptideLength) continue;
    const resolved = reviewForRow(input.side, row, fasta);
    let choAccessions = resolved.choAccessions;
    if (resolved.kind) {
      const disposition = decisions.get(resolved.id)?.disposition;
      if (disposition === "retain-quantitation-standard") {
        quantitationStandards.push({
          side: input.side,
          reviewItemId: resolved.id,
          sourceRow: row.rowNumber,
          accessionField: row.accessionField,
          names: row.names,
          peptideSequence: row.sequence,
          modifications: row.modifications,
          confidence: row.confidence,
          intensity: row.intensity,
        });
        continue;
      }
      if (resolved.kind === "reverse-decoy") continue;
      if (disposition !== "keep-cho-only") continue;
    }
    choAccessions = choAccessions.filter(
      (accession) => !excludedChoAccessions.has(accession),
    );
    const references = choAccessions.flatMap((accession) => {
      const reference = fasta.proteins.get(accession);
      return reference ? [reference] : [];
    });
    if (!references.length) continue;

    // ProteinPilot's ordered Accessions field is the authoritative protein
    // group. The first retained CHO member supplies the representative sequence
    // used by the current sequence-comparison engine.
    const groupKey = references
      .map((reference) => reference.accession)
      .join("\u001f");
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        accessions: references.map((reference) => reference.accession),
        references,
        peptides: new Map(),
      };
      groups.set(groupKey, group);
    }
    const representative = group.references[0]!;
    const occurrences = allOccurrences(representative.sequence, row.sequence);
    if (!occurrences.length && warnings.length < 40) {
      warnings.push(
        `ProteinPilot group ${group.accessions.join("; ")} retained peptide ${row.sequence}, but it was not found in representative accession ${representative.accession}.`,
      );
    }
    let peptide = group.peptides.get(row.sequence);
    if (!peptide) {
      peptide = {
        sequence: row.sequence,
        modifications: new Set(),
        intensities: new Map(),
        occurrences,
      };
      group.peptides.set(row.sequence, peptide);
    }
    if (row.modifications) peptide.modifications.add(row.modifications);
    peptide.intensities.set(row.rowNumber, row.intensity);
    acceptedRows += 1;
  }

  const filtered = [...groups.values()].filter(
    (group) => group.peptides.size >= input.minimumProteinPeptides,
  );
  const sequenceOwners = new Map<string, Set<string>>();
  for (const group of filtered) {
    const groupKey = group.accessions.join("\u001f");
    for (const peptide of group.peptides.values()) {
      let owners = sequenceOwners.get(peptide.sequence);
      if (!owners) {
        owners = new Set();
        sequenceOwners.set(peptide.sequence, owners);
      }
      for (const candidate of filtered) {
        if (
          candidate.references.some((reference) =>
            reference.sequence.includes(peptide.sequence),
          )
        )
          owners.add(candidate.accessions.join("\u001f"));
      }
      if (!owners.size) owners.add(groupKey);
    }
  }

  const proteinGroups: ProteinGroup[] = filtered.map((group, index) => {
    const representative = group.references[0]!;
    const sequence = representative.sequence;
    const peptides: PeptideEvidence[] = [...group.peptides.values()].map(
      (peptide) => {
        const occurrences = peptide.occurrences ?? [];
        const first = occurrences[0] ?? { start: 0, end: 0 };
        const intensities = [...peptide.intensities.values()];
        const totalArea = mean(intensities);
        return {
          key: `${peptide.sequence}:${first.start}-${first.end}`,
          sequence: peptide.sequence,
          modifiedSequence: peptide.modifications.size
            ? `${peptide.sequence} [${[...peptide.modifications].join("; ")}]`
            : peptide.sequence,
          start: first.start,
          end: first.end,
          totalArea,
          proteotypic: (sequenceOwners.get(peptide.sequence)?.size ?? 0) === 1,
          intensityObservationCount: intensities.length,
          minimumIntensity: Math.min(...intensities),
          maximumIntensity: Math.max(...intensities),
          occurrences,
        };
      },
    );
    const top3Sum = [...peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0);
    return {
      id: `${input.side}:source-group:${index}`,
      side: input.side,
      sequence,
      length: sequence.length,
      accessions: group.accessions,
      names: group.references
        .map((reference) => reference.name)
        .filter(Boolean),
      descriptions: group.references
        .map((reference) => reference.description)
        .filter(Boolean),
      preferredNames: group.references
        .map((reference) => reference.preferredName)
        .filter(Boolean),
      peptides,
      peptideCount: peptides.length,
      uniquePeptideCount: peptides.length,
      top3Sum,
      totalArea: peptides.reduce((sum, peptide) => sum + peptide.totalArea, 0),
      sourceGrouping: {
        origin: "search-engine",
        sourceFormat: "proteinpilot",
        representativeAccession: representative.accession,
      },
    };
  });

  return {
    summary,
    quantitationStandards,
    database: {
      side: input.side,
      summary: {
        fileName: input.resultFileName,
        sheetName: "ProteinPilot Peptide Summary",
        rowsRead: parsed.rowsRead,
        identifiedRows: acceptedRows,
        proteinsBeforeFilter: groups.size,
        proteinsAfterFilter: filtered.length,
        sequenceGroups: proteinGroups.length,
        warnings,
        fileSha256: sha256(input.resultBuffer),
        sourceFormat: "proteinpilot",
        fastaFileName: input.fastaFileName,
        fastaSha256: sha256(input.fastaBuffer),
        confidenceAcceptedRows: summary.confidenceAcceptedRows,
        shortPeptideRows: summary.shortPeptideRows,
        reverseDecoyRows: summary.reverseDecoyRows,
        nonFastaRows: summary.nonFastaRows,
        mixedAssignmentRows: summary.mixedAssignmentRows,
      },
      proteins: proteinGroups,
    },
  };
}
