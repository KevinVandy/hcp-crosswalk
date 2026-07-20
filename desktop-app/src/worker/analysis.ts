import type {
  AnalysisSettings,
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  ParsedDatabase,
  ProteinGroup,
} from "../shared/domain";
import { applyThresholds, deriveCounts } from "../shared/domain";
import { findBestMatches } from "./blast";
import type { MatchMap } from "./blast";

function mappableEvidence(
  source: ProteinGroup,
  target: ProteinGroup | undefined,
  proteotypicOnly: boolean,
) {
  const considered = proteotypicOnly
    ? source.peptides.filter((peptide) => peptide.proteotypic)
    : source.peptides;
  const mappable = target
    ? considered.filter((peptide) => target.sequence.includes(peptide.sequence))
        .length
    : 0;
  return {
    count: mappable,
    percent: considered.length ? (mappable / considered.length) * 100 : 0,
  };
}

function unmatchedRows(
  side: DatabaseSide,
  proteins: ProteinGroup[],
  targetById: Map<string, ProteinGroup>,
  matches: MatchMap,
  exactSequences: Set<string>,
  settings: AnalysisSettings,
): ComparisonRow[] {
  return proteins
    .filter((protein) => !exactSequences.has(protein.sequence))
    .map((source) => {
      const match = matches.get(source.id);
      const target = match ? targetById.get(match.targetId) : undefined;
      const evidence = mappableEvidence(
        source,
        target,
        settings.proteotypicOnly,
      );
      return applyThresholds(
        {
          id: `${side}:${source.id}`,
          sourceSide: side,
          source,
          target,
          metrics: match?.metrics,
          exact: false,
          sequencePass: false,
          mappablePeptideCount: evidence.count,
          mappablePeptidePercent: evidence.percent,
          peptidePass: false,
          classification: "unique",
          reviewStatus: "unreviewed",
          reviewNote: "",
        },
        settings,
      );
    });
}

export async function compareDatabases(
  oldDatabase: ParsedDatabase,
  newDatabase: ParsedDatabase,
  settings: AnalysisSettings,
): Promise<ComparisonProject> {
  const oldBySequence = new Map(
    oldDatabase.proteins.map((protein) => [protein.sequence, protein]),
  );
  const newBySequence = new Map(
    newDatabase.proteins.map((protein) => [protein.sequence, protein]),
  );
  const exactSequences = new Set(
    oldDatabase.proteins
      .filter((protein) => newBySequence.has(protein.sequence))
      .map((protein) => protein.sequence),
  );
  const matches = await findBestMatches(
    oldDatabase.proteins,
    newDatabase.proteins,
  );
  const exactRows: ComparisonRow[] = [...exactSequences].map((sequence) => {
    const source = oldBySequence.get(sequence)!;
    const target = newBySequence.get(sequence)!;
    const evidence = mappableEvidence(source, target, settings.proteotypicOnly);
    return {
      id: `exact:${source.id}`,
      sourceSide: "old",
      source,
      target,
      metrics: {
        identity: 100,
        positiveSimilarity: 100,
        queryCoverage: 100,
        targetCoverage: 100,
        alignedLength: source.length,
        queryStart: 1,
        queryEnd: source.length,
        targetStart: 1,
        targetEnd: target.length,
        queryAligned: source.sequence,
        targetAligned: target.sequence,
      },
      exact: true,
      sequencePass: true,
      mappablePeptideCount: evidence.count,
      mappablePeptidePercent: evidence.percent,
      peptidePass: true,
      classification: "exact",
      reviewStatus: "unreviewed",
      reviewNote: "",
    };
  });
  const rows = [
    ...exactRows,
    ...unmatchedRows(
      "old",
      oldDatabase.proteins,
      new Map(newDatabase.proteins.map((protein) => [protein.id, protein])),
      matches.oldToNew,
      exactSequences,
      settings,
    ),
    ...unmatchedRows(
      "new",
      newDatabase.proteins,
      new Map(oldDatabase.proteins.map((protein) => [protein.id, protein])),
      matches.newToOld,
      exactSequences,
      settings,
    ),
  ];
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    engine: matches.engine,
    settings,
    oldDatabase,
    newDatabase,
    counts: deriveCounts(rows),
    rows,
  };
}
