import {
  matchType,
  type BatchHit,
  type BatchProject,
  type BatchQuery,
} from "./batch";
import type { SimilarSettings } from "./fasta-results";

export const pairDecisions = {
  accepted: "Accepted equivalent",
  distinct: "Related but distinct",
  rejected: "Rejected match",
  pending: "Needs reconciliation",
} as const;
export const databaseDecisions = {
  none: "No acceptable counterpart",
  open: "Open for review",
} as const;
export const decisions = {
  ...pairDecisions,
  ...databaseDecisions,
  unreviewed: "Unreviewed",
} as const;
export type Decision = keyof typeof decisions;
export type ReviewChange = {
  entryMethod?: "table" | "inspection" | "database";
  row: number;
  queryKey: string;
  database: string;
  targetKey?: string;
  decision: Decision;
  preferred: boolean;
  note: string;
  analyst: string;
};
export type ReviewRequest = {
  action: "review";
  id: string;
  revision: number;
  change: ReviewChange;
};
export type ReviewEvent = ReviewChange & {
  number: number;
  at: string;
  version: string;
  inputId: string;
  query: string;
  source: string;
  target?: string;
  rank?: number;
  assessment: string;
  previous: Decision;
  previousNote: string;
  preferredBefore?: string;
  preferredAfter?: string;
  preferredTargetKey?: string;
  settings: SimilarSettings;
  shared?: number;
  queryTotal?: number;
  targetTotal?: number;
};
export function reviewMethod(e: ReviewEvent) {
  return e.entryMethod === "table"
    ? "Candidate table"
    : e.targetKey === undefined
      ? "Database decision"
      : "Inspection";
}
export type ReviewScope = {
  query: BatchQuery;
  database: string;
  hits: BatchHit[];
  accepted: BatchHit[];
  preferred?: BatchHit;
  pairs: Map<string, ReviewEvent>;
  conclusion?: ReviewEvent;
  history: ReviewEvent[];
  status: "Needs reconciliation" | "Accepted" | "No acceptable counterpart";
  flagged: number;
};
export const scopeKey = (q: BatchQuery, db: string) =>
  JSON.stringify([q.row, q.protein.key, db]);
export function indexReviews(project: BatchProject) {
  const scopes = new Map<string, ReviewScope>();
  for (const query of project.queries) {
    for (const { label: database } of project.preview.databases) {
      scopes.set(scopeKey(query, database), {
        query,
        database,
        hits: query.hits.filter((h) => h.target.database === database),
        accepted: [],
        pairs: new Map(),
        history: [],
        status: "Needs reconciliation",
        flagged: 0,
      });
    }
  }
  for (const event of project.reviewHistory ?? []) {
    const scope = scopes.get(
      JSON.stringify([event.row, event.queryKey, event.database]),
    );
    if (!scope) throw new Error("Review history does not match this project.");
    scope.history.push(event);
    if (event.targetKey !== undefined) scope.pairs.set(event.targetKey, event);
    else scope.conclusion = event;
  }
  for (const scope of scopes.values()) {
    scope.accepted = scope.hits.filter(
      (h) => scope.pairs.get(h.target.key)?.decision === "accepted",
    );
    const preferred = scope.history.at(-1)?.preferredTargetKey;
    scope.preferred = scope.accepted.find((h) => h.target.key === preferred);
    scope.flagged = [...scope.pairs.values()].filter(
      (e) => e.decision === "pending",
    ).length;
    if (scope.conclusion?.decision === "none")
      scope.status = "No acceptable counterpart";
    else if (scope.accepted.length && !scope.flagged) scope.status = "Accepted";
  }
  return scopes;
}
export function createReviewEvent(
  project: BatchProject,
  request: ReviewRequest,
  version: string,
): ReviewEvent {
  const history = project.reviewHistory ?? [];
  if (request.id !== project.id || request.revision !== history.length)
    throw new Error(
      "This project changed. Reopen it before saving another review.",
    );
  const c = request.change;
  const scope = indexReviews(project).get(
    JSON.stringify([c.row, c.queryKey, c.database]),
  );
  if (
    !scope ||
    typeof c.note !== "string" ||
    typeof c.analyst !== "string" ||
    typeof c.preferred !== "boolean"
  )
    throw new Error("Invalid review.");
  const { query, accepted, preferred, hits } = scope;
  const hit = hits.find((h) => h.target.key === c.targetKey);
  const prior = hit ? scope.pairs.get(hit.target.key) : scope.conclusion;
  if (c.targetKey !== undefined) {
    if (!hit || !Object.hasOwn(pairDecisions, c.decision))
      throw new Error("Select a valid candidate and decision.");
    if (
      scope.conclusion?.decision === "none" &&
      (c.decision === "accepted" || c.decision === "pending")
    )
      throw new Error(
        "Reopen this database decision before accepting or flagging a candidate.",
      );
  } else {
    if (!Object.hasOwn(databaseDecisions, c.decision))
      throw new Error("Invalid database decision.");
    if (c.decision === "none" && (accepted.length || scope.flagged))
      throw new Error(
        "Review accepted or flagged candidates before concluding no acceptable counterpart.",
      );
  }
  if (c.preferred && c.decision !== "accepted")
    throw new Error("Only an accepted equivalent can be preferred.");
  const before = preferred?.target.accession;
  const nextPreferred = c.preferred
    ? hit
    : preferred === hit
      ? undefined
      : preferred;
  if (
    prior?.decision === c.decision &&
    prior.note === c.note &&
    preferred === nextPreferred &&
    prior.analyst === c.analyst.trim()
  )
    throw new Error("No changes to save.");
  return {
    entryMethod: hit
      ? c.entryMethod === "table"
        ? "table"
        : "inspection"
      : "database",
    row: c.row,
    queryKey: c.queryKey,
    database: c.database,
    targetKey: c.targetKey,
    decision: c.decision,
    preferred: c.preferred,
    note: c.note,
    analyst: c.analyst.trim(),
    number: history.length + 1,
    at: new Date().toISOString(),
    version,
    inputId: project.preview.rows[query.row].input.id,
    query: query.protein.accession,
    source: query.protein.database,
    target: hit?.target.accession,
    rank: hit?.rank,
    assessment: hit
      ? matchType(query.protein, hit)
      : hits.length
        ? hits.length + " retained candidates"
        : "No BLAST hits",
    previous: prior?.decision ?? (hit ? "unreviewed" : "open"),
    previousNote: prior?.note ?? "",
    preferredBefore: before,
    preferredAfter: nextPreferred?.target.accession,
    preferredTargetKey: nextPreferred?.target.key,
    settings: { ...project.settings },
    shared: hit?.shared,
    queryTotal: hit?.queryTotal,
    targetTotal: hit?.targetTotal,
  };
}
