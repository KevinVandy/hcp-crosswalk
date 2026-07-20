export type SimilarityBucket =
  | "exact"
  | "95-to-100"
  | "90-to-95"
  | "80-to-90"
  | "50-to-80"
  | "under-50"
  | "no-score";

export const similarityBucketOrder: SimilarityBucket[] = [
  "exact",
  "95-to-100",
  "90-to-95",
  "80-to-90",
  "50-to-80",
  "under-50",
  "no-score",
];

export const similarityBucketLabels: Record<SimilarityBucket, string> = {
  exact: "100%",
  "95-to-100": "95–<100%",
  "90-to-95": "90–<95%",
  "80-to-90": "80–<90%",
  "50-to-80": "50–<80%",
  "under-50": "Below 50%",
  "no-score": "No score",
};

export function getSimilarityBucket(value: unknown): SimilarityBucket {
  if (typeof value !== "number" || !Number.isFinite(value)) return "no-score";
  if (value >= 100) return "exact";
  if (value >= 95) return "95-to-100";
  if (value >= 90) return "90-to-95";
  if (value >= 80) return "80-to-90";
  if (value >= 50) return "50-to-80";
  return "under-50";
}
