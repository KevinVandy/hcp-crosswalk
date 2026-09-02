import type {
  AnalysisSettings,
  BlastHsp,
  ComparisonProject,
  ComparisonRow,
  ParsedDatabase,
  ProteinGroup,
} from "../shared/domain";
import {
  applyThresholds,
  blastParameters,
  buildPeptidePairMetrics,
  deriveCounts,
} from "../shared/domain";
import { initializeProjectReconciliation } from "../shared/reconciliation";
import { buildSharedPeptidePairs, pairKey } from "./candidate-pairs";
import { findCandidateMatches } from "./blast";

function exactMetrics(oldProtein: ProteinGroup, newProtein: ProteinGroup) {
  const hsp: BlastHsp = {
    id: `exact:${oldProtein.id}:${newProtein.id}`,
    direction: "pairwise",
    oldStart: 1,
    oldEnd: oldProtein.length,
    newStart: 1,
    newEnd: newProtein.length,
    oldAligned: oldProtein.sequence,
    newAligned: newProtein.sequence,
    identity: 100,
    positiveSimilarity: 100,
    alignedLength: oldProtein.length,
    identicalResidues: oldProtein.length,
    positiveResidues: oldProtein.length,
    gaps: 0,
    gapOpenings: 0,
    eValue: 0,
    bitScore: 0,
    selected: true,
  };
  return {
    identity: 100,
    positiveSimilarity: 100,
    oldCoverage: 100,
    newCoverage: 100,
    alignedLength: oldProtein.length,
    bitScore: 0,
    eValue: 0,
    primaryHspId: hsp.id,
    selectedHspIds: [hsp.id],
    hsps: [hsp],
    metricDirection: "pairwise" as const,
  };
}

function createRow(
  oldProtein: ProteinGroup | undefined,
  newProtein: ProteinGroup | undefined,
  settings: AnalysisSettings,
  input: Pick<ComparisonRow, "id" | "candidateBasis" | "metrics" | "exact">,
) {
  return applyThresholds(
    {
      ...input,
      oldProtein,
      newProtein,
      peptideMetrics: buildPeptidePairMetrics(
        oldProtein,
        newProtein,
        settings.proteotypicOnly,
      ),
      sequencePass: false,
      sharedPeptidePass: false,
      mappablePass: false,
      classification: input.exact ? "exact" : "unique",
      reviewStatus: "unreviewed",
      reviewNote: "",
    },
    settings,
  );
}

export async function compareDatabases(
  oldDatabase: ParsedDatabase,
  newDatabase: ParsedDatabase,
  settings: AnalysisSettings,
  appVersion?: string,
): Promise<ComparisonProject> {
  const proteinsBySequence = (proteins: ProteinGroup[]) => {
    const grouped = new Map<string, ProteinGroup[]>();
    for (const protein of proteins) {
      const entries = grouped.get(protein.sequence);
      if (entries) entries.push(protein);
      else grouped.set(protein.sequence, [protein]);
    }
    return grouped;
  };
  const oldBySequence = proteinsBySequence(oldDatabase.proteins);
  const newBySequence = proteinsBySequence(newDatabase.proteins);
  const exactSequences = new Set(
    oldDatabase.proteins
      .filter((protein) => newBySequence.has(protein.sequence))
      .map((protein) => protein.sequence),
  );
  const remainingOld = oldDatabase.proteins.filter(
    (protein) => !exactSequences.has(protein.sequence),
  );
  const remainingNew = newDatabase.proteins.filter(
    (protein) => !exactSequences.has(protein.sequence),
  );
  const sharedPairs = buildSharedPeptidePairs(remainingOld, remainingNew);
  const matches =
    remainingOld.length && remainingNew.length
      ? await findCandidateMatches(remainingOld, remainingNew, sharedPairs)
      : {
          engine: {
            name: "NCBI BLAST+" as const,
            message:
              "All retained proteins were handled as exact matches or one-sided records; BLAST candidate searching was not required.",
            parameters: blastParameters,
          },
          pairs: new Map(),
        };

  const rows: ComparisonRow[] = [...exactSequences].flatMap((sequence) =>
    (oldBySequence.get(sequence) ?? []).flatMap((oldProtein) =>
      (newBySequence.get(sequence) ?? []).map((newProtein) =>
        createRow(oldProtein, newProtein, settings, {
          id: `exact:${oldProtein.id}:${newProtein.id}`,
          candidateBasis: [],
          metrics: exactMetrics(oldProtein, newProtein),
          exact: true,
        }),
      ),
    ),
  );

  const oldById = new Map(remainingOld.map((protein) => [protein.id, protein]));
  const newById = new Map(remainingNew.map((protein) => [protein.id, protein]));
  const allPairKeys = new Set([...sharedPairs.keys(), ...matches.pairs.keys()]);
  const pairedOld = new Set<string>();
  const pairedNew = new Set<string>();
  for (const key of [...allPairKeys].sort()) {
    const sharedPair = sharedPairs.get(key);
    const blastPair = matches.pairs.get(key);
    const oldProtein =
      sharedPair?.oldProtein ?? oldById.get(blastPair?.oldProteinId ?? "");
    const newProtein =
      sharedPair?.newProtein ?? newById.get(blastPair?.newProteinId ?? "");
    if (!oldProtein || !newProtein) continue;
    pairedOld.add(oldProtein.id);
    pairedNew.add(newProtein.id);
    const basis = new Set([
      ...(sharedPair?.basis ?? []),
      ...(blastPair?.basis ?? []),
    ]);
    rows.push(
      createRow(oldProtein, newProtein, settings, {
        id: `pair:${oldProtein.id}:${newProtein.id}`,
        candidateBasis: [
          "shared-peptide",
          "blast-old-to-new",
          "blast-new-to-old",
        ].filter((entry) =>
          basis.has(entry as ComparisonRow["candidateBasis"][number]),
        ) as ComparisonRow["candidateBasis"],
        metrics: blastPair?.metrics,
        exact: false,
      }),
    );
  }

  for (const oldProtein of remainingOld) {
    if (pairedOld.has(oldProtein.id)) continue;
    rows.push(
      createRow(oldProtein, undefined, settings, {
        id: `old:${oldProtein.id}:unmatched`,
        candidateBasis: [],
        metrics: undefined,
        exact: false,
      }),
    );
  }
  for (const newProtein of remainingNew) {
    if (pairedNew.has(newProtein.id)) continue;
    rows.push(
      createRow(undefined, newProtein, settings, {
        id: `new:${newProtein.id}:unmatched`,
        candidateBasis: [],
        metrics: undefined,
        exact: false,
      }),
    );
  }

  const project: ComparisonProject = {
    version: 2,
    createdAt: new Date().toISOString(),
    engine: matches.engine,
    provenance: {
      algorithmVersion: "3.0",
      appVersion,
      oldInputSha256: oldDatabase.summary.fileSha256,
      newInputSha256: newDatabase.summary.fileSha256,
    },
    settings,
    oldDatabase,
    newDatabase,
    counts: deriveCounts(rows, oldDatabase, newDatabase),
    rows,
  };
  return initializeProjectReconciliation(project);
}

export function hasCanonicalPairDuplicates(rows: ComparisonRow[]) {
  const keys = rows
    .filter((row) => row.oldProtein && row.newProtein)
    .map((row) => pairKey(row.oldProtein!.id, row.newProtein!.id));
  return new Set(keys).size !== keys.length;
}
