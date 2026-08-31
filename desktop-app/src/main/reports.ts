import ExcelJS from "exceljs";

import { normalizeReviewStatus, reviewStatusLabels } from "../shared/domain";
import type { AnyComparisonProject, ComparisonProject } from "../shared/domain";
import type { LegacyComparisonProject } from "../shared/domain-v1";
import {
  initializeProjectReconciliation,
  pairDispositionLabels,
} from "../shared/reconciliation";

function configureSheet(
  sheet: ExcelJS.Worksheet,
  columns: Partial<ExcelJS.Column>[],
) {
  sheet.columns = columns;
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  if (columns.length) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }
}

function addSummary(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("Summary");
  sheet.addRows([
    ["HCP Crosswalk comparison", "Value"],
    ["Project schema", project.version],
    ["Algorithm version", project.provenance.algorithmVersion],
    ["Created", project.createdAt],
    [
      "Engine",
      `${project.engine.name}${project.engine.version ? ` ${project.engine.version}` : ""}`,
    ],
    ["Exact full-sequence groups", project.counts.databasePartition.both],
    ["Old non-exact groups", project.counts.databasePartition.oldOnly],
    ["New non-exact groups", project.counts.databasePartition.newOnly],
    ["Canonical candidate pairs", project.rows.length],
    ["Best Old: exact", project.counts.bestOld.exact],
    ["Best Old: likely equivalent", project.counts.bestOld.likelyEquivalent],
    ["Best Old: related", project.counts.bestOld.related],
    ["Best Old: sequence-related only", project.counts.bestOld.sequenceRelated],
    ["Best Old: potentially unique", project.counts.bestOld.unique],
    ["All pairs: exact", project.counts.pairs.exact],
    ["All pairs: likely equivalent", project.counts.pairs.likelyEquivalent],
    ["All pairs: related", project.counts.pairs.related],
    ["All pairs: sequence-related only", project.counts.pairs.sequenceRelated],
    ["All pairs: potentially unique", project.counts.pairs.unique],
    [
      "Reconciled Old: equivalent",
      project.reconciliation?.counts.old.equivalent ?? 0,
    ],
    ["Reconciled Old: unique", project.reconciliation?.counts.old.unique ?? 0],
    [
      "Old: needs reconciliation",
      project.reconciliation?.counts.old["needs-reconciliation"] ?? 0,
    ],
    [
      "Reconciled New: equivalent",
      project.reconciliation?.counts.new.equivalent ?? 0,
    ],
    ["Reconciled New: unique", project.reconciliation?.counts.new.unique ?? 0],
    [
      "New: needs reconciliation",
      project.reconciliation?.counts.new["needs-reconciliation"] ?? 0,
    ],
    [
      "Accepted equivalence pairs",
      project.reconciliation?.counts.acceptedPairs ?? 0,
    ],
    [
      "Equivalence components",
      project.reconciliation?.counts.equivalenceComponents ?? 0,
    ],
    [
      "Provisional accepted pairs",
      project.reconciliation?.counts.provisionalAcceptedPairs ?? 0,
    ],
    [
      "Active reconciliation warnings",
      project.reconciliation?.warnings.length ?? 0,
    ],
    [
      "Acknowledged reconciliation warnings",
      project.reconciliation?.acknowledgedWarnings.length ?? 0,
    ],
  ]);
  sheet.getRow(1).font = { bold: true };
  sheet.columns = [{ width: 36 }, { width: 80 }];
}

function addProteinCrosswalk(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Protein Crosswalk");
  const columns: Partial<ExcelJS.Column>[] = [
    { header: "Comparison ID", key: "id", width: 42 },
    { header: "Assessment", key: "assessment", width: 22 },
    { header: "Candidate basis", key: "basis", width: 42 },
    { header: "Old accessions", key: "oldAccessions", width: 28 },
    { header: "New accessions", key: "newAccessions", width: 28 },
    { header: "Old description", key: "oldDescription", width: 55 },
    { header: "New description", key: "newDescription", width: 55 },
    { header: "Old length", key: "oldLength", width: 14 },
    { header: "New length", key: "newLength", width: 14 },
    { header: "Identity %", key: "identity", width: 14 },
    { header: "Positive similarity %", key: "positive", width: 20 },
    { header: "Old coverage %", key: "oldCoverage", width: 18 },
    { header: "New coverage %", key: "newCoverage", width: 18 },
    { header: "Selected HSPs", key: "selectedHsps", width: 16 },
    { header: "All HSPs", key: "allHsps", width: 12 },
    { header: "Bit score sum", key: "bitScore", width: 16 },
    { header: "E-value", key: "eValue", width: 16 },
    { header: "Old detected peptides", key: "oldDetected", width: 22 },
    { header: "New detected peptides", key: "newDetected", width: 22 },
    { header: "Shared detected peptides", key: "shared", width: 24 },
    { header: "Shared containment %", key: "containment", width: 22 },
    { header: "Shared sequences", key: "sharedSequences", width: 65 },
    { header: "Old mappable", key: "oldMappable", width: 16 },
    { header: "Old mappable %", key: "oldMappablePercent", width: 18 },
    { header: "New mappable", key: "newMappable", width: 16 },
    { header: "New mappable %", key: "newMappablePercent", width: 18 },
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
    { header: "Old sequence", key: "oldSequence", width: 70 },
    { header: "New sequence", key: "newSequence", width: 70 },
  ];
  configureSheet(sheet, columns);
  for (const row of project.rows) {
    sheet.addRow({
      id: row.id,
      assessment: row.classification,
      basis: row.candidateBasis.join("; "),
      oldAccessions: row.oldProtein?.accessions.join("; ") ?? "",
      newAccessions: row.newProtein?.accessions.join("; ") ?? "",
      oldDescription: row.oldProtein?.descriptions.join("; ") ?? "",
      newDescription: row.newProtein?.descriptions.join("; ") ?? "",
      oldLength: row.oldProtein?.length ?? "",
      newLength: row.newProtein?.length ?? "",
      identity: row.metrics?.identity ?? "",
      positive: row.metrics?.positiveSimilarity ?? "",
      oldCoverage: row.metrics?.oldCoverage ?? "",
      newCoverage: row.metrics?.newCoverage ?? "",
      selectedHsps: row.metrics?.selectedHspIds.length ?? 0,
      allHsps: row.metrics?.hsps.length ?? 0,
      bitScore: row.metrics?.bitScore ?? "",
      eValue: row.metrics?.eValue ?? "",
      oldDetected: row.peptideMetrics.oldDetectedCount,
      newDetected: row.peptideMetrics.newDetectedCount,
      shared: row.peptideMetrics.sharedDetectedCount,
      containment: row.peptideMetrics.sharedContainmentPercent,
      sharedSequences: row.peptideMetrics.sharedSequences.join("; "),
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
      decisionOrigin: row.reconciliation?.origin ?? "",
      oldSequence: row.oldProtein?.sequence ?? "",
      newSequence: row.newProtein?.sequence ?? "",
    });
  }
}

function addFinalProteinOutcomes(
  workbook: ExcelJS.Workbook,
  project: ComparisonProject,
) {
  const sheet = workbook.addWorksheet("Final Protein Outcomes");
  configureSheet(sheet, [
    { header: "Database", key: "side", width: 12 },
    { header: "Protein ID", key: "proteinId", width: 38 },
    { header: "Accessions", key: "accessions", width: 32 },
    { header: "Description", key: "description", width: 60 },
    { header: "Reconciliation outcome", key: "outcome", width: 26 },
    { header: "Accepted pair IDs", key: "accepted", width: 60 },
    { header: "Pending pair IDs", key: "pending", width: 60 },
    { header: "Equivalent accessions", key: "counterparts", width: 45 },
    { header: "Unique peptide count", key: "uniquePeptides", width: 22 },
    { header: "Top3 Sum", key: "top3", width: 18 },
  ]);
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  const proteins = new Map(
    [...project.oldDatabase.proteins, ...project.newDatabase.proteins].map(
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
      description: protein.descriptions.join("; "),
      outcome: outcome.outcome,
      accepted: outcome.acceptedPairIds.join("; "),
      pending: outcome.pendingPairIds.join("; "),
      counterparts: [...new Set(counterparts)].join("; "),
      uniquePeptides: protein.uniquePeptideCount ?? protein.peptideCount,
      top3:
        protein.top3Sum ??
        [...protein.peptides]
          .sort((left, right) => right.totalArea - left.totalArea)
          .slice(0, 3)
          .reduce((sum, peptide) => sum + peptide.totalArea, 0),
    });
  }
}

function addAuditTrail(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("Audit Trail");
  configureSheet(sheet, [
    { header: "Event type", key: "eventType", width: 28 },
    { header: "Event ID", key: "eventId", width: 42 },
    { header: "Timestamp", key: "timestamp", width: 26 },
    { header: "Comparison ID", key: "pairId", width: 42 },
    { header: "Old accessions", key: "oldAccessions", width: 32 },
    { header: "New accessions", key: "newAccessions", width: 32 },
    { header: "Previous", key: "previous", width: 38 },
    { header: "Next", key: "next", width: 38 },
    { header: "Origin", key: "origin", width: 18 },
    { header: "Warning code", key: "warningCode", width: 36 },
    { header: "Audit note", key: "note", width: 70 },
  ]);
  for (const row of project.rows) {
    for (const event of row.reconciliation?.history ?? []) {
      sheet.addRow({
        eventType: "Reconciliation decision",
        eventId: event.id,
        timestamp: event.timestamp,
        pairId: row.id,
        oldAccessions: row.oldProtein?.accessions.join("; ") ?? "",
        newAccessions: row.newProtein?.accessions.join("; ") ?? "",
        previous: pairDispositionLabels[event.previous],
        next: pairDispositionLabels[event.next],
        origin: event.origin,
        note: event.note,
      });
    }
  }
  const rowsById = new Map(project.rows.map((row) => [row.id, row]));
  for (const acknowledgement of project.warningAcknowledgements ?? []) {
    const row = rowsById.get(acknowledgement.pairId);
    sheet.addRow({
      eventType: "Warning acknowledgement",
      eventId: acknowledgement.id,
      timestamp: acknowledgement.timestamp,
      pairId: acknowledgement.pairId,
      oldAccessions: row?.oldProtein?.accessions.join("; ") ?? "",
      newAccessions: row?.newProtein?.accessions.join("; ") ?? "",
      previous: "Active warning",
      next: "Acknowledged",
      origin: "analyst",
      warningCode: acknowledgement.code,
      note: acknowledgement.note,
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
    { header: "Old protein IDs", key: "old", width: 70 },
    { header: "New protein IDs", key: "new", width: 70 },
    { header: "Accepted pair IDs", key: "pairs", width: 90 },
  ]);
  for (const component of project.reconciliation?.components ?? []) {
    sheet.addRow({
      id: component.id,
      old: component.oldProteinIds.join("; "),
      new: component.newProteinIds.join("; "),
      pairs: component.pairIds.join("; "),
    });
  }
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
  const sheet = workbook.addWorksheet("Peptide Evidence");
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
  for (const row of project.rows) {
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
        oldPositions: oldEntries
          .map((entry) => `${entry.start}-${entry.end}`)
          .join("; "),
        oldModified: oldEntries
          .map((entry) => entry.modifiedSequence)
          .join("; "),
        oldAreas: oldEntries.map((entry) => entry.totalArea).join("; "),
        newDetected: newEntries.length > 0,
        newPositions: newEntries
          .map((entry) => `${entry.start}-${entry.end}`)
          .join("; "),
        newModified: newEntries
          .map((entry) => entry.modifiedSequence)
          .join("; "),
        newAreas: newEntries.map((entry) => entry.totalArea).join("; "),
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
  for (const row of project.rows) {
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

function addSettings(workbook: ExcelJS.Workbook, project: ComparisonProject) {
  const sheet = workbook.addWorksheet("Settings and Provenance");
  sheet.addRows([
    ["Setting", "Value"],
    ["Project schema", project.version],
    ["Algorithm version", project.provenance.algorithmVersion],
    ["App version", project.provenance.appVersion ?? ""],
    ...Object.entries(project.settings),
    ...Object.entries(project.engine.parameters).map(([key, value]) => [
      `BLAST ${key}`,
      value,
    ]),
    ["Old file", project.oldDatabase.summary.fileName],
    ["Old sheet", project.oldDatabase.summary.sheetName],
    ["Old SHA-256", project.provenance.oldInputSha256 ?? ""],
    ["New file", project.newDatabase.summary.fileName],
    ["New sheet", project.newDatabase.summary.sheetName],
    ["New SHA-256", project.provenance.newInputSha256 ?? ""],
    ["BLAST version", project.engine.version ?? ""],
    ["Engine message", project.engine.message],
  ]);
  sheet.getRow(1).font = { bold: true };
  sheet.columns = [{ width: 40 }, { width: 110 }];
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

export async function writeComparisonWorkbook(
  project: AnyComparisonProject,
  destination: string,
) {
  if (project.version === 1) {
    await writeLegacyWorkbook(project, destination);
    return;
  }
  project = initializeProjectReconciliation(project);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HCP Crosswalk";
  workbook.created = new Date(project.createdAt);
  addSummary(workbook, project);
  addProteinCrosswalk(workbook, project);
  addFinalProteinOutcomes(workbook, project);
  addEquivalenceComponents(workbook, project);
  addAuditTrail(workbook, project);
  addPeptideEvidence(workbook, project);
  addBlastHsps(workbook, project);
  addSettings(workbook, project);
  await workbook.xlsx.writeFile(destination);
}

export async function writeComparisonTableWorkbook(
  project: ComparisonProject,
  destination: string,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "HCP Crosswalk";
  workbook.created = new Date(project.createdAt);
  addProteinCrosswalk(workbook, project);
  await workbook.xlsx.writeFile(destination);
}

export async function writeComparisonCsv(
  project: ComparisonProject,
  destination: string,
) {
  const workbook = new ExcelJS.Workbook();
  addProteinCrosswalk(workbook, project);
  await workbook.csv.writeFile(destination, {
    sheetName: "Protein Crosswalk",
  });
}
