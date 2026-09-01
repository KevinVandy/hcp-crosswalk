import type {
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  DecisionOrigin,
  EquivalenceComponent,
  PairDisposition,
  PairReconciliation,
  ProteinReconciliationOutcome,
  ReconciledProtein,
  ReconciliationCounts,
  ReconciliationProjection,
  ReconciliationWarning,
  ReviewEvent,
  ReviewStatus,
  WarningAcknowledgement,
} from "./domain";

const acceptedDisposition: PairDisposition = "accepted-equivalent";
const pendingDisposition: PairDisposition = "needs-reconciliation";

export const pairDispositionLabels: Record<PairDisposition, string> = {
  "accepted-equivalent": "Equivalent",
  "rejected-distinct": "Distinct — both unique",
  "rejected-old-matched-elsewhere": "Distinct — Old matched elsewhere",
  "rejected-new-matched-elsewhere": "Distinct — New matched elsewhere",
  "rejected-both-matched-elsewhere": "Distinct — both matched elsewhere",
  "needs-reconciliation": "Needs reconciliation",
};

function automaticDefault(row: ComparisonRow): {
  disposition: PairDisposition;
  origin: DecisionOrigin;
} {
  if (row.exact) {
    return { disposition: acceptedDisposition, origin: "automatic-exact" };
  }
  const shared = row.peptideMetrics.sharedDetectedCount;
  if (shared === 0) {
    return {
      disposition: "rejected-distinct",
      origin: "automatic-zero-shared",
    };
  }
  if (shared === 1) {
    return { disposition: pendingDisposition, origin: "automatic-one-shared" };
  }
  return {
    disposition: acceptedDisposition,
    origin: "automatic-two-plus-shared",
  };
}

function legacyDisposition(
  row: ComparisonRow,
  automatic: PairDisposition,
): PairDisposition | undefined {
  if (row.reviewStatus === "exact-match" || row.reviewStatus === "equivalent") {
    return automatic === acceptedDisposition && !row.reviewNote
      ? undefined
      : acceptedDisposition;
  }
  if (row.reviewStatus === "unique" || row.reviewStatus === "needs-review") {
    return pendingDisposition;
  }
  return undefined;
}

export function initializePairReconciliation(
  row: ComparisonRow,
): ComparisonRow {
  if (!row.oldProtein || !row.newProtein) return row;
  if (row.reconciliation) return row;
  const initial = automaticDefault(row);
  const migrated = legacyDisposition(row, initial.disposition);
  const reconciliation: PairReconciliation = migrated
    ? {
        initial: initial.disposition,
        current: migrated,
        origin: "migrated-v2",
        confirmed: Boolean(row.reviewNote),
        note: row.reviewNote,
        history: [],
      }
    : {
        initial: initial.disposition,
        current: initial.disposition,
        origin: initial.origin,
        confirmed: initial.origin === "automatic-exact",
        note: "",
        history: [],
      };
  const reviewStatus: ReviewStatus =
    reconciliation.current === acceptedDisposition
      ? row.exact
        ? "exact-match"
        : "equivalent"
      : reconciliation.current === pendingDisposition
        ? "needs-review"
        : "unique";
  return { ...row, reviewStatus, reconciliation };
}

function outcomeCounts(): Record<ProteinReconciliationOutcome, number> {
  return { equivalent: 0, unique: 0, "needs-reconciliation": 0 };
}

function buildComponents(rows: ComparisonRow[]): EquivalenceComponent[] {
  const accepted = rows.filter(
    (row) =>
      row.active !== false &&
      row.oldProtein &&
      row.newProtein &&
      row.reconciliation?.current === acceptedDisposition,
  );
  const byNode = new Map<string, ComparisonRow[]>();
  const nodeKey = (side: DatabaseSide, id: string) => `${side}:${id}`;
  for (const row of accepted) {
    for (const key of [
      nodeKey("old", row.oldProtein!.id),
      nodeKey("new", row.newProtein!.id),
    ]) {
      const entries = byNode.get(key);
      if (entries) entries.push(row);
      else byNode.set(key, [row]);
    }
  }

  const visited = new Set<string>();
  const components: EquivalenceComponent[] = [];
  for (const first of accepted) {
    if (visited.has(first.id)) continue;
    const queue = [first];
    const pairIds = new Set<string>();
    const oldProteinIds = new Set<string>();
    const newProteinIds = new Set<string>();
    while (queue.length) {
      const row = queue.shift()!;
      if (visited.has(row.id)) continue;
      visited.add(row.id);
      pairIds.add(row.id);
      oldProteinIds.add(row.oldProtein!.id);
      newProteinIds.add(row.newProtein!.id);
      for (const key of [
        nodeKey("old", row.oldProtein!.id),
        nodeKey("new", row.newProtein!.id),
      ]) {
        for (const neighbor of byNode.get(key) ?? []) {
          if (!visited.has(neighbor.id)) queue.push(neighbor);
        }
      }
    }
    const sortedPairs = [...pairIds].sort();
    components.push({
      id: `component:${sortedPairs[0]}`,
      oldProteinIds: [...oldProteinIds].sort(),
      newProteinIds: [...newProteinIds].sort(),
      pairIds: sortedPairs,
    });
  }
  return components.sort((left, right) => left.id.localeCompare(right.id));
}

export function deriveReconciliation(
  rows: ComparisonRow[],
  oldProteinIds: string[],
  newProteinIds: string[],
  warningAcknowledgements: WarningAcknowledgement[] = [],
): ReconciliationProjection {
  const paired = rows.filter(
    (row) => row.active !== false && row.oldProtein && row.newProtein,
  );
  const incident = new Map<string, ComparisonRow[]>();
  const addIncident = (side: DatabaseSide, id: string, row: ComparisonRow) => {
    const key = `${side}:${id}`;
    const entries = incident.get(key);
    if (entries) entries.push(row);
    else incident.set(key, [row]);
  };
  for (const row of paired) {
    addIncident("old", row.oldProtein!.id, row);
    addIncident("new", row.newProtein!.id, row);
  }

  const proteins: ReconciledProtein[] = [];
  const counts: ReconciliationCounts = {
    old: outcomeCounts(),
    new: outcomeCounts(),
    acceptedPairs: 0,
    equivalenceComponents: 0,
    provisionalAcceptedPairs: 0,
    analystConfirmedPairs: 0,
  };
  const addProtein = (side: DatabaseSide, proteinId: string) => {
    const entries = incident.get(`${side}:${proteinId}`) ?? [];
    const acceptedPairIds = entries
      .filter((row) => row.reconciliation?.current === acceptedDisposition)
      .map((row) => row.id)
      .sort();
    const pendingPairIds = entries
      .filter((row) => row.reconciliation?.current === pendingDisposition)
      .map((row) => row.id)
      .sort();
    const outcome: ProteinReconciliationOutcome = acceptedPairIds.length
      ? "equivalent"
      : pendingPairIds.length
        ? "needs-reconciliation"
        : "unique";
    counts[side][outcome] += 1;
    proteins.push({
      proteinId,
      side,
      outcome,
      acceptedPairIds,
      pendingPairIds,
    });
  };
  for (const id of [...oldProteinIds].sort()) addProtein("old", id);
  for (const id of [...newProteinIds].sort()) addProtein("new", id);

  const acceptedRows = paired.filter(
    (row) => row.reconciliation?.current === acceptedDisposition,
  );
  counts.acceptedPairs = acceptedRows.length;
  counts.provisionalAcceptedPairs = acceptedRows.filter(
    (row) => !row.reconciliation?.confirmed,
  ).length;
  counts.analystConfirmedPairs = paired.filter(
    (row) => row.reconciliation?.origin === "analyst",
  ).length;
  const components = buildComponents(rows);
  counts.equivalenceComponents = components.length;

  const acceptedByNode = new Set<string>();
  for (const row of acceptedRows) {
    acceptedByNode.add(`old:${row.oldProtein!.id}`);
    acceptedByNode.add(`new:${row.newProtein!.id}`);
  }
  const warnings: ReconciliationWarning[] = [];
  for (const row of paired) {
    if (row.exact && row.peptideMetrics.sharedDetectedCount < 3) {
      warnings.push({
        id: `exact-low-shared-peptides:${row.id}:${row.peptideMetrics.sharedDetectedCount}`,
        code: "exact-low-shared-peptides",
        pairId: row.id,
        message: `Exact sequence match has only ${row.peptideMetrics.sharedDetectedCount} shared detected peptide(s).`,
      });
    }
    const disposition = row.reconciliation?.current;
    const checks: [boolean, DatabaseSide, string][] = [
      [
        disposition === "rejected-old-matched-elsewhere" ||
          disposition === "rejected-both-matched-elsewhere",
        "old",
        row.oldProtein!.id,
      ],
      [
        disposition === "rejected-new-matched-elsewhere" ||
          disposition === "rejected-both-matched-elsewhere",
        "new",
        row.newProtein!.id,
      ],
    ];
    for (const [required, side, id] of checks) {
      if (required && !acceptedByNode.has(`${side}:${id}`)) {
        warnings.push({
          id: `matched-elsewhere-without-accepted-pair:${row.id}:${side}`,
          code: "matched-elsewhere-without-accepted-pair",
          pairId: row.id,
          message: `${side === "old" ? "Old" : "New"} protein is marked as matched elsewhere but has no accepted equivalence pair.`,
        });
      }
    }
  }
  const acknowledgementsByWarning = new Map(
    warningAcknowledgements.map((entry) => [entry.warningId, entry]),
  );
  const activeWarnings: ReconciliationWarning[] = [];
  const acknowledgedWarnings: Array<
    ReconciliationWarning & { acknowledgement: WarningAcknowledgement }
  > = [];
  for (const warning of warnings) {
    const acknowledgement = acknowledgementsByWarning.get(warning.id);
    if (acknowledgement && warning.code === "exact-low-shared-peptides") {
      acknowledgedWarnings.push({ ...warning, acknowledgement });
    } else {
      activeWarnings.push(warning);
    }
  }
  return {
    proteins,
    components,
    warnings: activeWarnings,
    acknowledgedWarnings,
    counts,
  };
}

export function initializeProjectReconciliation(
  project: ComparisonProject,
): ComparisonProject {
  const rows = project.rows.map(initializePairReconciliation);
  const oldProteinIds =
    project.exclusions?.includedProteinIds.old ??
    project.oldDatabase.proteins.map((protein) => protein.id);
  const newProteinIds =
    project.exclusions?.includedProteinIds.new ??
    project.newDatabase.proteins.map((protein) => protein.id);
  return {
    ...project,
    rows,
    reconciliation: deriveReconciliation(
      rows,
      oldProteinIds,
      newProteinIds,
      project.warningAcknowledgements,
    ),
  };
}

function legacyStatus(
  row: ComparisonRow,
  disposition: PairDisposition,
): ReviewStatus {
  if (disposition === acceptedDisposition) {
    return row.exact ? "exact-match" : "equivalent";
  }
  return disposition === pendingDisposition ? "needs-review" : "unique";
}

function eventId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `review-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}

export function applyReconciliationDecision(
  project: ComparisonProject,
  pairId: string,
  next: PairDisposition,
  note: string,
  options: { timestamp?: string; eventId?: string } = {},
): ComparisonProject {
  if (!(next in pairDispositionLabels)) {
    throw new Error("The requested reconciliation decision is invalid.");
  }
  const initialized = initializeProjectReconciliation(project);
  const row = initialized.rows.find((entry) => entry.id === pairId);
  if (!row?.oldProtein || !row.newProtein || !row.reconciliation) {
    throw new Error("The selected reconciliation pair could not be found.");
  }
  const trimmedNote = note.trim();
  const matchedElsewhere = next.includes("matched-elsewhere");
  if (
    (next !== row.reconciliation.initial || matchedElsewhere) &&
    !trimmedNote
  ) {
    throw new Error(
      "An audit note is required when overriding the automatic decision or marking a protein as matched elsewhere.",
    );
  }
  const event: ReviewEvent = {
    id: options.eventId ?? eventId(),
    timestamp: options.timestamp ?? new Date().toISOString(),
    previous: row.reconciliation.current,
    next,
    origin: "analyst",
    note: trimmedNote,
  };
  const rows = initialized.rows.map((entry) =>
    entry.id === pairId
      ? {
          ...entry,
          reviewStatus: legacyStatus(entry, next),
          reviewNote: trimmedNote,
          reconciliation: {
            ...entry.reconciliation!,
            current: next,
            origin: "analyst" as const,
            confirmed: true,
            note: trimmedNote,
            history: [...entry.reconciliation!.history, event],
            requiresReconfirmation: false,
            supersededDisposition: undefined,
            evidenceChangedAt: undefined,
            evidenceChangeExclusionId: undefined,
          },
        }
      : entry,
  );
  return initializeProjectReconciliation({
    ...initialized,
    rows,
    reconciliation: undefined,
  });
}

export function acknowledgeReconciliationWarning(
  project: ComparisonProject,
  warningId: string,
  note: string,
  options: { timestamp?: string; acknowledgementId?: string } = {},
): ComparisonProject {
  const initialized = initializeProjectReconciliation(project);
  const warning = initialized.reconciliation?.warnings.find(
    (entry) => entry.id === warningId,
  );
  if (!warning) {
    throw new Error("The selected warning is no longer active.");
  }
  if (warning.code !== "exact-low-shared-peptides") {
    throw new Error(
      "This warning must be corrected by updating its reconciliation decision.",
    );
  }
  const trimmedNote = note.trim();
  if (!trimmedNote) {
    throw new Error("An audit note is required to acknowledge this warning.");
  }
  const acknowledgement: WarningAcknowledgement = {
    id: options.acknowledgementId ?? eventId(),
    warningId,
    pairId: warning.pairId,
    code: warning.code,
    timestamp: options.timestamp ?? new Date().toISOString(),
    note: trimmedNote,
  };
  return initializeProjectReconciliation({
    ...initialized,
    warningAcknowledgements: [
      ...(initialized.warningAcknowledgements ?? []).filter(
        (entry) => entry.warningId !== warningId,
      ),
      acknowledgement,
    ],
    reconciliation: undefined,
  });
}
