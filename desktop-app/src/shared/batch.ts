import type { BlastHsp } from "./domain";
import type { SimilarSettings } from "./fasta-results";
import { theoreticalTrypsinDigest } from "./theoretical-digest";

export type BatchSource = { path: string; label: string };
export type BatchSetup = { csv: string; sources: BatchSource[] };
export type BatchInput = {
  row: number;
  id: string;
  accession: string;
  name: string;
  gene: string;
  source: string;
  sequence: string;
  original: Record<string, string>;
};
export type ProteinInfo = {
  key: string;
  database: string;
  accession: string;
  identifier: string;
  name: string;
  header: string;
  length: number;
  db: string;
  organism: string;
  taxonomy: string;
  gene: string;
  existence: string;
  version: string;
};
export type BatchProtein = ProteinInfo & { sequence: string };
export type Resolution = {
  input: BatchInput;
  candidates: ProteinInfo[];
  selected: string[];
  reason: string;
};
export type BatchDatabase = {
  label: string;
  file: string;
  hash: string;
  count: number;
};
export type BatchPreview = {
  csv: string;
  csvHash: string;
  databases: BatchDatabase[];
  rows: Resolution[];
  warnings: string[];
};
export type BatchRequest =
  | import("./batch-review").ReviewRequest
  | { action: "preview"; setup: BatchSetup }
  | {
      action: "run";
      setup: BatchSetup;
      hashes: string[];
      selections: string[][];
      title: string;
      limit: number;
      settings: SimilarSettings;
    }
  | { action: "load"; id: string }
  | { action: "digest"; id: string; settings: SimilarSettings };
export type BatchHit = {
  target: BatchProtein;
  rank: number;
  hsps: BlastHsp[];
  queryCoverage: number;
  targetCoverage: number;
  shared: number;
  queryTotal: number;
  targetTotal: number;
};
export type BatchQuery = {
  row: number;
  protein: BatchProtein;
  hits: BatchHit[];
};
export type BatchSummary = {
  id: string;
  title: string;
  created: string;
  count: number;
};
export type BatchProject = BatchSummary & {
  kind: "theoretical";
  version: 1;
  appVersion: string;
  blastVersion: string;
  preview: BatchPreview;
  limit: number;
  settings: SimilarSettings;
  queries: BatchQuery[];
  reviewHistory?: import("./batch-review").ReviewEvent[];
};
export type BatchResult = BatchProject | BatchPreview;

export function validateDigest(s: SimilarSettings) {
  if (
    !Number.isSafeInteger(s.minimumLength) ||
    s.minimumLength < 1 ||
    !Number.isSafeInteger(s.maximumLength) ||
    s.maximumLength < s.minimumLength ||
    ![0, 1, 2].includes(s.maximumMissedCleavages)
  )
    throw new Error("Check peptide length limits and missed cleavages.");
}

// Each distinct sequence is digested once per settings change. No experimental evidence is used.
export function calculateDigests(
  queries: BatchQuery[],
  settings: SimilarSettings,
) {
  validateDigest(settings);
  const cache = new Map<
    string,
    { counts: Map<string, number>; total: number }
  >();
  function digest(sequence: string) {
    const found = cache.get(sequence);
    if (found) return found;
    const counts = new Map<string, number>();
    let total = 0;
    for (const peptide of theoreticalTrypsinDigest(sequence, settings)) {
      const previous = counts.get(peptide.sequence) ?? 0;
      if (!previous || settings.countOccurrences) {
        counts.set(peptide.sequence, previous + 1);
        total++;
      }
    }
    const result = { counts, total };
    cache.set(sequence, result);
    return result;
  }
  for (const query of queries) {
    const a = digest(query.protein.sequence);
    for (const hit of query.hits) {
      const b = digest(hit.target.sequence);
      let shared = 0;
      for (const [sequence, count] of a.counts)
        shared += Math.min(count, b.counts.get(sequence) ?? 0);
      hit.shared = shared;
      hit.queryTotal = a.total;
      hit.targetTotal = b.total;
    }
  }
}

export function matchType(query: BatchProtein, hit: BatchHit) {
  if (query.sequence === hit.target.sequence)
    return query.accession === hit.target.accession
      ? "Identical · same accession"
      : "Identical · different accession";
  return query.accession === hit.target.accession
    ? "Same accession · changed sequence"
    : "Sequence-related";
}
export const existenceLabels: Record<string, string> = {
  "1": "Protein level",
  "2": "Transcript level",
  "3": "Homology",
  "4": "Predicted",
  "5": "Uncertain",
};
