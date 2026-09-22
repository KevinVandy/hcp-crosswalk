import ExcelJS from "exceljs";
import {
  alignmentEvidenceFingerprint,
  isAlignmentResultCurrent,
} from "../shared/alignment-rescue";
import { buildRefinedAlignment } from "../shared/refined-alignment";
import { projectDatabaseLabels } from "../shared/database-labels";

import { normalizeReviewStatus, reviewStatusLabels } from "../shared/domain";
import type {
  AnyComparisonProject,
  ComparisonProject,
  DatabaseSide,
  ParsedDatabase,
  ProteinGroup,
} from "../shared/domain";
import type { LegacyComparisonProject } from "../shared/domain-v1";
import {
  initializeProjectReconciliation,
  pairDispositionLabels,
} from "../shared/reconciliation";
import {
  activeComparisonRows,
  effectiveDatabases,
  exclusionReasonLabels,
  projectWithEffectiveExclusions,
} from "../shared/exclusions";

const reportColors = {
  navy: "17365D",
  blue: "D9EAF7",
  green: "E2F0D9",
  amber: "FFF2CC",
  red: "FCE4D6",
  gray: "E7E6E6",
  white: "FFFFFF",
  text: "1F2937",
};

function sourceFormatLabel(format: string) {
  if (format === "proteinpilot") return "ProteinPilot";
  if (format === "skyline-csv") return "Skyline CSV";
  return "Skyline";
}

function styleHeader(row: ExcelJS.Row) {
  row.height = 24;
  row.font = { bold: true, color: { argb: reportColors.white } };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: reportColors.navy },
  };
  row.alignment = { vertical: "middle", wrapText: true };
}

function styleDataSheet(sheet: ExcelJS.Worksheet) {
  sheet.properties.defaultRowHeight = 18;
  sheet.views = [{ state: "frozen", ySplit: 1, showGridLines: false }];
  styleHeader(sheet.getRow(1));
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.alignment = { vertical: "top" };
    if (rowNumber % 2 === 0) {
      row.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "F7F9FC" },
      };
    }
  });
  for (const column of sheet.columns) {
    column.alignment = { vertical: "top", wrapText: false };
  }
}

function configureSheet(
  sheet: ExcelJS.Worksheet,
  columns: Partial<ExcelJS.Column>[],
) {
  sheet.columns = columns;
  if (columns.length) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }
  styleDataSheet(sheet);
}

function top3Sum(
  protein: ComparisonProject["oldDatabase"]["proteins"][number],
) {
  return (
    protein.top3Sum ??
    [...protein.peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0)
  );
}

export type UniqueAbundanceRow = {
  protein: ProteinGroup;
  rank: number;
  populationSize: number;
  percentile: number;
  percentileBin: string;
  top3: number;
};

export type UniqueAbundanceSnapshot = {
  populationSize: number;
  uniqueProteinCount: number;
  rows: UniqueAbundanceRow[];
  bins: Array<{ label: string; count: number; fraction: number }>;
};

const percentileBinLabels = Array.from({ length: 10 }, (_, index) =>
  index === 9 ? "90% to 100%" : `${index * 10}% to <${(index + 1) * 10}%`,
);

export function buildUniqueAbundanceSnapshot(
  project: ComparisonProject,
  database: ParsedDatabase,
  side: DatabaseSide,
): UniqueAbundanceSnapshot {
  const ranked = [...database.proteins]
    .map((protein) => ({ protein, top3: top3Sum(protein) }))
    .sort(
      (left, right) =>
        right.top3 - left.top3 ||
        (
          left.protein.sourceGrouping?.representativeAccession ??
          left.protein.accessions[0] ??
          left.protein.id
        ).localeCompare(
          right.protein.sourceGrouping?.representativeAccession ??
            right.protein.accessions[0] ??
            right.protein.id,
        ),
    );
  const populationSize = ranked.length;
  const uniqueIds = new Set(
    (project.reconciliation?.proteins ?? [])
      .filter(
        (protein) => protein.side === side && protein.outcome === "unique",
      )
      .map((protein) => protein.proteinId),
  );
  let previousTop3: number | undefined;
  let rank = 0;
  const allRows = ranked.map((entry, index) => {
    if (previousTop3 === undefined || entry.top3 !== previousTop3) {
      rank = index + 1;
      previousTop3 = entry.top3;
    }
    const percentile =
      populationSize <= 1 ? 1 : (populationSize - rank) / (populationSize - 1);
    const binIndex = Math.min(9, Math.floor(percentile * 10));
    return {
      ...entry,
      rank,
      populationSize,
      percentile,
      percentileBin: percentileBinLabels[binIndex]!,
    };
  });
  const rows = allRows.filter(({ protein }) => uniqueIds.has(protein.id));
  const counts = percentileBinLabels.map(
    (label) => rows.filter((row) => row.percentileBin === label).length,
  );
  return {
    populationSize,
    uniqueProteinCount: rows.length,
    rows,
    bins: percentileBinLabels.map((label, index) => ({
      label,
      count: counts[index]!,
      fraction: rows.length ? counts[index]! / rows.length : 0,
    })),
  };
}

function distinctPeptideCount(
  database: ComparisonProject["oldDatabase"],
  predicate: (proteotypic: boolean) => boolean = () => true,
) {
  return new Set(
    database.proteins.flatMap((protein) =>
      protein.peptides
        .filter((peptide) => predicate(peptide.proteotypic))
        .map((peptide) => peptide.sequence),
    ),
  ).size;
}

function joinOrNull(values: Array<string | number>) {
  return values.length ? values.join("; ") : null;
}

function addSummary(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const labels = projectDatabaseLabels(project);
  const sheet = workbook.addWorksheet("Report Guide");
  sheet.addRows([
    ["HCP Crosswalk analysis report", "Value"],
    ["Report snapshot", project.createdAt],
    [`${labels.old} search file`, project.oldDatabase.summary.fileName],
    [`${labels.new} search file`, project.newDatabase.summary.fileName],
    [
      "Reconciliation status",
      (project.reconciliation?.counts.old["needs-reconciliation"] ?? 0) +
        (project.reconciliation?.counts.new["needs-reconciliation"] ?? 0) ===
      0
        ? "No proteins currently need reconciliation"
        : "Reconciliation remains in progress",
    ],
    [
      "Active reconciliation warnings",
      project.reconciliation?.warnings.length ?? 0,
    ],
    [],
    ["Worksheet", "Purpose"],
    [
      "Original Search Summary",
      "Counts from each imported search before cross-database reconciliation.",
    ],
    ...(project.normalization
      ? [
          [
            "Normalization Summary",
            "Import acceptance rules, clean-FASTA scope, conditioning counts, and declared upstream processing.",
          ],
          [
            "Import Review",
            "Every flagged decoy, non-FASTA, and mixed-species assignment with its confirmed disposition.",
          ],
          [
            "Quantitation Standards",
            "Search observations retained separately for future quantitation; these do not contribute to HCP counts or reconciliation.",
          ],
        ]
      : []),
    [
      "Old Search Proteins",
      `Search-engine protein groups and LC-MS measurements retained from the ${labels.old} search (Database A).`,
    ],
    [
      "New Search Proteins",
      `Search-engine protein groups and LC-MS measurements retained from the ${labels.new} search (Database B).`,
    ],
    [
      "Old Search Peptides",
      `Detected ${labels.old} peptide evidence by protein group.`,
    ],
    [
      "New Search Peptides",
      `Detected ${labels.new} peptide evidence by protein group.`,
    ],
    [
      "Reconciled Summary",
      "Current protein outcomes and equivalence-mapping counts at export time.",
    ],
    [
      "Exclusion Summary",
      "Imported and currently included protein and peptide counts after analyst exclusions.",
    ],
    [
      "Excluded Proteins",
      "Protein-group exclusions and their current audit status.",
    ],
    [
      "Excluded Peptides",
      "Peptide-evidence exclusions and their effect on protein retention.",
    ],
    [
      "Exclusion Audit Log",
      "Every exclusion and restoration with reason, note, time, and affected pairs.",
    ],
    [
      "Reconciled Proteins",
      "One final current outcome for every Old and New protein.",
    ],
    [
      "Old Unique Abundance",
      "Old-search unique protein groups ranked by Top3 against all included Old-search protein groups, with 10-percentile histogram bins.",
    ],
    [
      "New Unique Abundance",
      "New-search unique protein groups ranked by Top3 against all included New-search protein groups, with 10-percentile histogram bins.",
    ],
    [
      "Equivalence Mappings",
      "Accepted Old-to-New mappings, including provisional and analyst-confirmed mappings.",
    ],
    [
      "Candidate Pair Details",
      "Every candidate pair and its evidence and reconciliation decision.",
    ],
    [
      "Equivalence Components",
      "Many-to-many connected components formed by accepted mappings.",
    ],
    [
      "Reconciliation Warnings",
      "Active and acknowledged warnings at export time, with affected pairs and acknowledgement notes.",
    ],
    [
      "Audit Trail",
      "Immutable analyst-event history with revisions, current-note context, local display time, time zone, and canonical UTC timestamps.",
    ],
    [
      "Pair Peptide Evidence",
      "Peptide evidence placed in the context of each candidate pair.",
    ],
    ["BLAST HSPs", "Retained sequence-alignment segments for reproducibility."],
    [
      "Alignment Results",
      "Standard and analyst-triggered rescue alignments, preferred selection, settings, statistics, and complete aligned sequences.",
    ],
    [
      "Settings and Provenance",
      "Analysis thresholds, input hashes, engine version, and BLAST parameters.",
    ],
  ]);
  sheet.columns = [{ width: 34 }, { width: 100 }];
  sheet.views = [{ showGridLines: false }];
  styleHeader(sheet.getRow(1));
  styleHeader(sheet.getRow(8));
  sheet.getColumn(2).alignment = { vertical: "top", wrapText: true };
  sheet.getRow(5).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: {
      argb:
        (project.reconciliation?.counts.old["needs-reconciliation"] ?? 0) +
          (project.reconciliation?.counts.new["needs-reconciliation"] ?? 0) ===
        0
          ? reportColors.green
          : reportColors.amber,
    },
  };
}

function addOriginalSearchSummary(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const labels = projectDatabaseLabels(project);
  const sheet = workbook.addWorksheet("Original Search Summary");
  configureSheet(sheet, [
    { header: "Metric", key: "metric", width: 42 },
    { header: labels.old, key: "old", width: 24 },
    { header: labels.new, key: "new", width: 24 },
    { header: "Definition", key: "definition", width: 90 },
  ]);
  const old = project.oldDatabase;
  const next = project.newDatabase;
  const metrics = [
    [
      "Input rows read",
      old.summary.rowsRead,
      next.summary.rowsRead,
      "Data rows read from the selected native search result source.",
    ],
    [
      "Identified input rows",
      old.summary.identifiedRows,
      next.summary.identifiedRows,
      "Rows accepted into protein evidence after source-specific normalization and sequence validation.",
    ],
    [
      "Protein groups before minimum-peptide filter",
      old.summary.proteinsBeforeFilter,
      next.summary.proteinsBeforeFilter,
      "Source protein groups identified before applying the configured minimum peptide count.",
    ],
    [
      "Protein groups after minimum-peptide filter",
      old.summary.proteinsAfterFilter,
      next.summary.proteinsAfterFilter,
      "Source protein groups retained after the configured minimum peptide count.",
    ],
    [
      "Reported search-engine protein groups",
      old.proteins.length,
      next.proteins.length,
      "Native protein groups retained from the search engine; each group is one row in the protein report.",
    ],
    [
      "Distinct detected peptide sequences",
      distinctPeptideCount(old),
      distinctPeptideCount(next),
      "Distinct unmodified peptide sequences detected anywhere in that search after filtering.",
    ],
    [
      "Distinct proteotypic peptide sequences",
      distinctPeptideCount(old, Boolean),
      distinctPeptideCount(next, Boolean),
      "Distinct detected peptide sequences mapping to only one retained protein sequence group in that search.",
    ],
    [
      "Protein-peptide evidence records",
      old.proteins.reduce((sum, protein) => sum + protein.peptides.length, 0),
      next.proteins.reduce((sum, protein) => sum + protein.peptides.length, 0),
      "Protein-group/peptide observations. A shared peptide may appear for more than one protein group.",
    ],
    [
      "Import warnings",
      old.summary.warnings.length,
      next.summary.warnings.length,
      "Warnings recorded while parsing the input workbook.",
    ],
  ];
  for (const values of metrics) sheet.addRow(values);
  sheet.getColumn("old").numFmt = "#,##0";
  sheet.getColumn("new").numFmt = "#,##0";
}

function addNormalizationSheets(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const normalization = project.normalization;
  if (!normalization) return;
  const labels = projectDatabaseLabels(project);
  const summary = workbook.addWorksheet("Normalization Summary");
  configureSheet(summary, [
    { header: "Metric", key: "metric", width: 42 },
    { header: labels.old, key: "old", width: 24 },
    { header: labels.new, key: "new", width: 24 },
    { header: "Definition", key: "definition", width: 90 },
  ]);
  const rows: Array<[string, string | number, string | number, string]> = [
    [
      "Source format",
      normalization.format === "skyline-csv"
        ? "Skyline CSV + FASTA"
        : "ProteinPilot Peptide Summary",
      normalization.format === "skyline-csv"
        ? "Skyline CSV + FASTA"
        : "ProteinPilot Peptide Summary",
      normalization.format === "skyline-csv"
        ? "Native Skyline CSV source groups normalized against the clean FASTA."
        : "Native tab-delimited source files as provided to HCP Crosswalk.",
    ],
    ...(normalization.format === "proteinpilot"
      ? ([
          [
            "Minimum confidence (%)",
            normalization.settings.confidenceThreshold,
            normalization.settings.confidenceThreshold,
            "Inclusive user-selected threshold fixed when normalization was finalized.",
          ],
        ] as Array<[string, string | number, string | number, string]>)
      : ([
          [
            "Primary peptide acceptance",
            "Identified = True",
            "Identified = True",
            "Applied independently to each Skyline search before any optional library-score filter.",
          ],
          [
            "Library Probability Score filter",
            normalization.settings.skylineLibraryProbabilityEnabled
              ? `${normalization.settings.skylineLibraryProbabilityOperator === "greater-than-or-equal" ? "≥" : "≤"} ${normalization.settings.skylineLibraryProbabilityThreshold}`
              : "Disabled",
            normalization.settings.skylineLibraryProbabilityEnabled
              ? `${normalization.settings.skylineLibraryProbabilityOperator === "greater-than-or-equal" ? "≥" : "≤"} ${normalization.settings.skylineLibraryProbabilityThreshold}`
              : "Disabled",
            "Optional raw-score filter; not represented as a confidence percentage.",
          ],
          [
            "Library Score1 filter",
            normalization.settings.skylineLibraryScore1Enabled
              ? `${normalization.settings.skylineLibraryScore1Operator === "less-than-or-equal" ? "≤" : "≥"} ${normalization.settings.skylineLibraryScore1Threshold}`
              : "Disabled",
            normalization.settings.skylineLibraryScore1Enabled
              ? `${normalization.settings.skylineLibraryScore1Operator === "less-than-or-equal" ? "≤" : "≥"} ${normalization.settings.skylineLibraryScore1Threshold}`
              : "Disabled",
            "Optional raw-score filter; not represented as a confidence percentage.",
          ],
        ] as Array<[string, string | number, string | number, string]>)),
    [
      "Minimum peptide length (aa)",
      normalization.settings.minimumPeptideLength,
      normalization.settings.minimumPeptideLength,
      "Inclusive unmodified-sequence length fixed when normalization was finalized.",
    ],
    [
      "Intensity aggregation",
      normalization.format === "skyline-csv" ? "Maximum" : "Arithmetic mean",
      normalization.format === "skyline-csv" ? "Maximum" : "Arithmetic mean",
      normalization.format === "skyline-csv"
        ? "Maximum precursor Total Area per native Skyline group and unmodified peptide sequence, matching the legacy Skyline import behavior."
        : "Mean ProteinPilot Intensity (Peptide) per native ProteinPilot group and unmodified peptide sequence.",
    ],
    [
      "Source rows read",
      normalization.old.rowsRead,
      normalization.new.rowsRead,
      "All data rows in each supplied Peptide Summary.",
    ],
    [
      normalization.format === "skyline-csv"
        ? "Rows with Identified = True"
        : "Rows meeting confidence",
      normalization.old.confidenceAcceptedRows,
      normalization.new.confidenceAcceptedRows,
      normalization.format === "skyline-csv"
        ? "Rows passing Skyline's primary identification status before length and optional score conditioning."
        : "Rows meeting the inclusive confidence threshold before other conditioning.",
    ],
    ...(normalization.format === "skyline-csv"
      ? ([
          [
            "Rows rejected by optional score filters",
            normalization.old.optionalScoreRejectedRows ?? 0,
            normalization.new.optionalScoreRejectedRows ?? 0,
            "Identified rows rejected independently within their Old or New search by an enabled library-score filter.",
          ],
        ] as Array<[string, string | number, string | number, string]>)
      : []),
    [
      "Rows below minimum peptide length",
      normalization.old.shortPeptideRows,
      normalization.new.shortPeptideRows,
      "Rows retained in provenance but excluded from HCP evidence.",
    ],
    [
      "Reverse-decoy rows",
      normalization.old.reverseDecoyRows,
      normalization.new.reverseDecoyRows,
      "Rows flagged from RRRRR accessions or REVERSED names.",
    ],
    [
      "Non-FASTA rows",
      normalization.old.nonFastaRows,
      normalization.new.nonFastaRows,
      "Rows assigned only to proteins absent from the clean CHO FASTA.",
    ],
    [
      "Mixed CHO/non-FASTA rows",
      normalization.old.mixedAssignmentRows,
      normalization.new.mixedAssignmentRows,
      "Rows requiring an explicit decision because the assignment mixes clean-FASTA CHO and external accessions.",
    ],
    [
      "Clean FASTA entries",
      normalization.old.fastaChoEntries,
      normalization.new.fastaChoEntries,
      "Authoritative Cricetulus griseus entries carrying OX=10029.",
    ],
    [
      "Sequence-mismatch rows",
      normalization.old.sequenceMismatchRows,
      normalization.new.sequenceMismatchRows,
      "Threshold-passing CHO rows whose peptide could not be located in the referenced FASTA sequence.",
    ],
    [
      "Upstream filtering declared",
      normalization.settings.upstreamFiltered ? "Yes" : "No",
      normalization.settings.upstreamFiltered ? "Yes" : "No",
      normalization.settings.upstreamFilteringNote ||
        "No upstream filtering note supplied.",
    ],
  ];
  for (const row of rows) summary.addRow(row);

  const review = workbook.addWorksheet("Import Review");
  configureSheet(review, [
    { header: "Side", key: "side", width: 12 },
    { header: "Review ID", key: "id", width: 32 },
    { header: "Flag type", key: "kind", width: 22 },
    { header: "Reported accessions", key: "accessions", width: 70 },
    { header: "Reported name / description", key: "names", width: 80 },
    { header: "CHO FASTA accessions", key: "cho", width: 45 },
    { header: "External accessions", key: "external", width: 45 },
    { header: "Source rows", key: "rows", width: 14 },
    { header: "Distinct peptides", key: "peptides", width: 18 },
    { header: "Confirmed category", key: "category", width: 28 },
    { header: "Confirmed disposition", key: "disposition", width: 36 },
    { header: "Audit note", key: "note", width: 70 },
  ]);
  const decisions = new Map(
    normalization.decisions.map((decision) => [decision.itemId, decision]),
  );
  for (const item of normalization.reviewItems) {
    const decision = decisions.get(item.id);
    review.addRow({
      side: item.side === "old" ? "Old" : "New",
      id: item.id,
      kind: item.kind,
      accessions: item.accessionField,
      names: item.names,
      cho: joinOrNull(item.choAccessions),
      external: joinOrNull(item.externalAccessions),
      rows: item.rowCount,
      peptides: item.distinctPeptideCount,
      category: decision?.category ?? null,
      disposition: decision?.disposition ?? null,
      note: decision?.note ?? null,
    });
  }
  for (const key of ["rows", "peptides"])
    review.getColumn(key).numFmt = "#,##0";

  const standards = workbook.addWorksheet("Quantitation Standards");
  configureSheet(standards, [
    { header: "Side", key: "side", width: 12 },
    { header: "Review ID", key: "reviewId", width: 32 },
    { header: "Source row", key: "sourceRow", width: 15 },
    { header: "Reported accessions", key: "accessions", width: 65 },
    { header: "Reported name / description", key: "names", width: 75 },
    { header: "Peptide sequence", key: "sequence", width: 28 },
    { header: "Modifications", key: "modifications", width: 48 },
    { header: "Identified", key: "identified", width: 14 },
    { header: "Confidence (%)", key: "confidence", width: 18 },
    {
      header: "Library Probability Score",
      key: "libraryProbabilityScore",
      width: 26,
    },
    { header: "Library Score1", key: "libraryScore1", width: 18 },
    { header: "Intensity (Peptide)", key: "intensity", width: 22 },
    { header: "HCP analysis status", key: "status", width: 28 },
  ]);
  for (const observation of normalization.quantitationStandards ?? []) {
    standards.addRow({
      side: observation.side === "old" ? "Old" : "New",
      reviewId: observation.reviewItemId,
      sourceRow: observation.sourceRow,
      accessions: observation.accessionField,
      names: observation.names,
      sequence: observation.peptideSequence,
      modifications: observation.modifications || null,
      identified:
        observation.identified === undefined
          ? null
          : observation.identified
            ? "True"
            : "False",
      confidence: observation.confidence ?? null,
      libraryProbabilityScore: observation.libraryProbabilityScore ?? null,
      libraryScore1: observation.libraryScore1 ?? null,
      intensity: observation.intensity,
      status: "Excluded from HCP reconciliation",
    });
  }
  standards.getColumn("sourceRow").numFmt = "#,##0";
  standards.getColumn("confidence").numFmt = "0.0";
  standards.getColumn("libraryProbabilityScore").numFmt = "0.000000E+00";
  standards.getColumn("libraryScore1").numFmt = "0.###";
  standards.getColumn("intensity").numFmt = "0.000E+00";
}

function addReconciledSummary(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const labels = projectDatabaseLabels(project);
  const sheet = workbook.addWorksheet("Reconciled Summary");
  configureSheet(sheet, [
    { header: "Metric", key: "metric", width: 42 },
    { header: labels.old, key: "old", width: 24 },
    { header: labels.new, key: "new", width: 24 },
    { header: "Combined / mappings", key: "combined", width: 24 },
    { header: "Definition", key: "definition", width: 90 },
  ]);
  const counts = project.reconciliation!.counts;
  const effective = effectiveDatabases(project);
  const rows: Array<
    [
      string,
      number | string | null,
      number | string | null,
      number | string | null,
      string,
    ]
  > = [
    [
      "Total reported proteins",
      effective.oldDatabase.proteins.length,
      effective.newDatabase.proteins.length,
      effective.oldDatabase.proteins.length +
        effective.newDatabase.proteins.length,
      "Every retained protein sequence group receives exactly one current outcome.",
    ],
    [
      "Equivalent proteins",
      counts.old.equivalent,
      counts.new.equivalent,
      counts.old.equivalent + counts.new.equivalent,
      "Proteins participating in at least one currently accepted equivalence mapping.",
    ],
    [
      "Unique proteins",
      counts.old.unique,
      counts.new.unique,
      counts.old.unique + counts.new.unique,
      "Proteins with no accepted mapping and no candidate pair still needing reconciliation.",
    ],
    [
      "Needs reconciliation",
      counts.old["needs-reconciliation"],
      counts.new["needs-reconciliation"],
      counts.old["needs-reconciliation"] + counts.new["needs-reconciliation"],
      "Proteins with no accepted mapping and at least one pending candidate pair.",
    ],
    [
      "Accepted equivalence mappings",
      null,
      null,
      counts.acceptedPairs,
      "Accepted Old-to-New pair edges; a protein may participate in multiple mappings.",
    ],
    [
      "Provisional accepted mappings",
      null,
      null,
      counts.provisionalAcceptedPairs,
      "Accepted automatically from the configured reconciliation policy but not yet analyst-confirmed.",
    ],
    [
      "Analyst-confirmed pair decisions",
      null,
      null,
      counts.analystConfirmedPairs,
      "Candidate pairs with a saved analyst decision, regardless of disposition.",
    ],
    [
      "Equivalence components",
      null,
      null,
      counts.equivalenceComponents,
      "Connected Old/New protein groups formed by currently accepted mappings.",
    ],
    [
      "Active warnings",
      null,
      null,
      project.reconciliation!.warnings.length,
      "Warnings requiring correction or acknowledgement at export time.",
    ],
    [
      "Acknowledged current warnings",
      null,
      null,
      project.reconciliation!.acknowledgedWarnings.length,
      "Current evidence warnings acknowledged with an audit note.",
    ],
  ];
  for (const values of rows) sheet.addRow(values);
  for (const key of ["old", "new", "combined"])
    sheet.getColumn(key).numFmt = "#,##0";
  const lastProteinRow = 5;
  sheet.addRow([]);
  const checkRow = sheet.addRow({
    metric: "Outcome integrity check",
    old: { formula: "SUM(B3:B5)-B2", result: 0 },
    new: { formula: "SUM(C3:C5)-C2", result: 0 },
    combined: {
      formula: `SUM(D3:D5)-D2`,
      result: 0,
    },
    definition: `Zero confirms that equivalent + unique + needs reconciliation equals total proteins (summary rows 2-${lastProteinRow}).`,
  });
  checkRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: reportColors.green },
  };
}

function addEquivalenceMappings(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const labels = projectDatabaseLabels(project);
  const sheet = workbook.addWorksheet("Equivalence Mappings");
  configureSheet(sheet, [
    { header: "Comparison ID", key: "id", width: 42 },
    { header: `${labels.old} protein group ID`, key: "oldId", width: 38 },
    { header: `${labels.old} accessions`, key: "oldAccessions", width: 34 },
    { header: `${labels.old} description`, key: "oldDescription", width: 55 },
    { header: `${labels.new} protein group ID`, key: "newId", width: 38 },
    { header: `${labels.new} accessions`, key: "newAccessions", width: 34 },
    { header: `${labels.new} description`, key: "newDescription", width: 55 },
    { header: "Mapping status", key: "status", width: 22 },
    { header: "Decision origin", key: "origin", width: 28 },
    { header: "Exact full sequence", key: "exact", width: 20 },
    { header: "Shared detected peptides", key: "shared", width: 24 },
    { header: "Identity %", key: "identity", width: 14 },
    { header: `${labels.old} coverage %`, key: "oldCoverage", width: 20 },
    { header: `${labels.new} coverage %`, key: "newCoverage", width: 20 },
    { header: "Analyst note", key: "note", width: 65 },
  ]);
  for (const row of activeComparisonRows(project).filter(
    (candidate) => candidate.reconciliation?.current === "accepted-equivalent",
  )) {
    sheet.addRow({
      id: row.id,
      oldId: row.oldProtein?.id ?? null,
      oldAccessions: row.oldProtein?.accessions.join("; ") ?? null,
      oldDescription: row.oldProtein?.descriptions.join("; ") ?? null,
      newId: row.newProtein?.id ?? null,
      newAccessions: row.newProtein?.accessions.join("; ") ?? null,
      newDescription: row.newProtein?.descriptions.join("; ") ?? null,
      status:
        row.reconciliation?.origin === "analyst"
          ? "Analyst confirmed"
          : row.reconciliation?.origin === "automatic-exact"
            ? "Exact by definition"
            : "Provisional",
      origin: row.reconciliation?.origin ?? null,
      exact: row.exact ? "Yes" : "No",
      shared: row.peptideMetrics.sharedDetectedCount,
      identity: row.metrics?.identity ?? null,
      oldCoverage: row.metrics?.oldCoverage ?? null,
      newCoverage: row.metrics?.newCoverage ?? null,
      note: row.reconciliation?.note || null,
    });
  }
  sheet.getColumn("shared").numFmt = "#,##0";
  for (const key of ["identity", "oldCoverage", "newCoverage"])
    sheet.getColumn(key).numFmt = "0.0";
}

function addSearchProteinSheet(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
  side: "old" | "new",
) {
  const database = side === "old" ? project.oldDatabase : project.newDatabase;
  const sheet = workbook.addWorksheet(
    side === "old" ? "Old Search Proteins" : "New Search Proteins",
  );
  configureSheet(sheet, [
    { header: "Protein group ID", key: "id", width: 38 },
    { header: "Accessions", key: "accessions", width: 34 },
    {
      header: "Representative accession",
      key: "representativeAccession",
      width: 28,
    },
    { header: "Grouping source", key: "groupingSource", width: 22 },
    { header: "Preferred names", key: "preferredNames", width: 34 },
    { header: "Protein names", key: "names", width: 45 },
    { header: "Descriptions", key: "descriptions", width: 65 },
    { header: "Sequence length (aa)", key: "length", width: 20 },
    { header: "Detected peptides", key: "peptideCount", width: 18 },
    { header: "Proteotypic peptides", key: "proteotypicCount", width: 20 },
    { header: "Top3 Sum", key: "top3", width: 18 },
    { header: "Total Area", key: "totalArea", width: 18 },
    { header: "Detected peptide sequences", key: "peptides", width: 80 },
    { header: "Full protein sequence", key: "sequence", width: 80 },
  ]);
  for (const protein of database.proteins) {
    sheet.addRow({
      id: protein.id,
      accessions: protein.accessions.join("; "),
      representativeAccession:
        protein.sourceGrouping?.representativeAccession ??
        protein.accessions[0] ??
        null,
      groupingSource: protein.sourceGrouping
        ? `${sourceFormatLabel(protein.sourceGrouping.sourceFormat)} native group`
        : "Legacy project",
      preferredNames: joinOrNull(protein.preferredNames),
      names: joinOrNull(protein.names),
      descriptions: joinOrNull(protein.descriptions),
      length: protein.length,
      peptideCount: protein.peptideCount,
      proteotypicCount: protein.peptides.filter(
        (peptide) => peptide.proteotypic,
      ).length,
      top3: top3Sum(protein),
      totalArea: protein.totalArea,
      peptides: protein.peptides.map((peptide) => peptide.sequence).join("; "),
      sequence: protein.sequence,
    });
  }
  for (const key of ["length", "peptideCount", "proteotypicCount"])
    sheet.getColumn(key).numFmt = "#,##0";
  for (const key of ["top3", "totalArea"])
    sheet.getColumn(key).numFmt = "0.000E+00";
}

function addSearchPeptideSheet(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
  side: "old" | "new",
) {
  const database = side === "old" ? project.oldDatabase : project.newDatabase;
  const sheet = workbook.addWorksheet(
    side === "old" ? "Old Search Peptides" : "New Search Peptides",
  );
  configureSheet(sheet, [
    { header: "Protein group ID", key: "proteinId", width: 38 },
    { header: "Protein accessions", key: "accessions", width: 34 },
    { header: "Peptide sequence", key: "sequence", width: 28 },
    { header: "Modified sequence", key: "modified", width: 48 },
    { header: "First position", key: "start", width: 16 },
    { header: "Last position", key: "end", width: 16 },
    { header: "Length (aa)", key: "length", width: 14 },
    { header: "Total Area", key: "area", width: 18 },
    { header: "Intensity observations", key: "observations", width: 22 },
    { header: "Minimum intensity", key: "minimumIntensity", width: 20 },
    { header: "Maximum intensity", key: "maximumIntensity", width: 20 },
    { header: "All sequence positions", key: "occurrences", width: 48 },
    { header: "Proteotypic", key: "proteotypic", width: 14 },
  ]);
  for (const protein of database.proteins) {
    for (const peptide of protein.peptides) {
      sheet.addRow({
        proteinId: protein.id,
        accessions: protein.accessions.join("; "),
        sequence: peptide.sequence,
        modified: peptide.modifiedSequence,
        start: peptide.start,
        end: peptide.end,
        length: peptide.sequence.length,
        area: peptide.totalArea,
        observations: peptide.intensityObservationCount ?? 1,
        minimumIntensity: peptide.minimumIntensity ?? peptide.totalArea,
        maximumIntensity: peptide.maximumIntensity ?? peptide.totalArea,
        occurrences: peptide.occurrences
          ?.map(
            (occurrence) =>
              `${occurrence.previousAminoAcid ?? "-"}.${occurrence.start}-${occurrence.end}.${occurrence.nextAminoAcid ?? "-"}`,
          )
          .join("; "),
        proteotypic: peptide.proteotypic ? "Yes" : "No",
      });
    }
  }
  for (const key of ["start", "end", "length", "observations"])
    sheet.getColumn(key).numFmt = "#,##0";
  for (const key of ["area", "minimumIntensity", "maximumIntensity"])
    sheet.getColumn(key).numFmt = "0.000E+00";
}

function addProteinCrosswalk(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
  sheetName = "Candidate Pair Details",
) {
  const labels = projectDatabaseLabels(project);
  const sheet = workbook.addWorksheet(sheetName);
  const columns: Partial<ExcelJS.Column>[] = [
    { header: "Comparison ID", key: "id", width: 42 },
    { header: "Active in analysis", key: "active", width: 18 },
    { header: "Inactive reason", key: "inactiveReason", width: 28 },
    { header: "Assessment", key: "assessment", width: 22 },
    { header: "Candidate basis", key: "basis", width: 42 },
    { header: `${labels.old} accessions`, key: "oldAccessions", width: 30 },
    { header: `${labels.new} accessions`, key: "newAccessions", width: 30 },
    { header: `${labels.old} description`, key: "oldDescription", width: 55 },
    { header: `${labels.new} description`, key: "newDescription", width: 55 },
    { header: `${labels.old} length`, key: "oldLength", width: 16 },
    { header: `${labels.new} length`, key: "newLength", width: 16 },
    { header: "Identity %", key: "identity", width: 14 },
    { header: "Positive similarity %", key: "positive", width: 20 },
    { header: `${labels.old} coverage %`, key: "oldCoverage", width: 20 },
    { header: `${labels.new} coverage %`, key: "newCoverage", width: 20 },
    { header: "Selected HSPs", key: "selectedHsps", width: 16 },
    { header: "All HSPs", key: "allHsps", width: 12 },
    { header: "Bit score sum", key: "bitScore", width: 16 },
    { header: "E-value", key: "eValue", width: 16 },
    {
      header: `${labels.old} detected peptides`,
      key: "oldDetected",
      width: 24,
    },
    {
      header: `${labels.new} detected peptides`,
      key: "newDetected",
      width: 24,
    },
    { header: "Shared detected peptides", key: "shared", width: 24 },
    { header: "Shared containment %", key: "containment", width: 22 },
    { header: "Shared sequences", key: "sharedSequences", width: 65 },
    { header: `${labels.old} mappable`, key: "oldMappable", width: 18 },
    {
      header: `${labels.old} mappable %`,
      key: "oldMappablePercent",
      width: 20,
    },
    { header: `${labels.new} mappable`, key: "newMappable", width: 18 },
    {
      header: `${labels.new} mappable %`,
      key: "newMappablePercent",
      width: 20,
    },
    { header: "Sequence gate", key: "sequencePass", width: 16 },
    { header: "Shared-peptide gate", key: "sharedPass", width: 20 },
    { header: "Mapping gate", key: "mappingPass", width: 16 },
    { header: "Review status", key: "reviewStatus", width: 18 },
    { header: "Review note", key: "reviewNote", width: 55 },
    {
      header: "Initial reconciliation",
      key: "initialReconciliation",
      width: 32,
    },
    {
      header: "Current reconciliation",
      key: "currentReconciliation",
      width: 38,
    },
    { header: "Analyst confirmed", key: "confirmed", width: 18 },
    { header: "Decision origin", key: "decisionOrigin", width: 28 },
    { header: "Reconfirmation required", key: "reconfirmation", width: 24 },
    { header: `${labels.old} sequence`, key: "oldSequence", width: 70 },
    { header: `${labels.new} sequence`, key: "newSequence", width: 70 },
  ];
  configureSheet(sheet, columns);
  for (const row of project.rows) {
    sheet.addRow({
      id: row.id,
      active: row.active !== false,
      inactiveReason: row.inactiveReason ?? null,
      assessment: row.classification,
      basis: joinOrNull(row.candidateBasis),
      oldAccessions: row.oldProtein?.accessions.join("; ") ?? null,
      newAccessions: row.newProtein?.accessions.join("; ") ?? null,
      oldDescription: row.oldProtein?.descriptions.join("; ") ?? null,
      newDescription: row.newProtein?.descriptions.join("; ") ?? null,
      oldLength: row.oldProtein?.length ?? null,
      newLength: row.newProtein?.length ?? null,
      identity: row.metrics?.identity ?? null,
      positive: row.metrics?.positiveSimilarity ?? null,
      oldCoverage: row.metrics?.oldCoverage ?? null,
      newCoverage: row.metrics?.newCoverage ?? null,
      selectedHsps: row.metrics?.selectedHspIds.length ?? 0,
      allHsps: row.metrics?.hsps.length ?? 0,
      bitScore: row.metrics?.bitScore ?? null,
      eValue: row.metrics?.eValue ?? null,
      oldDetected: row.peptideMetrics.oldDetectedCount,
      newDetected: row.peptideMetrics.newDetectedCount,
      shared: row.peptideMetrics.sharedDetectedCount,
      containment: row.peptideMetrics.sharedContainmentPercent,
      sharedSequences: joinOrNull(row.peptideMetrics.sharedSequences),
      oldMappable: row.peptideMetrics.oldMappableCount,
      oldMappablePercent: row.peptideMetrics.oldMappablePercent,
      newMappable: row.peptideMetrics.newMappableCount,
      newMappablePercent: row.peptideMetrics.newMappablePercent,
      sequencePass: row.sequencePass,
      sharedPass: row.sharedPeptidePass,
      mappingPass: row.mappablePass,
      reviewStatus: reviewStatusLabels[row.reviewStatus],
      reviewNote: row.reviewNote,
      initialReconciliation: row.reconciliation
        ? pairDispositionLabels[row.reconciliation.initial]
        : "",
      currentReconciliation: row.reconciliation
        ? pairDispositionLabels[row.reconciliation.current]
        : "",
      confirmed: row.reconciliation?.confirmed ?? false,
      decisionOrigin: row.reconciliation?.origin ?? null,
      reconfirmation: row.reconciliation?.requiresReconfirmation ?? false,
      oldSequence: row.oldProtein?.sequence ?? null,
      newSequence: row.newProtein?.sequence ?? null,
    });
  }
}

function addFinalProteinOutcomes(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Reconciled Proteins");
  configureSheet(sheet, [
    { header: "Database", key: "side", width: 12 },
    { header: "Protein ID", key: "proteinId", width: 38 },
    { header: "Accessions", key: "accessions", width: 32 },
    {
      header: "Representative accession",
      key: "representativeAccession",
      width: 28,
    },
    { header: "Description", key: "description", width: 60 },
    { header: "Sequence length (aa)", key: "length", width: 20 },
    { header: "Reconciliation outcome", key: "outcome", width: 26 },
    { header: "Accepted pair IDs", key: "accepted", width: 60 },
    { header: "Pending pair IDs", key: "pending", width: 60 },
    { header: "Equivalent accessions", key: "counterparts", width: 45 },
    { header: "Unique peptide count", key: "uniquePeptides", width: 22 },
    {
      header: "Proteotypic peptide count",
      key: "proteotypicPeptides",
      width: 24,
    },
    { header: "Top3 Sum", key: "top3", width: 18 },
    { header: "Total Area", key: "totalArea", width: 18 },
  ]);
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  const effective = effectiveDatabases(project);
  const proteins = new Map(
    [...effective.oldDatabase.proteins, ...effective.newDatabase.proteins].map(
      (protein) => [`${protein.side}:${protein.id}`, protein],
    ),
  );
  for (const outcome of project.reconciliation?.proteins ?? []) {
    const protein = proteins.get(`${outcome.side}:${outcome.proteinId}`);
    if (!protein) continue;
    const counterparts = outcome.acceptedPairIds.flatMap((id) => {
      const row = rowsById.get(id);
      const other = outcome.side === "old" ? row?.newProtein : row?.oldProtein;
      return other?.accessions ?? [];
    });
    sheet.addRow({
      side: outcome.side === "old" ? "Old" : "New",
      proteinId: outcome.proteinId,
      accessions: protein.accessions.join("; "),
      representativeAccession:
        protein.sourceGrouping?.representativeAccession ??
        protein.accessions[0] ??
        null,
      description: joinOrNull(protein.descriptions),
      length: protein.length,
      outcome: outcome.outcome,
      accepted: joinOrNull(outcome.acceptedPairIds),
      pending: joinOrNull(outcome.pendingPairIds),
      counterparts: joinOrNull([...new Set(counterparts)]),
      uniquePeptides: protein.uniquePeptideCount ?? protein.peptideCount,
      proteotypicPeptides: protein.peptides.filter(
        (peptide) => peptide.proteotypic,
      ).length,
      top3: top3Sum(protein),
      totalArea: protein.totalArea,
    });
  }
  for (const key of ["length", "uniquePeptides", "proteotypicPeptides"])
    sheet.getColumn(key).numFmt = "#,##0";
  for (const key of ["top3", "totalArea"])
    sheet.getColumn(key).numFmt = "0.000E+00";
}

function addUniqueAbundanceSheet(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
  database: ParsedDatabase,
  side: DatabaseSide,
) {
  const label = side === "old" ? "Old" : "New";
  const snapshot = buildUniqueAbundanceSnapshot(project, database, side);
  const sheet = workbook.addWorksheet(`${label} Unique Abundance`);
  sheet.getCell("A1").value = `${label} unique protein Top3 distribution`;
  sheet.mergeCells("A1:M1");
  sheet.getCell("A1").font = {
    bold: true,
    size: 16,
    color: { argb: reportColors.text },
  };
  sheet.getCell("A2").value = "Search file";
  sheet.getCell("B2").value = database.summary.fileName;
  sheet.mergeCells("B2:M2");
  sheet.getCell("A3").value = "Method";
  sheet.getCell("B3").value =
    "Top3 is a relative abundance proxy: the sum of the three highest retained peptide intensity or area values for each protein group. Rank and percentile use all included protein groups in this search. No spiked-in quantitation standards or absolute protein abundance calculations are included.";
  sheet.mergeCells("B3:M4");
  sheet.getCell("B3").alignment = { vertical: "top", wrapText: true };
  sheet.getCell("A5").value = "Ranking population";
  sheet.getCell("B5").value = snapshot.populationSize;
  sheet.getCell("C5").value = "Unique protein groups";
  sheet.getCell("D5").value = snapshot.uniqueProteinCount;

  const detailHeaders = [
    "Top3 rank",
    "Rank within search",
    "Top3 percentile",
    "Percentile bin",
    "Top3 Sum",
    "Protein group ID",
    "Representative accession",
    "All accessions",
    "Preferred names",
    "Protein names",
    "Description",
    "Detected peptide count",
    "Proteotypic peptide count",
  ];
  sheet.getRow(7).values = detailHeaders;
  styleHeader(sheet.getRow(7));
  for (const row of snapshot.rows) {
    const protein = row.protein;
    sheet.addRow([
      row.rank,
      `${row.rank} of ${row.populationSize}`,
      row.percentile,
      row.percentileBin,
      row.top3,
      protein.id,
      protein.sourceGrouping?.representativeAccession ??
        protein.accessions[0] ??
        null,
      protein.accessions.join("; "),
      joinOrNull(protein.preferredNames),
      joinOrNull(protein.names),
      joinOrNull(protein.descriptions),
      protein.peptideCount,
      protein.peptides.filter((peptide) => peptide.proteotypic).length,
    ]);
  }

  sheet.getCell("O1").value = "Unique protein histogram";
  sheet.mergeCells("O1:Q1");
  sheet.getRow(2).getCell(15).value = "Top3 percentile bin";
  sheet.getRow(2).getCell(16).value = "Unique protein groups";
  sheet.getRow(2).getCell(17).value = "Percent of unique proteins";
  for (const rowNumber of [1, 2]) {
    for (let column = 15; column <= 17; column += 1) {
      const cell = sheet.getCell(rowNumber, column);
      cell.font = { bold: true, color: { argb: reportColors.white } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: reportColors.navy },
      };
      cell.alignment = { vertical: "middle", wrapText: true };
    }
  }
  for (const [index, bin] of snapshot.bins.entries()) {
    const rowNumber = index + 3;
    sheet.getCell(rowNumber, 15).value = bin.label;
    sheet.getCell(rowNumber, 16).value = bin.count;
    sheet.getCell(rowNumber, 17).value = bin.fraction;
  }
  sheet.getCell("O13").value = "Total";
  sheet.getCell("P13").value = snapshot.uniqueProteinCount;
  sheet.getCell("Q13").value = snapshot.uniqueProteinCount ? 1 : 0;
  sheet.getRow(13).font = { bold: true };
  const widths = [
    14, 20, 18, 18, 18, 38, 28, 36, 28, 34, 60, 22, 26, 3, 20, 22, 26,
  ];
  widths.forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });
  sheet.getColumn(1).numFmt = "#,##0";
  sheet.getColumn(3).numFmt = "0.0%";
  sheet.getColumn(5).numFmt = "0.000E+00";
  sheet.getColumn(12).numFmt = "#,##0";
  sheet.getColumn(13).numFmt = "#,##0";
  sheet.getColumn(16).numFmt = "#,##0";
  sheet.getColumn(17).numFmt = "0.0%";
  sheet.getColumn(11).alignment = { vertical: "top", wrapText: true };
  sheet.autoFilter = {
    from: { row: 7, column: 1 },
    to: { row: 7, column: detailHeaders.length },
  };
  sheet.views = [
    { state: "frozen", xSplit: 2, ySplit: 7, showGridLines: false },
  ];
  sheet.properties.defaultRowHeight = 18;
  sheet.getRow(3).height = 30;
  sheet.getRow(4).height = 30;
}

function addUniqueAbundanceSheets(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  // This calculation is intentionally export-only. It is not referenced by
  // dashboard rendering, inspection, review saves, or reconciliation updates.
  const effective = effectiveDatabases(project);
  addUniqueAbundanceSheet(workbook, project, effective.oldDatabase, "old");
  addUniqueAbundanceSheet(workbook, project, effective.newDatabase, "new");
}

function auditTimeZone() {
  return (
    Intl.DateTimeFormat().resolvedOptions().timeZone || "System local time"
  );
}

function localAuditTimestamp(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function addAuditTrail(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("Audit Trail");
  configureSheet(sheet, [
    { header: "Event type", key: "eventType", width: 28 },
    { header: "Event ID", key: "eventId", width: 42 },
    { header: "Revision", key: "revision", width: 12 },
    { header: "Event status", key: "eventStatus", width: 16 },
    { header: "Local timestamp", key: "localTimestamp", width: 27 },
    { header: "Time zone", key: "timeZone", width: 24 },
    { header: "Timestamp (UTC)", key: "utcTimestamp", width: 27 },
    { header: "Comparison ID", key: "pairId", width: 42 },
    { header: "Old accessions", key: "oldAccessions", width: 32 },
    { header: "New accessions", key: "newAccessions", width: 32 },
    { header: "Previous", key: "previous", width: 38 },
    { header: "Next", key: "next", width: 38 },
    { header: "Origin", key: "origin", width: 18 },
    { header: "Warning code", key: "warningCode", width: 36 },
    { header: "Event note", key: "note", width: 70 },
    { header: "Current review note", key: "currentReviewNote", width: 70 },
  ]);
  const timeZone = auditTimeZone();
  for (const row of project.rows) {
    const history = row.reconciliation?.history ?? [];
    for (const [index, event] of history.entries()) {
      const previousEvent = history[index - 1];
      const noteRevised =
        previousEvent != null &&
        event.previous === event.next &&
        event.note !== previousEvent.note;
      sheet.addRow({
        eventType: noteRevised
          ? "Review note revised"
          : "Reconciliation decision",
        eventId: event.id,
        revision: index + 1,
        eventStatus: index === history.length - 1 ? "Current" : "Superseded",
        localTimestamp: localAuditTimestamp(event.timestamp),
        timeZone,
        utcTimestamp: event.timestamp,
        pairId: row.id,
        oldAccessions: row.oldProtein?.accessions.join("; ") ?? null,
        newAccessions: row.newProtein?.accessions.join("; ") ?? null,
        previous: pairDispositionLabels[event.previous],
        next: pairDispositionLabels[event.next],
        origin: event.origin,
        note: event.note,
        currentReviewNote: row.reviewNote || null,
      });
    }
  }
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  for (const acknowledgement of project.warningAcknowledgements ?? []) {
    const row = rowsById.get(acknowledgement.pairId);
    sheet.addRow({
      eventType: "Warning acknowledgement",
      eventId: acknowledgement.id,
      revision: 1,
      eventStatus: "Current",
      localTimestamp: localAuditTimestamp(acknowledgement.timestamp),
      timeZone,
      utcTimestamp: acknowledgement.timestamp,
      pairId: acknowledgement.pairId,
      oldAccessions: row?.oldProtein?.accessions.join("; ") ?? null,
      newAccessions: row?.newProtein?.accessions.join("; ") ?? null,
      previous: "Active warning",
      next: "Acknowledged",
      origin: "analyst",
      warningCode: acknowledgement.code,
      note: acknowledgement.note,
      currentReviewNote: row?.reviewNote || null,
    });
  }
  for (const pair of Object.values(project.alignmentRescue?.pairs ?? {})) {
    const row = rowsById.get(pair.pairId);
    for (const [index, event] of pair.history.entries()) {
      sheet.addRow({
        eventType:
          event.type === "rescue-run"
            ? "Alignment rescue run"
            : "Preferred alignment changed",
        eventId: event.id,
        revision: index + 1,
        eventStatus: "Recorded",
        localTimestamp: localAuditTimestamp(event.timestamp),
        timeZone,
        utcTimestamp: event.timestamp,
        pairId: pair.pairId,
        oldAccessions: row?.oldProtein?.accessions.join("; ") ?? null,
        newAccessions: row?.newProtein?.accessions.join("; ") ?? null,
        previous: event.previousPreferredId ?? null,
        next: event.nextPreferredId ?? event.resultIds.join("; "),
        origin: "analyst",
        note: event.note,
        currentReviewNote: row?.reviewNote || null,
      });
    }
  }
  sheet.getColumn("revision").numFmt = "#,##0";
}

function addReconciliationWarnings(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Reconciliation Warnings");
  configureSheet(sheet, [
    { header: "Status", key: "status", width: 18 },
    { header: "Warning ID", key: "warningId", width: 55 },
    { header: "Warning code", key: "code", width: 38 },
    { header: "Comparison ID", key: "pairId", width: 42 },
    { header: "Old accessions", key: "oldAccessions", width: 34 },
    { header: "New accessions", key: "newAccessions", width: 34 },
    { header: "Warning message", key: "message", width: 70 },
    { header: "Acknowledged at", key: "timestamp", width: 26 },
    { header: "Acknowledgement note", key: "note", width: 70 },
  ]);
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  for (const warning of project.reconciliation?.warnings ?? []) {
    const row = rowsById.get(warning.pairId);
    sheet.addRow({
      status: "Active",
      warningId: warning.id,
      code: warning.code,
      pairId: warning.pairId,
      oldAccessions: row?.oldProtein?.accessions.join("; ") ?? null,
      newAccessions: row?.newProtein?.accessions.join("; ") ?? null,
      message: warning.message,
      timestamp: null,
      note: null,
    });
  }
  for (const warning of project.reconciliation?.acknowledgedWarnings ?? []) {
    const row = rowsById.get(warning.pairId);
    sheet.addRow({
      status: "Acknowledged",
      warningId: warning.id,
      code: warning.code,
      pairId: warning.pairId,
      oldAccessions: row?.oldProtein?.accessions.join("; ") ?? null,
      newAccessions: row?.newProtein?.accessions.join("; ") ?? null,
      message: warning.message,
      timestamp: warning.acknowledgement.timestamp,
      note: warning.acknowledgement.note,
    });
  }
}

function addEquivalenceComponents(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Equivalence Components");
  configureSheet(sheet, [
    { header: "Component ID", key: "id", width: 48 },
    { header: "Old protein count", key: "oldCount", width: 18 },
    { header: "New protein count", key: "newCount", width: 18 },
    { header: "Accepted mapping count", key: "pairCount", width: 24 },
    { header: "Old protein IDs", key: "old", width: 70 },
    { header: "Old accessions", key: "oldAccessions", width: 70 },
    { header: "New protein IDs", key: "new", width: 70 },
    { header: "New accessions", key: "newAccessions", width: 70 },
    { header: "Accepted pair IDs", key: "pairs", width: 90 },
  ]);
  const proteinsById = new Map(
    [...project.oldDatabase.proteins, ...project.newDatabase.proteins].map(
      (protein) => [`${protein.side}:${protein.id}`, protein],
    ),
  );
  for (const component of project.reconciliation?.components ?? []) {
    sheet.addRow({
      id: component.id,
      oldCount: component.oldProteinIds.length,
      newCount: component.newProteinIds.length,
      pairCount: component.pairIds.length,
      old: component.oldProteinIds.join("; "),
      oldAccessions: component.oldProteinIds
        .flatMap((id) => proteinsById.get(`old:${id}`)?.accessions ?? [])
        .join("; "),
      new: component.newProteinIds.join("; "),
      newAccessions: component.newProteinIds
        .flatMap((id) => proteinsById.get(`new:${id}`)?.accessions ?? [])
        .join("; "),
      pairs: component.pairIds.join("; "),
    });
  }
  for (const key of ["oldCount", "newCount", "pairCount"])
    sheet.getColumn(key).numFmt = "#,##0";
}

function evidenceBySequence(
  protein: ComparisonProject["oldDatabase"]["proteins"][number] | undefined,
) {
  const result = new Map<string, NonNullable<typeof protein>["peptides"]>();
  for (const evidence of protein?.peptides ?? []) {
    const entries = result.get(evidence.sequence);
    if (entries) entries.push(evidence);
    else result.set(evidence.sequence, [evidence]);
  }
  return result;
}

function addPeptideEvidence(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Pair Peptide Evidence");
  const columns: Partial<ExcelJS.Column>[] = [
    { header: "Comparison ID", key: "id", width: 42 },
    { header: "Assessment", key: "assessment", width: 22 },
    { header: "Peptide", key: "peptide", width: 34 },
    { header: "Detected in Old", key: "oldDetected", width: 18 },
    { header: "Old positions", key: "oldPositions", width: 24 },
    { header: "Old modified sequences", key: "oldModified", width: 50 },
    { header: "Old areas", key: "oldAreas", width: 28 },
    { header: "Detected in New", key: "newDetected", width: 18 },
    { header: "New positions", key: "newPositions", width: 24 },
    { header: "New modified sequences", key: "newModified", width: 50 },
    { header: "New areas", key: "newAreas", width: 28 },
  ];
  configureSheet(sheet, columns);
  for (const row of activeComparisonRows(project)) {
    const oldEvidence = evidenceBySequence(row.oldProtein);
    const newEvidence = evidenceBySequence(row.newProtein);
    const sequences = new Set([...oldEvidence.keys(), ...newEvidence.keys()]);
    for (const sequence of [...sequences].sort()) {
      const oldEntries = oldEvidence.get(sequence) ?? [];
      const newEntries = newEvidence.get(sequence) ?? [];
      sheet.addRow({
        id: row.id,
        assessment: row.classification,
        peptide: sequence,
        oldDetected: oldEntries.length > 0,
        oldPositions: joinOrNull(
          oldEntries.map((entry) => `${entry.start}-${entry.end}`),
        ),
        oldModified: joinOrNull(
          oldEntries.map((entry) => entry.modifiedSequence),
        ),
        oldAreas: joinOrNull(oldEntries.map((entry) => entry.totalArea)),
        newDetected: newEntries.length > 0,
        newPositions: joinOrNull(
          newEntries.map((entry) => `${entry.start}-${entry.end}`),
        ),
        newModified: joinOrNull(
          newEntries.map((entry) => entry.modifiedSequence),
        ),
        newAreas: joinOrNull(newEntries.map((entry) => entry.totalArea)),
      });
    }
  }
}

function addBlastHsps(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("BLAST HSPs");
  const columns: Partial<ExcelJS.Column>[] = [
    { header: "Comparison ID", key: "id", width: 42 },
    { header: "HSP ID", key: "hspId", width: 55 },
    { header: "Direction", key: "direction", width: 18 },
    { header: "Selected", key: "selected", width: 12 },
    { header: "Old start", key: "oldStart", width: 12 },
    { header: "Old end", key: "oldEnd", width: 12 },
    { header: "New start", key: "newStart", width: 12 },
    { header: "New end", key: "newEnd", width: 12 },
    { header: "Identity %", key: "identity", width: 14 },
    { header: "Positive %", key: "positive", width: 14 },
    { header: "Aligned length", key: "length", width: 16 },
    { header: "Gaps", key: "gaps", width: 10 },
    { header: "Gap openings", key: "gapOpenings", width: 14 },
    { header: "E-value", key: "eValue", width: 16 },
    { header: "Bit score", key: "bitScore", width: 14 },
    { header: "Old aligned", key: "oldAligned", width: 70 },
    { header: "New aligned", key: "newAligned", width: 70 },
  ];
  configureSheet(sheet, columns);
  for (const row of activeComparisonRows(project)) {
    for (const hsp of row.metrics?.hsps ?? []) {
      sheet.addRow({
        id: row.id,
        hspId: hsp.id,
        direction: hsp.direction,
        selected: hsp.selected,
        oldStart: hsp.oldStart,
        oldEnd: hsp.oldEnd,
        newStart: hsp.newStart,
        newEnd: hsp.newEnd,
        identity: hsp.identity,
        positive: hsp.positiveSimilarity,
        length: hsp.alignedLength,
        gaps: hsp.gaps,
        gapOpenings: hsp.gapOpenings,
        eValue: hsp.eValue,
        bitScore: hsp.bitScore,
        oldAligned: hsp.oldAligned,
        newAligned: hsp.newAligned,
      });
    }
  }
}

function addAlignmentResults(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Alignment Results");
  configureSheet(sheet, [
    { header: "Comparison ID", key: "pairId", width: 42 },
    { header: "Result ID", key: "resultId", width: 62 },
    { header: "Method", key: "method", width: 24 },
    { header: "Generated at", key: "generatedAt", width: 26 },
    { header: "Preferred", key: "preferred", width: 12 },
    { header: "Recommended latest", key: "recommended", width: 20 },
    { header: "Current evidence", key: "current", width: 18 },
    { header: "Identity %", key: "identity", width: 14 },
    { header: "Old coverage %", key: "oldCoverage", width: 16 },
    { header: "New coverage %", key: "newCoverage", width: 16 },
    { header: "Aligned residues", key: "alignedResidues", width: 18 },
    { header: "Exact residues", key: "exactResidues", width: 16 },
    { header: "Gap positions", key: "gaps", width: 14 },
    { header: "Shared peptides aligned", key: "sharedPeptides", width: 24 },
    { header: "Engine version", key: "engineVersion", width: 22 },
    { header: "Parameters", key: "parameters", width: 70 },
    { header: "Warnings", key: "warnings", width: 70 },
    { header: "Old aligned", key: "oldAligned", width: 90 },
    { header: "New aligned", key: "newAligned", width: 90 },
  ]);
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  for (const pair of Object.values(project.alignmentRescue?.pairs ?? {})) {
    const row = rowsById.get(pair.pairId);
    if (!row) continue;
    const standard = buildRefinedAlignment(row);
    const fingerprint = alignmentEvidenceFingerprint(row);
    sheet.addRow({
      pairId: pair.pairId,
      resultId: "standard",
      method: "Standard alignment",
      generatedAt: project.createdAt,
      preferred: pair.preferredResultId === "standard",
      recommended: false,
      current: true,
      parameters: `Project evidence fingerprint ${fingerprint}`,
      warnings: standard.warnings.join(" ") || null,
      oldAligned: standard.oldAligned,
      newAligned: standard.newAligned,
    });
    for (const result of pair.results) {
      sheet.addRow({
        pairId: pair.pairId,
        resultId: result.id,
        method:
          result.method === "sensitive-blast"
            ? "Sensitive BLAST"
            : "Peptide-anchored",
        generatedAt: result.generatedAt,
        preferred: pair.preferredResultId === result.id,
        recommended: pair.recommendedResultId === result.id,
        current: isAlignmentResultCurrent(row, result),
        identity: result.statistics.identity,
        oldCoverage: result.statistics.oldCoverage,
        newCoverage: result.statistics.newCoverage,
        alignedResidues: result.statistics.alignedResidues,
        exactResidues: result.statistics.exactResidues,
        gaps: result.statistics.gaps,
        sharedPeptides: result.statistics.sharedPeptidesAligned,
        engineVersion: result.engineVersion ?? null,
        parameters: Object.entries(result.parameters)
          .map(([key, value]) => `${key}=${value}`)
          .join("; "),
        warnings: result.warnings.join(" ") || null,
        oldAligned: result.oldAligned,
        newAligned: result.newAligned,
      });
    }
  }
  for (const key of ["identity", "oldCoverage", "newCoverage"])
    sheet.getColumn(key).numFmt = "0.0";
  for (const key of [
    "alignedResidues",
    "exactResidues",
    "gaps",
    "sharedPeptides",
  ])
    sheet.getColumn(key).numFmt = "#,##0";
}

function addSettings(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("Settings and Provenance");
  sheet.addRows([
    ["Setting", "Value"],
    ["Project schema", project.version],
    ["Algorithm version", project.provenance.algorithmVersion],
    ["App version", project.provenance.appVersion ?? null],
    ["Input format", project.normalization?.format ?? "skyline"],
    ...(project.normalization
      ? [
          ["Normalization completed", project.normalization.completedAt],
          ...(project.normalization.format === "proteinpilot"
            ? [
                [
                  "Minimum confidence (%)",
                  project.normalization.settings.confidenceThreshold,
                ],
              ]
            : [
                ["Primary peptide acceptance", "Identified = True"],
                [
                  "Library Probability Score filter",
                  project.normalization.settings
                    .skylineLibraryProbabilityEnabled
                    ? `${project.normalization.settings.skylineLibraryProbabilityOperator === "greater-than-or-equal" ? "≥" : "≤"} ${project.normalization.settings.skylineLibraryProbabilityThreshold}`
                    : "Disabled",
                ],
                [
                  "Library Score1 filter",
                  project.normalization.settings.skylineLibraryScore1Enabled
                    ? `${project.normalization.settings.skylineLibraryScore1Operator === "less-than-or-equal" ? "≤" : "≥"} ${project.normalization.settings.skylineLibraryScore1Threshold}`
                    : "Disabled",
                ],
              ]),
          [
            "Minimum peptide length (aa)",
            project.normalization.settings.minimumPeptideLength,
          ],
          [
            "Intensity aggregation",
            project.normalization.format === "skyline-csv"
              ? "maximum precursor Total Area"
              : project.normalization.settings.intensityAggregation,
          ],
          [
            "Upstream filtering declared",
            project.normalization.settings.upstreamFiltered ? "Yes" : "No",
          ],
          [
            "Upstream filtering note",
            project.normalization.settings.upstreamFilteringNote || null,
          ],
          ["Old FASTA", project.normalization.old.fastaFileName],
          ["Old FASTA SHA-256", project.normalization.oldFastaSha256],
          ["New FASTA", project.normalization.new.fastaFileName],
          ["New FASTA SHA-256", project.normalization.newFastaSha256],
        ]
      : []),
    ...Object.entries(project.settings),
    ...Object.entries(project.engine.parameters).map(([key, value]) => [
      `BLAST ${key}`,
      value,
    ]),
    ["Old file", project.oldDatabase.summary.fileName],
    ["Old sheet", project.oldDatabase.summary.sheetName],
    ["Old SHA-256", project.provenance.oldInputSha256 ?? null],
    ["New file", project.newDatabase.summary.fileName],
    ["New sheet", project.newDatabase.summary.sheetName],
    ["New SHA-256", project.provenance.newInputSha256 ?? null],
    ["BLAST version", project.engine.version ?? null],
    ["Engine message", project.engine.message],
  ]);
  sheet.columns = [{ width: 40 }, { width: 110 }];
  sheet.views = [{ state: "frozen", ySplit: 1, showGridLines: false }];
  styleHeader(sheet.getRow(1));
}

function finishReportWorkbook(workbook: ExcelJS.Workbook) {
  for (const sheet of workbook.worksheets) {
    if (
      sheet.name !== "Report Guide" &&
      sheet.name !== "Settings and Provenance" &&
      !sheet.name.endsWith("Unique Abundance")
    ) {
      styleDataSheet(sheet);
    }
    sheet.pageSetup = {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: {
        left: 0.25,
        right: 0.25,
        top: 0.5,
        bottom: 0.5,
        header: 0.2,
        footer: 0.2,
      },
    };
    sheet.headerFooter.oddFooter = "HCP Crosswalk · &D · Page &P of &N";
  }
}

async function writeLegacyWorkbook(
  project: LegacyComparisonProject,
  destination: string,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HCP Crosswalk";
  const summary = workbook.addWorksheet("Summary");
  summary.addRows([
    ["HCP Crosswalk version-1 comparison", "Value"],
    ["Created", project.createdAt],
    ["Engine", project.engine.name],
    ["Exact sequence groups", project.counts.both],
    ["Old only", project.counts.oldOnly],
    ["New only", project.counts.newOnly],
    ["Likely equivalent", project.counts.likelyEquivalent],
    ["Related", project.counts.related],
    ["Unique", project.counts.unique],
  ]);
  summary.getRow(1).font = { bold: true };
  summary.columns = [{ width: 32 }, { width: 80 }];
  const rows = workbook.addWorksheet("Protein comparisons");
  rows.addRow([
    "Classification",
    "Source database",
    "Source accession",
    "Best match accession",
    "Identity %",
    "Query coverage %",
    "Target coverage %",
    "Mappable peptides",
    "Mappable peptides %",
    "Review status",
    "Review note",
  ]);
  for (const row of project.rows) {
    rows.addRow([
      row.classification,
      row.sourceSide,
      row.source.accessions.join("; "),
      row.target?.accessions.join("; ") ?? "",
      row.metrics?.identity ?? "",
      row.metrics?.queryCoverage ?? "",
      row.metrics?.targetCoverage ?? "",
      row.mappablePeptideCount,
      row.mappablePeptidePercent,
      reviewStatusLabels[normalizeReviewStatus(row.reviewStatus)],
      row.reviewNote,
    ]);
  }
  rows.getRow(1).font = { bold: true };
  rows.views = [{ state: "frozen", ySplit: 1 }];
  await workbook.xlsx.writeFile(destination);
}

function addExclusionSheets(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const records = project.exclusions?.records ?? [];
  const effective = effectiveDatabases(project);
  const summary = workbook.addWorksheet("Exclusion Summary");
  configureSheet(summary, [
    { header: "Metric", key: "metric", width: 40 },
    { header: "Old search", key: "old", width: 18 },
    { header: "New search", key: "new", width: 18 },
    { header: "Definition", key: "definition", width: 90 },
  ]);
  const active = records.filter((record) => record.active);
  const sideCount = (
    side: "old" | "new",
    targetType: "protein-group" | "peptide-evidence",
  ) =>
    active.filter(
      (record) => record.side === side && record.targetType === targetType,
    ).length;
  summary.addRows([
    {
      metric: "Originally imported protein groups",
      old: project.oldDatabase.proteins.length,
      new: project.newDatabase.proteins.length,
      definition:
        "Protein sequence groups retained at initial import before analyst exclusions.",
    },
    {
      metric: "Currently included protein groups",
      old: effective.oldDatabase.proteins.length,
      new: effective.newDatabase.proteins.length,
      definition:
        "Protein groups contributing to current analysis and reconciliation after exclusions and the minimum-peptide rule.",
    },
    {
      metric: "Originally imported distinct peptides",
      old: distinctPeptideCount(project.oldDatabase),
      new: distinctPeptideCount(project.newDatabase),
      definition:
        "Distinct unmodified detected peptide sequences in the retained imported data.",
    },
    {
      metric: "Currently included distinct peptides",
      old: distinctPeptideCount(effective.oldDatabase),
      new: distinctPeptideCount(effective.newDatabase),
      definition:
        "Distinct peptide sequences contributing to the effective analysis.",
    },
    {
      metric: "Active protein-group exclusions",
      old: sideCount("old", "protein-group"),
      new: sideCount("new", "protein-group"),
      definition:
        "Direct analyst exclusions of complete protein sequence groups.",
    },
    {
      metric: "Active peptide-evidence exclusions",
      old: sideCount("old", "peptide-evidence"),
      new: sideCount("new", "peptide-evidence"),
      definition:
        "Individual search-side peptide evidence records currently excluded.",
    },
  ]);

  const proteins = workbook.addWorksheet("Excluded Proteins");
  configureSheet(proteins, [
    { header: "Exclusion ID", key: "id", width: 40 },
    { header: "Status", key: "status", width: 12 },
    { header: "Search", key: "side", width: 10 },
    { header: "Protein group ID", key: "proteinId", width: 38 },
    { header: "Accessions", key: "accessions", width: 42 },
    { header: "Reason", key: "reason", width: 30 },
    { header: "Excluded at", key: "createdAt", width: 24 },
    { header: "Audit note", key: "note", width: 70 },
    { header: "Restored at", key: "restoredAt", width: 24 },
    { header: "Restoration note", key: "restorationNote", width: 70 },
    { header: "Affected pair IDs", key: "pairs", width: 70 },
  ]);
  for (const record of records.filter(
    (entry) => entry.targetType === "protein-group",
  )) {
    proteins.addRow({
      id: record.id,
      status: record.active ? "Excluded" : "Restored",
      side: record.side === "old" ? "Old" : "New",
      proteinId: record.proteinId,
      accessions: joinOrNull(record.proteinAccessions),
      reason: exclusionReasonLabels[record.reason],
      createdAt: record.createdAt,
      note: record.note,
      restoredAt: record.restoredAt ?? null,
      restorationNote: record.restorationNote ?? null,
      pairs: joinOrNull(record.affectedPairIds),
    });
  }

  const peptides = workbook.addWorksheet("Excluded Peptides");
  configureSheet(peptides, [
    { header: "Exclusion ID", key: "id", width: 40 },
    { header: "Status", key: "status", width: 12 },
    { header: "Search", key: "side", width: 10 },
    { header: "Protein group ID", key: "proteinId", width: 38 },
    { header: "Accessions", key: "accessions", width: 42 },
    { header: "Peptide", key: "peptide", width: 30 },
    { header: "Modified peptide", key: "modifiedPeptide", width: 42 },
    { header: "Peptide evidence key", key: "peptideKey", width: 38 },
    { header: "Start", key: "start", width: 12 },
    { header: "End", key: "end", width: 12 },
    { header: "Total Area", key: "area", width: 18 },
    { header: "Reason", key: "reason", width: 30 },
    { header: "Resulting peptide count", key: "count", width: 24 },
    { header: "Protein removed", key: "removed", width: 18 },
    { header: "Excluded at", key: "createdAt", width: 24 },
    { header: "Audit note", key: "note", width: 70 },
    { header: "Restored at", key: "restoredAt", width: 24 },
    { header: "Restoration note", key: "restorationNote", width: 70 },
    { header: "Affected pair IDs", key: "pairs", width: 70 },
  ]);
  for (const record of records.filter(
    (entry) => entry.targetType === "peptide-evidence",
  )) {
    peptides.addRow({
      id: record.id,
      status: record.active ? "Excluded" : "Restored",
      side: record.side === "old" ? "Old" : "New",
      proteinId: record.proteinId,
      accessions: joinOrNull(record.proteinAccessions),
      peptide: record.peptideSequence,
      modifiedPeptide: record.peptideModifiedSequence,
      peptideKey: record.peptideKey,
      start: record.peptideStart,
      end: record.peptideEnd,
      area: record.peptideTotalArea,
      reason: exclusionReasonLabels[record.reason],
      count: record.resultingPeptideCount,
      removed: record.proteinRemoved ? "Yes" : "No",
      createdAt: record.createdAt,
      note: record.note,
      restoredAt: record.restoredAt ?? null,
      restorationNote: record.restorationNote ?? null,
      pairs: joinOrNull(record.affectedPairIds),
    });
  }

  const audit = workbook.addWorksheet("Exclusion Audit Log");
  configureSheet(audit, [
    { header: "Timestamp", key: "timestamp", width: 24 },
    { header: "Event", key: "event", width: 14 },
    { header: "Exclusion ID", key: "id", width: 40 },
    { header: "Target", key: "target", width: 20 },
    { header: "Search", key: "side", width: 10 },
    { header: "Accessions", key: "accessions", width: 42 },
    { header: "Peptide", key: "peptide", width: 30 },
    { header: "Reason", key: "reason", width: 30 },
    { header: "Audit note", key: "note", width: 80 },
    { header: "Affected pair IDs", key: "pairs", width: 70 },
  ]);
  for (const record of records) {
    audit.addRow({
      timestamp: record.createdAt,
      event: "Excluded",
      id: record.id,
      target:
        record.targetType === "protein-group"
          ? "Protein group"
          : "Peptide evidence",
      side: record.side === "old" ? "Old" : "New",
      accessions: joinOrNull(record.proteinAccessions),
      peptide: record.peptideSequence ?? null,
      reason: exclusionReasonLabels[record.reason],
      note: record.note,
      pairs: joinOrNull(record.affectedPairIds),
    });
    if (record.restoredAt) {
      audit.addRow({
        timestamp: record.restoredAt,
        event: "Restored",
        id: record.id,
        target:
          record.targetType === "protein-group"
            ? "Protein group"
            : "Peptide evidence",
        side: record.side === "old" ? "Old" : "New",
        accessions: joinOrNull(record.proteinAccessions),
        peptide: record.peptideSequence ?? null,
        reason: exclusionReasonLabels[record.reason],
        note: record.restorationNote,
        pairs: joinOrNull(record.affectedPairIds),
      });
    }
  }
}

export async function writeComparisonWorkbook(
  project: AnyComparisonProject,
  destination: string,
) {
  if (project.version === 1) {
    await writeLegacyWorkbook(project, destination);
    return;
  }
  project = projectWithEffectiveExclusions(
    initializeProjectReconciliation(project),
  );
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HCP Crosswalk";
  workbook.created = new Date(project.createdAt);
  workbook.calcProperties.fullCalcOnLoad = true;
  addSummary(workbook, project);
  addOriginalSearchSummary(workbook, project);
  addNormalizationSheets(workbook, project);
  addSearchProteinSheet(workbook, project, "old");
  addSearchProteinSheet(workbook, project, "new");
  addSearchPeptideSheet(workbook, project, "old");
  addSearchPeptideSheet(workbook, project, "new");
  addExclusionSheets(workbook, project);
  addReconciledSummary(workbook, project);
  addFinalProteinOutcomes(workbook, project);
  addUniqueAbundanceSheets(workbook, project);
  addEquivalenceMappings(workbook, project);
  addProteinCrosswalk(workbook, project);
  addEquivalenceComponents(workbook, project);
  addReconciliationWarnings(workbook, project);
  addAuditTrail(workbook, project);
  addPeptideEvidence(workbook, project);
  addBlastHsps(workbook, project);
  addAlignmentResults(workbook, project);
  addSettings(workbook, project);
  finishReportWorkbook(workbook);
  await workbook.xlsx.writeFile(destination);
}

export async function writeComparisonTableWorkbook(
  project: ComparisonProject,
  destination: string,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HCP Crosswalk";
  workbook.created = new Date(project.createdAt);
  addProteinCrosswalk(workbook, project, "Protein Crosswalk");
  await workbook.xlsx.writeFile(destination);
}

export async function writeComparisonCsv(
  project: ComparisonProject,
  destination: string,
) {
  const workbook = new ExcelJS.Workbook();
  addProteinCrosswalk(workbook, project, "Protein Crosswalk");
  await workbook.csv.writeFile(destination, {
    sheetName: "Protein Crosswalk",
  });
}
