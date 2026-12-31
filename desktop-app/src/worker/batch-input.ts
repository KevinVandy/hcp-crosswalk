import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { parseCsv } from "./skyline-csv";
import { parseFasta, sha256, type FastaProtein } from "./proteinpilot";
import type {
  BatchInput,
  BatchPreview,
  BatchSetup,
  BatchProtein,
  ProteinInfo,
  Resolution,
} from "../shared/batch";

export function readProteinList(text: string): BatchInput[] {
  const [header, ...records] = parseCsv(text.replace(/^\uFEFF/, ""), true);
  const columns = header?.map((v) => v.trim()) ?? [];
  const names = columns.map((v) => v.toLowerCase());
  if (
    !names.some((v) =>
      [
        "protein accession",
        "accession",
        "protein name",
        "protein sequence",
        "sequence",
        "gene name",
      ].includes(v),
    )
  )
    throw new Error(
      "Provide a CSV with Protein Accession, Protein Name, Gene Name or Protein Sequence.",
    );
  if (new Set(names).size !== names.length)
    throw new Error("Column names must be unique.");
  const inputs: BatchInput[] = [];
  records.forEach((values, index) => {
    if (!values.some((v) => v.trim())) return;
    if (values.length > names.length)
      throw new Error(
        "Extra CSV fields on record " +
          (index + 2) +
          ". Enclose names containing commas in quotes.",
      );
    const get = (name: string) => values[names.indexOf(name)]?.trim() ?? "";
    inputs.push({
      row: inputs.length,
      id: get("input id") || String(index + 1),
      accession: get("protein accession") || get("accession"),
      name: get("protein name"),
      gene: get("gene name"),
      source: get("source database"),
      sequence: (get("protein sequence") || get("sequence"))
        .replace(/\s/g, "")
        .toUpperCase()
        .replace(/\*$/, ""),
      original: Object.fromEntries(
        columns.map((key, i) => [key, values[i] ?? ""]),
      ),
    });
  });
  if (!inputs.length) throw new Error("No input records were found.");
  return inputs;
}
export function describeProtein(
  p: FastaProtein,
  database: string,
  key: string,
): BatchProtein {
  const tag = (field: string) =>
    p.header
      .match(new RegExp("\\s" + field + "=(.+?)(?=\\s[A-Z]{2}=|$)"))?.[1]
      ?.trim() ?? "";
  const organism = tag("OS") || p.description.match(/\[([^\]]+)\]$/)?.[1] || "";
  return {
    key,
    database,
    header: p.header,
    accession: p.accession,
    identifier: p.identifier,
    name: p.name
      .replace(/\s+(?:OX|GN|PE|SV)=.*$/, "")
      .replace(/\s+\[[^\]]+\]$/, ""),
    db: p.header.match(/^(sp|tr)\|/)?.[1] ?? "",
    gene: tag("GN"),
    taxonomy: tag("OX"),
    organism,
    existence: tag("PE"),
    version: tag("SV"),
    length: p.sequence.length,
    sequence: p.sequence,
  };
}
function info({ sequence: _, ...fields }: BatchProtein): ProteinInfo {
  return fields;
}
const normalize = (v: string) =>
  v
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
export function resolveInputs(
  inputs: BatchInput[],
  databases: BatchProtein[][],
  labels: string[],
) {
  const byKey = new Map<string, BatchProtein>();
  const accessionIndex = new Map<string, BatchProtein[]>();
  for (const db of databases)
    for (const protein of db) {
      byKey.set(protein.key, protein);
      const key = protein.accession.toUpperCase();
      const entries = accessionIndex.get(key) ?? [];
      entries.push(protein);
      accessionIndex.set(key, entries);
    }
  const rows = inputs.map((input): Resolution => {
    const result = (
      reason: string,
      choices: BatchProtein[] = [],
      selected: string[] = [],
    ) => ({ input, candidates: choices.map(info), selected, reason });
    if (input.sequence) {
      if (!/^[A-Z]+$/.test(input.sequence)) return result("Invalid sequence");
      const accession = input.accession || input.id;
      const key = "csv:" + input.row;
      const record = describeProtein(
        {
          accession,
          identifier: accession,
          name: input.name,
          preferredName: input.gene,
          sequence: input.sequence,
          description: input.name,
          header: [accession, input.name].filter(Boolean).join(" "),
        },
        "CSV",
        key,
      );
      record.gene = input.gene;
      byKey.set(key, record);
      return result("Supplied sequence", [record], [key]);
    }
    const source = normalize(input.source);
    const sourceIndex = labels.findIndex((label, i) =>
      [
        normalize(label),
        i ? "b" : "a",
        i ? "database b" : "database a",
      ].includes(source),
    );
    if (source && sourceIndex < 0) return result("Unknown source database");
    const accession = /^(missing|n\/a|na|-)$/i.test(input.accession)
      ? ""
      : input.accession;
    const indexed = accessionIndex.get(accession.toUpperCase()) ?? [];
    const choices = accession
      ? indexed.filter((p) => !source || p.database === labels[sourceIndex])
      : input.name || input.gene
        ? databases.flatMap((db, i) =>
            source && i !== sourceIndex
              ? []
              : db.filter(
                  (p) =>
                    (!input.name ||
                      p.name
                        .toLowerCase()
                        .includes(input.name.toLowerCase())) &&
                    (!input.gene ||
                      p.gene.toLowerCase() === input.gene.toLowerCase()),
                ),
          )
        : [];
    if (!choices.length)
      return result(
        accession || input.name || input.gene
          ? "Not found"
          : "Missing accession or name",
      );
    const [first] = choices;
    if (
      !accession &&
      (choices.length > 1 ||
        (input.name && input.name.toLowerCase() !== first.name.toLowerCase()))
    )
      return result("Confirm name match", choices);
    if (choices.some((p) => p.sequence !== first.sequence))
      return result("Different sequences", choices);
    return result(
      choices.length === 1 ? "Ready" : "Identical across databases",
      choices,
      [first.key],
    );
  });
  return { rows, byKey };
}

export async function prepareBatch(
  setup: BatchSetup,
  progress: (text: string) => void,
) {
  const csv = await readFile(setup.csv);
  const inputs = readProteinList(csv.toString("utf8"));
  const labels = setup.sources.map((s) => s.label.trim());
  if (
    !labels.length ||
    labels.length > 2 ||
    labels.some((v) => !v) ||
    new Set(labels.map(normalize)).size !== labels.length
  )
    throw new Error("Provide a distinct nickname for each database.");
  const databases: BatchProtein[][] = [];
  const preview: BatchPreview = {
    csv: basename(setup.csv),
    csvHash: sha256(csv),
    databases: [],
    warnings: [],
    rows: [],
  };
  for (const [index, source] of setup.sources.entries()) {
    const label = labels[index];
    progress("Reading " + label + "…");
    const bytes = await readFile(source.path);
    const parsed = parseFasta(bytes);
    if (!parsed.proteins.size)
      throw new Error("No usable proteins in " + label);
    preview.warnings.push(...parsed.warnings.map((w) => label + " · " + w));
    preview.databases.push({
      label,
      file: basename(source.path),
      hash: sha256(bytes),
      count: parsed.proteins.size,
    });
    databases.push(
      Array.from(parsed.proteins.values(), (p, i) =>
        describeProtein(p, label, index + ":" + i),
      ),
    );
  }
  progress("Matching input rows to FASTA records…");
  const { rows, byKey } = resolveInputs(inputs, databases, labels);
  preview.rows = rows;
  return { preview, byKey, databases };
}
