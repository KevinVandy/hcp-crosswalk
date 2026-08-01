import type { LegacyComparisonProject } from "@shared/domain-v1";
import type {
  AnalysisSettings,
  BlastHsp,
  ComparisonProject,
  ComparisonRow,
  PairMetrics,
} from "./domain";
import {
  balancedSettings,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
  normalizeReviewStatus,
} from "./domain";

export function legacySettingsToV2(
  project: LegacyComparisonProject,
): AnalysisSettings {
  return {
    ...balancedSettings,
    minimumPeptides: project.settings.minimumPeptides,
    identityThreshold: project.settings.identityThreshold,
    oldCoverageThreshold: project.settings.queryCoverageThreshold,
    newCoverageThreshold: project.settings.targetCoverageThreshold,
    minimumMappablePeptides: project.settings.minimumMappablePeptides,
    minimumMappablePercent: project.settings.minimumMappablePercent,
    requireAllSequenceGates: project.settings.requireAllSequenceGates,
    requireAllMappableGates: project.settings.requireAllPeptideGates,
    proteotypicOnly: project.settings.proteotypicOnly,
  };
}

function legacyMetrics(
  row: LegacyComparisonProject["rows"][number],
): PairMetrics | undefined {
  if (!row.metrics || !row.target) return undefined;
  const oldIsQuery = row.sourceSide === "old";
  const hsp: BlastHsp = {
    id: `legacy:${row.id}`,
    direction: oldIsQuery ? "old-to-new" : "new-to-old",
    oldStart: oldIsQuery
      ? (row.metrics.queryStart ?? 1)
      : (row.metrics.targetStart ?? 1),
    oldEnd: oldIsQuery
      ? (row.metrics.queryEnd ?? row.source.length)
      : (row.metrics.targetEnd ?? row.target.length),
    newStart: oldIsQuery
      ? (row.metrics.targetStart ?? 1)
      : (row.metrics.queryStart ?? 1),
    newEnd: oldIsQuery
      ? (row.metrics.targetEnd ?? row.target.length)
      : (row.metrics.queryEnd ?? row.source.length),
    oldAligned: oldIsQuery
      ? (row.metrics.queryAligned ?? row.source.sequence)
      : (row.metrics.targetAligned ?? row.target.sequence),
    newAligned: oldIsQuery
      ? (row.metrics.targetAligned ?? row.target.sequence)
      : (row.metrics.queryAligned ?? row.source.sequence),
    identity: row.metrics.identity,
    positiveSimilarity: row.metrics.positiveSimilarity,
    alignedLength: row.metrics.alignedLength,
    identicalResidues: (row.metrics.identity / 100) * row.metrics.alignedLength,
    positiveResidues:
      (row.metrics.positiveSimilarity / 100) * row.metrics.alignedLength,
    gaps: 0,
    gapOpenings: 0,
    eValue: row.metrics.eValue ?? 0,
    bitScore: row.metrics.bitScore ?? 0,
    selected: true,
  };
  return {
    identity: row.metrics.identity,
    positiveSimilarity: row.metrics.positiveSimilarity,
    oldCoverage: oldIsQuery
      ? row.metrics.queryCoverage
      : row.metrics.targetCoverage,
    newCoverage: oldIsQuery
      ? row.metrics.targetCoverage
      : row.metrics.queryCoverage,
    alignedLength: row.metrics.alignedLength,
    bitScore: row.metrics.bitScore ?? 0,
    eValue: row.metrics.eValue ?? 0,
    primaryHspId: hsp.id,
    selectedHspIds: [hsp.id],
    hsps: [hsp],
    metricDirection: hsp.direction,
  };
}

export function adaptLegacyProject(
  legacy: LegacyComparisonProject,
): ComparisonProject {
  const settings = legacySettingsToV2(legacy);
  const rows: ComparisonRow[] = legacy.rows.map((row) => {
    const oldProtein = row.sourceSide === "old" ? row.source : row.target;
    const newProtein = row.sourceSide === "new" ? row.source : row.target;
    return {
      id: `legacy:${row.id}`,
      oldProtein,
      newProtein,
      candidateBasis: row.target
        ? [row.sourceSide === "old" ? "blast-old-to-new" : "blast-new-to-old"]
        : [],
      metrics: legacyMetrics(row),
      peptideMetrics: buildPeptidePairMetrics(
        oldProtein,
        newProtein,
        settings.proteotypicOnly,
      ),
      exact: row.exact,
      sequencePass: row.sequencePass,
      sharedPeptidePass: row.peptidePass,
      mappablePass: row.peptidePass,
      classification: row.classification,
      reviewStatus: normalizeReviewStatus(row.reviewStatus),
      reviewNote: row.reviewNote,
    };
  });
  return {
    version: 2,
    createdAt: legacy.createdAt,
    engine: {
      name: "NCBI BLAST+",
      version: legacy.engine.version,
      message: `Read-only version-1 display adapter. ${legacy.engine.message}`,
      parameters: blastParameters,
    },
    provenance: { algorithmVersion: "2.0" },
    settings,
    oldDatabase: legacy.oldDatabase,
    newDatabase: legacy.newDatabase,
    counts: deriveCounts(rows, legacy.oldDatabase, legacy.newDatabase),
    rows,
  };
}
