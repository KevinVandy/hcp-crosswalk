import type { ComparisonProject } from "./domain";

export const defaultDatabaseLabels = { old: "Old", new: "New" } as const;

export function cleanDatabaseLabel(value: string, fallback: string) {
  const cleaned = value.replace(/\s+/g, " ").trim().slice(0, 32);
  return cleaned || fallback;
}

export function suggestDatabaseLabel(fileName: string, fallback: string) {
  const base = fileName.replace(/\.(?:fasta|faa|fa|csv|txt|tsv|xlsx)$/i, "");
  const readable = base
    .replace(/[_-]+/g, " ")
    .replace(
      /\b(?:all sequences|reference proteome|peptide summary|filtered)\b/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
  const source = readable.match(/\b(uniprot|ncbi|mascot)\b/i)?.[1];
  const generation = readable.match(/\b(old|new|updated|legacy)\b/i)?.[1];
  const proteome = readable.match(/\bUP\d+\b/i)?.[0];
  if (source && (generation || proteome)) {
    const sourceLabel =
      source.toLowerCase() === "uniprot"
        ? "UniProt"
        : source.toLowerCase() === "ncbi"
          ? "NCBI"
          : source;
    return cleanDatabaseLabel(
      [sourceLabel, generation, proteome]
        .filter(Boolean)
        .map((part) =>
          /^(old|new|updated|legacy)$/i.test(part!)
            ? part![0].toUpperCase() + part!.slice(1).toLowerCase()
            : part,
        )
        .join(" "),
      fallback,
    );
  }
  return cleanDatabaseLabel(readable, fallback);
}

export function projectDatabaseLabels(
  project?: Pick<ComparisonProject, "databaseLabels">,
) {
  return {
    old: cleanDatabaseLabel(project?.databaseLabels?.old ?? "", "Old"),
    new: cleanDatabaseLabel(project?.databaseLabels?.new ?? "", "New"),
  };
}
