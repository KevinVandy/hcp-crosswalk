import type { FastaExplorerEntry, FastaExplorerSession } from "./ipc";
import {
  compareTheoreticalTrypsinDigests,
  type TrypticDigestSettings,
} from "./theoretical-digest";

export const similarDefaults = {
  minimumLength: 5,
  maximumLength: 30,
  maximumMissedCleavages: 0,
  cleaveBeforeProline: false,
  countOccurrences: false,
};
export type SimilarSettings = typeof similarDefaults;

export function sharedTrypticPeptides(
  query: string,
  hit: string,
  settings: TrypticDigestSettings,
) {
  return compareTheoreticalTrypsinDigests(query, hit, settings).rows.filter(
    (row) => row.status === "shared",
  );
}

export type ResultRow = FastaExplorerEntry & {
  rank?: number;
  shared?: ReturnType<typeof sharedTrypticPeptides>;
  count?: number;
};

export function similarRows(
  query: string,
  hits: FastaExplorerEntry[],
  sequences: string[],
  settings: SimilarSettings,
): ResultRow[] {
  return hits.map((hit, index) => {
    const shared = sharedTrypticPeptides(query, sequences[index], settings);
    return {
      ...hit,
      rank: index + 1,
      shared,
      count: settings.countOccurrences
        ? shared.reduce(
            (sum, row) =>
              sum +
              Math.min(row.leftPositions.length, row.rightPositions.length),
            0,
          )
        : shared.length,
    };
  });
}

export type NumericField = "length" | "identity" | "queryCoverage" | "count";
export type ResultField = "accession" | "name" | "database" | NumericField;
export type ResultView = {
  filters?: Partial<
    Record<
      | "accession"
      | "name"
      | "database"
      | `${NumericField}Min`
      | `${NumericField}Max`,
      string
    >
  >;
  sort?: { field: ResultField; descending: boolean };
};

const numericFields: NumericField[] = [
  "length",
  "identity",
  "queryCoverage",
  "count",
];

export function applyResultView<T extends ResultRow>(
  rows: T[],
  labels: FastaExplorerSession["labels"],
  view: ResultView = {},
): T[] {
  const { filters = {}, sort } = view;
  const accession = filters.accession?.trim().toLowerCase();
  const name = filters.name?.trim().toLowerCase();
  const ranges = numericFields.flatMap((field) => {
    const min = filters[`${field}Min`];
    const max = filters[`${field}Max`];
    return min || max
      ? [
          {
            field,
            min: min ? Number(min) : -Infinity,
            max: max ? Number(max) : Infinity,
          },
        ]
      : [];
  });
  const value = (row: T, field: ResultField) => {
    switch (field) {
      case "database":
        return labels[row.side];
      case "name":
        return row.name || row.identifier;
      case "identity":
      case "queryCoverage":
        return row.similarity?.[field] ?? NaN;
      default:
        return row[field] ?? NaN;
    }
  };
  const matches = rows.filter((row) => {
    if (filters.database && filters.database !== row.side) return false;
    if (accession && !row.accession.toLowerCase().includes(accession))
      return false;
    if (name && !(row.name || row.identifier).toLowerCase().includes(name))
      return false;
    return ranges.every(({ field, min, max }) => {
      const n = Number(value(row, field));
      // Match percentage bounds to the precision visible in the table.
      const shown =
        field === "identity" || field === "queryCoverage"
          ? Number(n.toFixed(1))
          : n;
      return shown >= min && shown <= max;
    });
  });
  if (sort)
    matches.sort((a, b) => {
      const left = value(a, sort.field);
      const right = value(b, sort.field);
      const order =
        typeof left === "number"
          ? left - Number(right)
          : left.localeCompare(String(right));
      return sort.descending ? -order : order;
    });
  return matches;
}
