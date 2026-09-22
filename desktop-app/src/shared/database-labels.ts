import type { ComparisonProject } from "./domain";

export const defaultDatabaseLabels = { old: "Old", new: "New" } as const;
export const newComparisonDatabaseLabels = {
  old: "Database A",
  new: "Database B",
} as const;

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
  const source = readable.match(/\b(uniprot|ncbi|refseq|ensembl)\b/i)?.[1];
  const generation = readable.match(/\b(old|new|updated|legacy)\b/i)?.[1];
  const proteome = readable.match(/\bUP\d+\b/i)?.[0];
  const species = readable.match(
    /\b(cho|cricetulus griseus|mouse|mus musculus|rat|rattus norvegicus|human|homo sapiens)\b/i,
  )?.[1];
  const release = readable.match(/\b20\d{2}(?:[ ._-]\d{1,2})?\b/)?.[0];
  if (source) {
    const sourceLabel =
      source.toLowerCase() === "uniprot"
        ? "UniProt"
        : source.toLowerCase() === "ncbi"
          ? "NCBI"
          : source.toLowerCase() === "refseq"
            ? "RefSeq"
            : source[0].toUpperCase() + source.slice(1).toLowerCase();
    const speciesLabel = species
      ? /^(cho|cricetulus griseus)$/i.test(species)
        ? "CHO"
        : /^(mouse|mus musculus)$/i.test(species)
          ? "Mouse"
          : /^(rat|rattus norvegicus)$/i.test(species)
            ? "Rat"
            : "Human"
      : undefined;
    return cleanDatabaseLabel(
      [sourceLabel, generation, speciesLabel, proteome, release]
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

export function databaseRoleLabel(side: "old" | "new") {
  return side === "old" ? "Database A" : "Database B";
}

export function projectDatabaseLabels(
  project?: Pick<ComparisonProject, "databaseLabels">,
) {
  return {
    old: cleanDatabaseLabel(project?.databaseLabels?.old ?? "", "Old"),
    new: cleanDatabaseLabel(project?.databaseLabels?.new ?? "", "New"),
  };
}
