import type {
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  ExclusionReason,
  ExclusionRecord,
  ExclusionRequest,
  ParsedDatabase,
  ProteinGroup,
} from "./domain";
import {
  applyThresholds,
  buildPeptidePairMetrics,
  deriveCounts,
} from "./domain";
import { initializeProjectReconciliation } from "./reconciliation";

export const exclusionReasonLabels: Record<ExclusionReason, string> = {
  "incorrect-identification": "Incorrect identification",
  "below-confidence-threshold": "Below confidence threshold",
  "incorrect-protein-assignment": "Incorrect protein assignment",
  "reverse-decoy": "Reverse decoy",
  "common-contaminant": "Common contaminant",
  "product-related-protein": "Product-related protein",
  "digestion-enzyme": "Digestion enzyme",
  "out-of-analysis-scope": "Out of analysis scope",
  other: "Other",
};

export const peptideExclusionReasons: ExclusionReason[] = [
  "incorrect-identification",
  "below-confidence-threshold",
  "incorrect-protein-assignment",
  "common-contaminant",
  "other",
];

export const proteinExclusionReasons: ExclusionReason[] = [
  "reverse-decoy",
  "common-contaminant",
  "product-related-protein",
  "digestion-enzyme",
  "incorrect-identification",
  "out-of-analysis-scope",
  "other",
];

function auditId(prefix: string) {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

function proteinKey(side: DatabaseSide, proteinId: string) {
  return `${side}:${proteinId}`;
}

function peptideKey(side: DatabaseSide, proteinId: string, key: string) {
  return `${side}:${proteinId}:${key}`;
}

function recalculateProtein(
  protein: ProteinGroup,
  excludedPeptideKeys: Set<string>,
): ProteinGroup {
  const peptides = protein.peptides.filter(
    (peptide) =>
      !excludedPeptideKeys.has(
        peptideKey(protein.side, protein.id, peptide.key),
      ),
  );
  return {
    ...protein,
    peptides,
    peptideCount: peptides.length,
    uniquePeptideCount: peptides.length,
    totalArea: peptides.reduce((sum, peptide) => sum + peptide.totalArea, 0),
    top3Sum: [...peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0),
  };
}

type EffectiveDatabases = {
  oldDatabase: ParsedDatabase;
  newDatabase: ParsedDatabase;
};

const effectiveDatabaseCache = new WeakMap<
  ComparisonProject,
  EffectiveDatabases
>();

function peptideOwnershipCounts(proteins: ProteinGroup[]) {
  const peptideSequences = new Set(
    proteins.flatMap((protein) =>
      protein.peptides.map((peptide) => peptide.sequence),
    ),
  );
  const prefixLengths = new Set(
    [...peptideSequences].map((sequence) => Math.min(6, sequence.length)),
  );
  const candidatesByLength = new Map<number, Map<string, ProteinGroup[]>>();
  for (const length of prefixLengths) {
    const candidates = new Map<string, ProteinGroup[]>();
    for (const protein of proteins) {
      const observedPrefixes = new Set<string>();
      for (
        let index = 0;
        index <= protein.sequence.length - length;
        index += 1
      ) {
        observedPrefixes.add(protein.sequence.slice(index, index + length));
      }
      for (const prefix of observedPrefixes) {
        const entries = candidates.get(prefix);
        if (entries) entries.push(protein);
        else candidates.set(prefix, [protein]);
      }
    }
    candidatesByLength.set(length, candidates);
  }

  const owners = new Map<string, number>();
  for (const sequence of peptideSequences) {
    const length = Math.min(6, sequence.length);
    const candidates =
      candidatesByLength.get(length)?.get(sequence.slice(0, length)) ?? [];
    owners.set(
      sequence,
      candidates.filter((protein) => protein.sequence.includes(sequence))
        .length,
    );
  }
  return owners;
}

export function effectiveDatabases(project: ComparisonProject): {
  oldDatabase: ParsedDatabase;
  newDatabase: ParsedDatabase;
} {
  const cached = effectiveDatabaseCache.get(project);
  if (cached) return cached;
  const active = (project.exclusions?.records ?? []).filter(
    (record) => record.active,
  );
  if (!active.length) {
    const result = {
      oldDatabase: project.oldDatabase,
      newDatabase: project.newDatabase,
    };
    effectiveDatabaseCache.set(project, result);
    return result;
  }
  const excludedProteins = new Set(
    active
      .filter((record) => record.targetType === "protein-group")
      .map((record) => proteinKey(record.side, record.proteinId)),
  );
  const excludedPeptides = new Set(
    active
      .filter(
        (record) =>
          record.targetType === "peptide-evidence" && record.peptideKey,
      )
      .map((record) =>
        peptideKey(record.side, record.proteinId, record.peptideKey!),
      ),
  );
  const proteinsWithPeptideExclusions = new Set(
    active
      .filter((record) => record.targetType === "peptide-evidence")
      .map((record) => proteinKey(record.side, record.proteinId)),
  );
  const build = (database: ParsedDatabase): ParsedDatabase => {
    const retained = database.proteins
      .filter(
        (protein) =>
          !excludedProteins.has(proteinKey(protein.side, protein.id)),
      )
      .map((protein) => recalculateProtein(protein, excludedPeptides))
      .filter(
        (protein) =>
          !proteinsWithPeptideExclusions.has(
            proteinKey(protein.side, protein.id),
          ) || protein.peptideCount >= project.settings.minimumPeptides,
      );
    const owners = peptideOwnershipCounts(retained);
    const proteins = retained.map((protein) => ({
      ...protein,
      peptides: protein.peptides.map((peptide) => ({
        ...peptide,
        proteotypic: owners.get(peptide.sequence) === 1,
      })),
    }));
    return {
      ...database,
      summary: { ...database.summary, sequenceGroups: proteins.length },
      proteins,
    };
  };
  const result = {
    oldDatabase: build(project.oldDatabase),
    newDatabase: build(project.newDatabase),
  };
  effectiveDatabaseCache.set(project, result);
  return result;
}

function automaticDisposition(row: ComparisonRow) {
  if (row.exact) return "accepted-equivalent" as const;
  if (row.peptideMetrics.sharedDetectedCount === 0)
    return "rejected-distinct" as const;
  if (row.peptideMetrics.sharedDetectedCount === 1)
    return "needs-reconciliation" as const;
  return "accepted-equivalent" as const;
}

function markEvidenceChanged(
  row: ComparisonRow,
  exclusionId: string,
  timestamp: string,
): ComparisonRow {
  if (!row.reconciliation || !row.oldProtein || !row.newProtein) return row;
  const next = automaticDisposition(row);
  const wasAnalystConfirmed =
    row.reconciliation.requiresReconfirmation === true ||
    row.reconciliation.origin === "analyst" ||
    (row.reconciliation.origin === "migrated-v2" &&
      row.reconciliation.confirmed);
  return {
    ...row,
    reviewStatus:
      next === "accepted-equivalent"
        ? row.exact
          ? "exact-match"
          : "equivalent"
        : next === "needs-reconciliation"
          ? "needs-review"
          : "unique",
    reconciliation: {
      ...row.reconciliation,
      initial: next,
      current: next,
      origin: row.exact
        ? "automatic-exact"
        : row.peptideMetrics.sharedDetectedCount === 0
          ? "automatic-zero-shared"
          : row.peptideMetrics.sharedDetectedCount === 1
            ? "automatic-one-shared"
            : "automatic-two-plus-shared",
      confirmed: row.exact && !wasAnalystConfirmed,
      requiresReconfirmation: wasAnalystConfirmed,
      supersededDisposition: wasAnalystConfirmed
        ? (row.reconciliation.supersededDisposition ??
          row.reconciliation.current)
        : undefined,
      evidenceChangedAt: timestamp,
      evidenceChangeExclusionId: exclusionId,
    },
  };
}

function createUnmatchedRow(
  protein: ProteinGroup,
  settings: ComparisonProject["settings"],
): ComparisonRow {
  return applyThresholds(
    {
      id: `${protein.side}:${protein.id}:exclusion-unmatched`,
      oldProtein: protein.side === "old" ? protein : undefined,
      newProtein: protein.side === "new" ? protein : undefined,
      candidateBasis: [],
      metrics: undefined,
      peptideMetrics: buildPeptidePairMetrics(
        protein.side === "old" ? protein : undefined,
        protein.side === "new" ? protein : undefined,
        settings.proteotypicOnly,
      ),
      exact: false,
      sequencePass: false,
      sharedPeptidePass: false,
      mappablePass: false,
      classification: "unique",
      reviewStatus: "unique",
      reviewNote: "",
      active: true,
      generatedByExclusion: true,
    },
    settings,
  );
}

export function projectWithEffectiveExclusions(
  project: ComparisonProject,
  changed?: {
    exclusionId: string;
    timestamp: string;
    affectedPairIds: Set<string>;
  },
): ComparisonProject {
  const { oldDatabase, newDatabase } = effectiveDatabases(project);
  const directlyExcludedProteins = new Set(
    (project.exclusions?.records ?? [])
      .filter(
        (record) => record.active && record.targetType === "protein-group",
      )
      .map((record) => proteinKey(record.side, record.proteinId)),
  );
  const oldById = new Map(
    oldDatabase.proteins.map((protein) => [protein.id, protein]),
  );
  const newById = new Map(
    newDatabase.proteins.map((protein) => [protein.id, protein]),
  );
  const rows: ComparisonRow[] = project.rows
    .filter((row) => !row.generatedByExclusion)
    .map((row) => {
      const originalOldId = row.oldProtein?.id;
      const originalNewId = row.newProtein?.id;
      const oldProtein = originalOldId ? oldById.get(originalOldId) : undefined;
      const newProtein = originalNewId ? newById.get(originalNewId) : undefined;
      const proteinRemoved =
        (Boolean(originalOldId) && !oldProtein) ||
        (Boolean(originalNewId) && !newProtein);
      const directlyExcluded =
        (originalOldId &&
          directlyExcludedProteins.has(proteinKey("old", originalOldId))) ||
        (originalNewId &&
          directlyExcludedProteins.has(proteinKey("new", originalNewId)));
      let next = applyThresholds(
        {
          ...row,
          oldProtein: originalOldId
            ? (oldProtein ?? row.oldProtein)
            : undefined,
          newProtein: originalNewId
            ? (newProtein ?? row.newProtein)
            : undefined,
          peptideMetrics: buildPeptidePairMetrics(
            oldProtein,
            newProtein,
            project.settings.proteotypicOnly,
          ),
          active: !proteinRemoved,
          inactiveReason: proteinRemoved
            ? directlyExcluded
              ? "protein-excluded"
              : "below-minimum-peptides"
            : undefined,
        },
        project.settings,
      );
      if (
        next.active &&
        oldProtein &&
        newProtein &&
        !next.exact &&
        !next.metrics &&
        next.peptideMetrics.sharedDetectedCount === 0
      ) {
        next = {
          ...next,
          active: false,
          inactiveReason: "candidate-evidence-removed",
        };
      }
      if (changed?.affectedPairIds.has(row.id)) {
        next = markEvidenceChanged(
          next,
          changed.exclusionId,
          changed.timestamp,
        );
      }
      return next;
    });

  const activeRows = rows.filter((row) => row.active !== false);
  const representedOld = new Set(
    activeRows.flatMap((row) => (row.oldProtein ? [row.oldProtein.id] : [])),
  );
  const representedNew = new Set(
    activeRows.flatMap((row) => (row.newProtein ? [row.newProtein.id] : [])),
  );
  for (const protein of oldDatabase.proteins) {
    if (!representedOld.has(protein.id))
      rows.push(createUnmatchedRow(protein, project.settings));
  }
  for (const protein of newDatabase.proteins) {
    if (!representedNew.has(protein.id))
      rows.push(createUnmatchedRow(protein, project.settings));
  }

  const includedProteinIds = {
    old: oldDatabase.proteins.map((protein) => protein.id),
    new: newDatabase.proteins.map((protein) => protein.id),
  };
  const effectiveRows = rows.filter((row) => row.active !== false);
  const result = initializeProjectReconciliation({
    ...project,
    rows,
    counts: deriveCounts(effectiveRows, oldDatabase, newDatabase),
    exclusions: {
      records: project.exclusions?.records ?? [],
      includedProteinIds,
    },
    reconciliation: undefined,
  });
  effectiveDatabaseCache.set(result, { oldDatabase, newDatabase });
  return result;
}

function validateRequest(
  project: ComparisonProject,
  request: ExclusionRequest,
) {
  if (!(request.reason in exclusionReasonLabels))
    throw new Error("Select a valid exclusion reason.");
  if (!request.note.trim())
    throw new Error("An audit note is required for an exclusion.");
  const database =
    request.side === "old" ? project.oldDatabase : project.newDatabase;
  const protein = database.proteins.find(
    (entry) => entry.id === request.proteinId,
  );
  if (!protein)
    throw new Error("The selected protein group could not be found.");
  if (request.targetType === "peptide-evidence") {
    if (
      !request.peptideKey ||
      !protein.peptides.some((peptide) => peptide.key === request.peptideKey)
    )
      throw new Error("The selected peptide evidence could not be found.");
  }
  return protein;
}

export function applyExclusion(
  project: ComparisonProject,
  request: ExclusionRequest,
  options: { timestamp?: string; exclusionId?: string } = {},
): ComparisonProject {
  const protein = validateRequest(project, request);
  const currentEffective = effectiveDatabases(project);
  const currentProtein = (
    request.side === "old"
      ? currentEffective.oldDatabase
      : currentEffective.newDatabase
  ).proteins.find((entry) => entry.id === request.proteinId);
  const duplicate = (project.exclusions?.records ?? []).some(
    (record) =>
      record.active &&
      record.targetType === request.targetType &&
      record.side === request.side &&
      record.proteinId === request.proteinId &&
      record.peptideKey === request.peptideKey,
  );
  if (duplicate) throw new Error("This evidence is already excluded.");
  const timestamp = options.timestamp ?? new Date().toISOString();
  const id = options.exclusionId ?? auditId("exclusion");
  const affectedPairIds = project.rows
    .filter(
      (row) =>
        !row.generatedByExclusion &&
        (row.oldProtein?.id === protein.id ||
          row.newProtein?.id === protein.id),
    )
    .map((row) => row.id);
  const peptide = protein.peptides.find(
    (entry) => entry.key === request.peptideKey,
  );
  const record: ExclusionRecord = {
    id,
    targetType: request.targetType,
    side: request.side,
    proteinId: protein.id,
    proteinAccessions: [...protein.accessions],
    peptideKey: request.peptideKey,
    peptideSequence: peptide?.sequence,
    peptideModifiedSequence: peptide?.modifiedSequence,
    peptideStart: peptide?.start,
    peptideEnd: peptide?.end,
    peptideTotalArea: peptide?.totalArea,
    reason: request.reason,
    note: request.note.trim(),
    createdAt: timestamp,
    active: true,
    affectedPairIds,
    resultingPeptideCount:
      request.targetType === "peptide-evidence"
        ? Math.max(
            0,
            (currentProtein?.peptideCount ?? protein.peptideCount) - 1,
          )
        : 0,
    proteinRemoved:
      request.targetType === "protein-group" ||
      (currentProtein?.peptideCount ?? protein.peptideCount) - 1 <
        project.settings.minimumPeptides,
  };
  const next = {
    ...project,
    exclusions: {
      records: [...(project.exclusions?.records ?? []), record],
      includedProteinIds: project.exclusions?.includedProteinIds ?? {
        old: project.oldDatabase.proteins.map((entry) => entry.id),
        new: project.newDatabase.proteins.map((entry) => entry.id),
      },
    },
  };
  return projectWithEffectiveExclusions(next, {
    exclusionId: id,
    timestamp,
    affectedPairIds: new Set(affectedPairIds),
  });
}

export function restoreExclusion(
  project: ComparisonProject,
  exclusionId: string,
  note: string,
  options: { timestamp?: string } = {},
): ComparisonProject {
  const trimmed = note.trim();
  if (!trimmed)
    throw new Error("An audit note is required to restore excluded evidence.");
  const current = project.exclusions?.records.find(
    (record) => record.id === exclusionId,
  );
  if (!current?.active)
    throw new Error("The selected exclusion is not active.");
  const timestamp = options.timestamp ?? new Date().toISOString();
  const records = project.exclusions!.records.map((record) =>
    record.id === exclusionId
      ? {
          ...record,
          active: false,
          restoredAt: timestamp,
          restorationNote: trimmed,
        }
      : record,
  );
  return projectWithEffectiveExclusions(
    { ...project, exclusions: { ...project.exclusions!, records } },
    {
      exclusionId,
      timestamp,
      affectedPairIds: new Set(current.affectedPairIds),
    },
  );
}

export function activeComparisonRows(project: ComparisonProject) {
  return project.rows.filter((row) => row.active !== false);
}
