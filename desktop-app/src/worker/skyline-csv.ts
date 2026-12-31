import type {
  DatabaseSide,
  NormalizationQuantitationStandardObservation,
  NormalizationReviewDecision,
  NormalizationReviewItem,
  NormalizationSettings,
  NormalizationSideSummary,
  NumericThresholdOperator,
  ParsedDatabase,
  PeptideEvidence,
  ProteinGroup,
} from "../shared/domain";

import {
  allOccurrences,
  parseFasta,
  sha256,
  stableReviewId,
  suggestedReview,
  type FastaProtein,
  type ParsedFasta,
} from "./proteinpilot";

type SkylineCsvRow = {
  rowNumber: number;
  accessionField: string;
  description: string;
  identified: boolean;
  sequence: string;
  modifiedSequence: string;
  intensity: number;
  libraryProbabilityScore?: number;
  libraryScore1?: number;
};

type RowResolution = {
  accessions: string[];
  choAccessions: string[];
  externalAccessions: string[];
} & (
  | { kind: NormalizationReviewItem["kind"]; id: string }
  | { kind?: never; id?: never }
);

type ReviewAccumulator = Omit<
  NormalizationReviewItem,
  "rowCount" | "distinctPeptideCount"
> & {
  rows: number;
  peptides: Set<string>;
};

type PeptideAccumulator = {
  sequence: string;
  modifiedSequences: Set<string>;
  intensities: number[];
  occurrences: PeptideEvidence["occurrences"];
};

type ProteinGroupAccumulator = {
  accessions: string[];
  references: FastaProtein[];
  peptides: Map<string, PeptideAccumulator>;
};

const requiredColumns = [
  "Protein Accession",
  "Peptide Sequence",
  "Peptide Modified Sequence Full Names",
  "Identified",
  "Total Area",
] as const;

export function parseCsv(text: string, strict = false): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') quoted = false;
      else value += character;
      continue;
    }
    if (character === '"') quoted = true;
    else if (character === ",") {
      row.push(value);
      value = "";
    } else if (character === "\n") {
      row.push(value.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      value = "";
    } else value += character;
  }
  if (strict && quoted)
    throw new Error("Unclosed quoted field in protein list.");
  if (value || row.length) {
    row.push(value.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows;
}

function numeric(value: string) {
  const parsed = Number(value.trim().replaceAll(",", ""));
  return Number.isFinite(parsed) ? parsed : undefined;
}

function identified(value: string) {
  return ["true", "yes", "1"].includes(value.trim().toLowerCase());
}

function parseRows(buffer: Buffer, settings: NormalizationSettings) {
  const records = parseCsv(buffer.toString("utf8").replace(/^\uFEFF/, ""));
  const headers = records.shift()?.map((header) => header.trim()) ?? [];
  const indexes = new Map(headers.map((header, index) => [header, index]));
  const missing: string[] = requiredColumns.filter(
    (column) => !indexes.has(column),
  );
  if (settings.skylineLibraryProbabilityEnabled)
    if (!indexes.has("Library Probability Score"))
      missing.push("Library Probability Score");
  if (settings.skylineLibraryScore1Enabled)
    if (!indexes.has("Library Score1")) missing.push("Library Score1");
  if (missing.length) {
    throw new Error(
      `Skyline CSV is missing required column${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}`,
    );
  }
  const warnings: string[] = [];
  const rows: SkylineCsvRow[] = [];
  let malformedRows = 0;
  const cell = (record: string[], column: string) =>
    record[indexes.get(column) ?? -1]?.trim() ?? "";
  for (const [offset, record] of records.entries()) {
    if (!record.some((entry) => entry.trim())) continue;
    if (record.length !== headers.length) {
      malformedRows += 1;
      continue;
    }
    const sequence = cell(record, "Peptide Sequence")
      .replace(/[^A-Za-z]/g, "")
      .toUpperCase();
    const intensity = numeric(cell(record, "Total Area"));
    if (!cell(record, "Protein Accession") || !sequence) {
      if (warnings.length < 20)
        warnings.push(
          `Skipped row ${offset + 2}: missing protein accession or peptide sequence.`,
        );
      continue;
    }
    rows.push({
      rowNumber: offset + 2,
      accessionField: cell(record, "Protein Accession"),
      description: cell(record, "Protein Description"),
      identified: identified(cell(record, "Identified")),
      sequence,
      modifiedSequence:
        cell(record, "Peptide Modified Sequence Full Names") || sequence,
      intensity: intensity ?? 0,
      libraryProbabilityScore: numeric(
        cell(record, "Library Probability Score"),
      ),
      libraryScore1: numeric(cell(record, "Library Score1")),
    });
    if (intensity === undefined && identified(cell(record, "Identified"))) {
      if (warnings.length < 20)
        warnings.push(
          `Row ${offset + 2} is identified but has no numeric Total Area; zero was retained for abundance.`,
        );
    }
  }
  if (malformedRows)
    warnings.push(
      `${malformedRows} row(s) had an unexpected number of comma-delimited columns.`,
    );
  return {
    rows,
    rowsRead: records.filter((record) => record.some((entry) => entry.trim()))
      .length,
    warnings,
  };
}

function parseAccessions(field: string) {
  return [
    ...new Set(
      field
        .split(/\s+\/\s+|\s*;\s*/)
        .map((token) => token.trim())
        .filter(Boolean)
        .map((token) => {
          const parts = token.split("|");
          return parts.length >= 2
            ? parts[1]!
            : token.replace(/^(?:REV_|DECOY_|RRRRR)/i, "");
        }),
    ),
  ];
}

function reviewForRow(
  side: DatabaseSide,
  row: SkylineCsvRow,
  fasta: ParsedFasta,
): RowResolution {
  const accessions = parseAccessions(row.accessionField);
  const choAccessions = accessions.filter(
    (accession) => fasta.proteins.get(accession)?.organismId === "10029",
  );
  const externalAccessions = accessions.filter(
    (accession) => !choAccessions.includes(accession),
  );
  const reverse = /(?:^|\s|\/)(?:REV_|DECOY_|RRRRR|REVERSED)/i.test(
    row.accessionField,
  );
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

function thresholdPass(
  value: number | undefined,
  operator: NumericThresholdOperator,
  threshold: number,
) {
  if (value === undefined) return false;
  return operator === "less-than-or-equal"
    ? value <= threshold
    : value >= threshold;
}

function optionalScoresPass(
  row: SkylineCsvRow,
  settings: NormalizationSettings,
) {
  if (
    settings.skylineLibraryProbabilityEnabled &&
    !thresholdPass(
      row.libraryProbabilityScore,
      settings.skylineLibraryProbabilityOperator ?? "less-than-or-equal",
      settings.skylineLibraryProbabilityThreshold ?? 0.01,
    )
  )
    return false;
  if (
    settings.skylineLibraryScore1Enabled &&
    !thresholdPass(
      row.libraryScore1,
      settings.skylineLibraryScore1Operator ?? "greater-than-or-equal",
      settings.skylineLibraryScore1Threshold ?? 1,
    )
  )
    return false;
  return true;
}

function createsEvidence(row: SkylineCsvRow, settings: NormalizationSettings) {
  return (
    row.identified &&
    row.sequence.length >= settings.minimumPeptideLength &&
    optionalScoresPass(row, settings)
  );
}

function createReviewItems(
  side: DatabaseSide,
  rows: SkylineCsvRow[],
  fasta: ParsedFasta,
  settings: NormalizationSettings,
) {
  const review = new Map<string, ReviewAccumulator>();
  for (const row of rows) {
    if (!createsEvidence(row, settings)) continue;
    const resolved = reviewForRow(side, row, fasta);
    if (!resolved.kind) continue;
    let item = review.get(resolved.id);
    if (!item) {
      item = {
        id: resolved.id,
        side,
        kind: resolved.kind,
        accessionField: row.accessionField,
        names: row.description,
        choAccessions: resolved.choAccessions,
        externalAccessions: resolved.externalAccessions,
        ...suggestedReview(resolved.kind, row.accessionField, row.description),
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
  rows: SkylineCsvRow[],
  fasta: ParsedFasta,
  settings: NormalizationSettings,
  reviewItems: NormalizationReviewItem[],
): NormalizationSideSummary {
  let identifiedAcceptedRows = 0;
  let optionalScoreRejectedRows = 0;
  let shortPeptideRows = 0;
  let acceptedChoRows = 0;
  let reverseDecoyRows = 0;
  let nonFastaRows = 0;
  let mixedAssignmentRows = 0;
  let sequenceMismatchRows = 0;
  for (const row of rows) {
    if (row.identified) identifiedAcceptedRows += 1;
    if (row.sequence.length < settings.minimumPeptideLength)
      shortPeptideRows += 1;
    if (row.identified && !optionalScoresPass(row, settings))
      optionalScoreRejectedRows += 1;
    if (!createsEvidence(row, settings)) continue;
    const resolved = reviewForRow(side, row, fasta);
    if (resolved.kind) {
      if (resolved.kind === "reverse-decoy") reverseDecoyRows += 1;
      else if (resolved.kind === "mixed-assignment") mixedAssignmentRows += 1;
      else nonFastaRows += 1;
      continue;
    }
    const matched = resolved.choAccessions.some((accession) =>
      fasta.proteins.get(accession)?.sequence.includes(row.sequence),
    );
    if (matched) acceptedChoRows += 1;
    else sequenceMismatchRows += 1;
  }
  return {
    side,
    resultFileName,
    fastaFileName,
    rowsRead,
    confidenceAcceptedRows: identifiedAcceptedRows,
    identifiedAcceptedRows,
    optionalScoreRejectedRows,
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

export function previewSkylineCsvSide(input: {
  side: DatabaseSide;
  resultBuffer: Buffer;
  resultFileName: string;
  fastaBuffer: Buffer;
  fastaFileName: string;
  settings: NormalizationSettings;
}) {
  const fasta = parseFasta(input.fastaBuffer);
  const parsed = parseRows(input.resultBuffer, input.settings);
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

export function parseSkylineCsvSide(input: {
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
  const parsed = parseRows(input.resultBuffer, input.settings);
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
  const quantitationStandards: NormalizationQuantitationStandardObservation[] =
    [];
  let acceptedRows = 0;

  for (const row of parsed.rows) {
    if (!createsEvidence(row, input.settings)) continue;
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
          names: row.description,
          peptideSequence: row.sequence,
          modifications: row.modifiedSequence,
          identified: row.identified,
          libraryProbabilityScore: row.libraryProbabilityScore,
          libraryScore1: row.libraryScore1,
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

    // The ordered Protein Accession field is the authoritative Skyline group.
    // Only explicitly reviewed non-FASTA members are removed from a mixed group.
    const groupKey = resolved.accessions.join("\u001f");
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
        `Skyline group ${group.accessions.join("; ")} retained peptide ${row.sequence}, but it was not found in representative accession ${representative.accession}.`,
      );
    }
    let peptide = group.peptides.get(row.sequence);
    if (!peptide) {
      peptide = {
        sequence: row.sequence,
        modifiedSequences: new Set(),
        intensities: [],
        occurrences,
      };
      group.peptides.set(row.sequence, peptide);
    }
    if (row.modifiedSequence)
      peptide.modifiedSequences.add(row.modifiedSequence);
    peptide.intensities.push(row.intensity);
    acceptedRows += 1;
  }

  const filtered = [...groups.values()].filter(
    (group) => group.peptides.size >= input.minimumProteinPeptides,
  );
  const sequenceOwners = new Map<string, Set<string>>();
  const groupKeys = new Map(
    filtered.map((group) => [group, group.accessions.join("\u001f")]),
  );
  const prefixOwners = new Map<string, Set<ProteinGroupAccumulator>>();
  for (const group of filtered) {
    for (const reference of group.references) {
      const prefixes = new Set<string>();
      for (let index = 0; index <= reference.sequence.length - 6; index += 1)
        prefixes.add(reference.sequence.slice(index, index + 6));
      for (const prefix of prefixes) {
        let candidates = prefixOwners.get(prefix);
        if (!candidates) {
          candidates = new Set();
          prefixOwners.set(prefix, candidates);
        }
        candidates.add(group);
      }
    }
  }
  for (const group of filtered) {
    for (const peptide of group.peptides.values()) {
      if (sequenceOwners.has(peptide.sequence)) continue;
      let owners = sequenceOwners.get(peptide.sequence);
      if (!owners) {
        owners = new Set();
        sequenceOwners.set(peptide.sequence, owners);
      }
      const candidates =
        peptide.sequence.length >= 6
          ? (prefixOwners.get(peptide.sequence.slice(0, 6)) ?? [])
          : filtered;
      for (const candidate of candidates) {
        if (
          candidate.references.some((reference) =>
            reference.sequence.includes(peptide.sequence),
          )
        )
          owners.add(groupKeys.get(candidate)!);
      }
    }
  }

  const proteinGroups: ProteinGroup[] = filtered.map((group, index) => {
    const representative = group.references[0]!;
    const peptides: PeptideEvidence[] = [...group.peptides.values()].map(
      (peptide) => {
        const occurrences = peptide.occurrences ?? [];
        const first = occurrences[0] ?? { start: 0, end: 0 };
        // Maximum precursor Total Area preserves the established Skyline
        // import behavior when several charge states report one peptide.
        const totalArea = Math.max(...peptide.intensities);
        return {
          key: `${peptide.sequence}:${first.start}-${first.end}`,
          sequence: peptide.sequence,
          modifiedSequence:
            [...peptide.modifiedSequences].join("; ") || peptide.sequence,
          start: first.start,
          end: first.end,
          totalArea,
          proteotypic: (sequenceOwners.get(peptide.sequence)?.size ?? 0) === 1,
          intensityObservationCount: peptide.intensities.length,
          minimumIntensity: Math.min(...peptide.intensities),
          maximumIntensity: totalArea,
          occurrences,
        };
      },
    );
    const top3Sum = [...peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0);
    return {
      id: `${input.side}:skyline-source-group:${index}`,
      side: input.side,
      sequence: representative.sequence,
      length: representative.sequence.length,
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
        sourceFormat: "skyline-csv",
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
        sheetName: "Skyline CSV",
        rowsRead: parsed.rowsRead,
        identifiedRows: acceptedRows,
        proteinsBeforeFilter: groups.size,
        proteinsAfterFilter: filtered.length,
        sequenceGroups: proteinGroups.length,
        warnings,
        fileSha256: sha256(input.resultBuffer),
        sourceFormat: "skyline-csv",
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
