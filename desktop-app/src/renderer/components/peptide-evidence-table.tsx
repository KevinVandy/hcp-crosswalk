import { Fragment } from "react";
import {
  createColumnHelper,
  createExpandedRowModel,
  createSortedRowModel,
  rowExpandingFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { Ban, ChevronDown, ChevronRight, ClipboardCopy } from "lucide-react";
import { toast } from "sonner";

import { HelpLabel } from "@/components/help-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  buildPeptideCrosswalk,
  normalizeComparisonSides,
} from "@/lib/comparison-view";
import type { PeptideCrosswalkRow } from "@/lib/comparison-view";
import type {
  ComparisonRow,
  PeptideEvidence,
  ProteinGroup,
} from "@/lib/domain";

function formatNumber(value: number) {
  return value.toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function tsvCell(value: string | number | undefined) {
  return String(value ?? "")
    .replaceAll("\t", " ")
    .replace(/\r?\n/g, " ");
}

function joinedEvidence(
  evidence: PeptideEvidence[],
  value: (peptide: PeptideEvidence) => string | number,
) {
  return evidence.map(value).join("; ");
}

export function buildPeptideEvidenceTsv(
  row: ComparisonRow,
  databaseLabels = { old: "Old", new: "New" },
) {
  const { oldProtein, newProtein } = normalizeComparisonSides(row);
  const data = buildPeptideCrosswalk(oldProtein, newProtein);
  const headers = [
    `${databaseLabels.old} Protein Accession(s)`,
    `${databaseLabels.new} Protein Accession(s)`,
    "Peptide",
    `${databaseLabels.old} Detected`,
    `${databaseLabels.old} Position(s)`,
    `${databaseLabels.old} Area(s)`,
    `${databaseLabels.old} Modified Sequence(s)`,
    `${databaseLabels.new} Detected`,
    `${databaseLabels.new} Position(s)`,
    `${databaseLabels.new} Area(s)`,
    `${databaseLabels.new} Modified Sequence(s)`,
  ];
  const rows = data.map((peptide) => [
    oldProtein?.accessions.join("; ") ?? "",
    newProtein?.accessions.join("; ") ?? "",
    peptide.sequence,
    peptide.oldEvidence.length ? "Yes" : "No",
    joinedEvidence(
      peptide.oldEvidence,
      (evidence) => `${evidence.start}-${evidence.end}`,
    ),
    joinedEvidence(peptide.oldEvidence, (evidence) => evidence.totalArea),
    joinedEvidence(
      peptide.oldEvidence,
      (evidence) => evidence.modifiedSequence,
    ),
    peptide.newEvidence.length ? "Yes" : "No",
    joinedEvidence(
      peptide.newEvidence,
      (evidence) => `${evidence.start}-${evidence.end}`,
    ),
    joinedEvidence(peptide.newEvidence, (evidence) => evidence.totalArea),
    joinedEvidence(
      peptide.newEvidence,
      (evidence) => evidence.modifiedSequence,
    ),
  ]);
  return [headers, ...rows]
    .map((values) => values.map((value) => tsvCell(value)).join("\t"))
    .join("\r\n");
}

function EvidenceList({
  evidence,
  field,
}: {
  evidence: PeptideEvidence[];
  field: "position" | "area";
}) {
  if (!evidence.length) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="space-y-0.5">
      {evidence.map((peptide) => (
        <div key={peptide.key} className="whitespace-nowrap tabular-nums">
          {field === "position"
            ? `${peptide.start}–${peptide.end}`
            : formatNumber(peptide.totalArea)}
        </div>
      ))}
    </div>
  );
}

const peptideFeatures = tableFeatures({
  rowSortingFeature,
  rowExpandingFeature,
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
  },
});

const peptideColumnHelper = createColumnHelper<
  typeof peptideFeatures,
  PeptideCrosswalkRow
>();

const peptideColumns = peptideColumnHelper.columns([
  peptideColumnHelper.accessor("sequence", {
    header: "Peptide",
    sortFn: "alphanumeric",
    cell: ({ row, getValue }) => (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="-mx-2 max-w-72 justify-start font-mono text-xs"
        aria-expanded={row.getIsExpanded()}
        onClick={() => row.toggleExpanded()}
      >
        {row.getIsExpanded() ? <ChevronDown /> : <ChevronRight />}
        <span className="truncate">{getValue()}</span>
      </Button>
    ),
  }),
  peptideColumnHelper.group({
    id: "oldSearch",
    header: "Old search",
    columns: peptideColumnHelper.columns([
      peptideColumnHelper.accessor((row) => row.oldEvidence.length > 0, {
        id: "oldDetected",
        header: "Detected",
        sortFn: "basic",
        sortDescFirst: true,
        cell: ({ getValue }) =>
          getValue() ? (
            <Badge className="border-emerald-600/20 bg-emerald-600/10 text-emerald-700 dark:text-emerald-300">
              Yes
            </Badge>
          ) : (
            <Badge variant="secondary">No</Badge>
          ),
      }),
      peptideColumnHelper.accessor((row) => row.oldEvidence[0]?.start, {
        id: "oldPosition",
        header: "Position",
        sortFn: "basic",
        sortUndefined: "last",
        cell: ({ row }) => (
          <EvidenceList evidence={row.original.oldEvidence} field="position" />
        ),
      }),
      peptideColumnHelper.accessor(
        (row) =>
          row.oldEvidence.length
            ? Math.max(...row.oldEvidence.map((peptide) => peptide.totalArea))
            : undefined,
        {
          id: "oldArea",
          header: "Area",
          sortFn: "basic",
          sortDescFirst: true,
          sortUndefined: "last",
          cell: ({ row }) => (
            <div className="text-right">
              <EvidenceList evidence={row.original.oldEvidence} field="area" />
            </div>
          ),
        },
      ),
    ]),
  }),
  peptideColumnHelper.group({
    id: "newSearch",
    header: "New search",
    columns: peptideColumnHelper.columns([
      peptideColumnHelper.accessor((row) => row.newEvidence.length > 0, {
        id: "newDetected",
        header: "Detected",
        sortFn: "basic",
        sortDescFirst: true,
        cell: ({ getValue }) =>
          getValue() ? (
            <Badge className="border-sky-600/20 bg-sky-600/10 text-sky-700 dark:text-sky-300">
              Yes
            </Badge>
          ) : (
            <Badge variant="secondary">No</Badge>
          ),
      }),
      peptideColumnHelper.accessor((row) => row.newEvidence[0]?.start, {
        id: "newPosition",
        header: "Position",
        sortFn: "basic",
        sortUndefined: "last",
        cell: ({ row }) => (
          <EvidenceList evidence={row.original.newEvidence} field="position" />
        ),
      }),
      peptideColumnHelper.accessor(
        (row) =>
          row.newEvidence.length
            ? Math.max(...row.newEvidence.map((peptide) => peptide.totalArea))
            : undefined,
        {
          id: "newArea",
          header: "Area",
          sortFn: "basic",
          sortDescFirst: true,
          sortUndefined: "last",
          cell: ({ row }) => (
            <div className="text-right">
              <EvidenceList evidence={row.original.newEvidence} field="area" />
            </div>
          ),
        },
      ),
    ]),
  }),
]);

const headerTooltips: Record<string, string> = {
  sequence:
    "The unmodified amino-acid sequence used to join evidence from the two searches. Expand a row to see the surrounding protein sequence and the modification notation reported by each search.",
  oldSearch:
    "These values come only from the Old database search result. They describe observed MS evidence assigned to the Old protein, not a sequence predicted by alignment.",
  newSearch:
    "These values come only from the New database search result. A blank value means that peptide was not identified for the New protein even if the same amino-acid sequence could occur in it.",
  oldDetected:
    "Yes means this peptide had an identified evidence row assigned to the Old protein. No does not prove the sequence is absent from the Old protein; it means it was not observed as peptide evidence in that search.",
  newDetected:
    "Yes means this peptide had an identified evidence row assigned to the New protein. This is experimental detection, not in-silico mapping to the protein sequence.",
  oldPosition:
    "The one-based start and end residue positions reported for the peptide in the Old protein. Multiple ranges remain listed separately because peptide uniqueness is defined using both sequence and position.",
  newPosition:
    "The one-based start and end residue positions reported for the peptide in the New protein. An em dash means no detected New evidence supplied a position.",
  oldArea:
    "The integrated MS1 area reported for each Old-search peptide occurrence. It is an abundance-related signal rather than an identification confidence score; repeated positions are not silently combined.",
  newArea:
    "The integrated MS1 area reported for each New-search peptide occurrence. Compare it within the same experiment and search context rather than treating it as an absolute concentration.",
};

function databaseAwareHeaderTooltip(
  id: string,
  labels: { old: string; new: string },
) {
  const side = id.startsWith("old")
    ? "old"
    : id.startsWith("new")
      ? "new"
      : undefined;
  if (!side) return headerTooltips[id];
  const label = labels[side];
  if (id.endsWith("Search"))
    return `These values come only from the ${label} search result and describe observed MS evidence assigned to that protein.`;
  if (id.endsWith("Detected"))
    return `Yes means this peptide had an identified evidence row assigned to the ${label} protein. This is experimental detection, not in-silico sequence mapping.`;
  if (id.endsWith("Position"))
    return `The one-based start and end residue positions reported for the peptide in the ${label} protein.`;
  if (id.endsWith("Area"))
    return `The integrated MS1 area reported for each ${label} peptide occurrence. It is an abundance-related signal rather than an absolute concentration.`;
  return headerTooltips[id];
}

function SequenceContext({
  label,
  tone,
  protein,
  evidence,
  onExcludeEvidence,
}: {
  label: string;
  tone: "old" | "new";
  protein?: ProteinGroup;
  evidence: PeptideEvidence[];
  onExcludeEvidence?: (peptide: PeptideEvidence) => void;
}) {
  if (!protein || !evidence.length) {
    return (
      <div className="rounded-lg border bg-muted/15 p-3">
        <p className="text-xs font-semibold">{label}</p>
        <p className="mt-2 text-xs text-muted-foreground">
          Not detected in this search.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-muted/15 p-3">
      <p className="text-xs font-semibold">{label}</p>
      <div className="mt-3 space-y-3">
        {evidence.map((peptide) => {
          const prefixStart = Math.max(0, peptide.start - 11);
          const prefix = protein.sequence.slice(prefixStart, peptide.start - 1);
          const observed = protein.sequence.slice(
            peptide.start - 1,
            peptide.end,
          );
          const suffix = protein.sequence.slice(peptide.end, peptide.end + 10);
          return (
            <div key={peptide.key}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.7rem] text-muted-foreground">
                  <span>
                    Position {peptide.start}–{peptide.end}
                  </span>
                  <span>Area {formatNumber(peptide.totalArea)}</span>
                </div>
                {onExcludeEvidence && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="text-destructive"
                    onClick={() => onExcludeEvidence(peptide)}
                  >
                    <Ban /> Exclude evidence
                  </Button>
                )}
              </div>
              <p className="mt-1 overflow-x-auto rounded-md bg-background px-2 py-1.5 font-mono text-xs whitespace-nowrap">
                <span className="text-muted-foreground">{prefix}</span>
                <mark
                  className={
                    tone === "old"
                      ? "rounded-sm bg-emerald-500/20 text-emerald-900 dark:text-emerald-100"
                      : "rounded-sm bg-sky-500/20 text-sky-900 dark:text-sky-100"
                  }
                >
                  {observed}
                </mark>
                <span className="text-muted-foreground">{suffix}</span>
              </p>
              {peptide.modifiedSequence !== peptide.sequence && (
                <p className="mt-1 break-all text-[10px] text-muted-foreground">
                  Modified sequence: {peptide.modifiedSequence}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PeptideEvidenceTable({
  row,
  onExcludeEvidence,
  databaseLabels = { old: "Old", new: "New" },
}: {
  row: ComparisonRow;
  onExcludeEvidence?: (
    side: "old" | "new",
    protein: ProteinGroup,
    peptide: PeptideEvidence,
  ) => void;
  databaseLabels?: { old: string; new: string };
}) {
  const { oldProtein, newProtein } = normalizeComparisonSides(row);
  const data = buildPeptideCrosswalk(oldProtein, newProtein);
  const table = useTable({
    features: peptideFeatures,
    columns: peptideColumns,
    data,
    initialState: {
      sorting: [{ id: "sequence", desc: false }],
      expanded: {},
    },
    getRowId: (peptide) => peptide.id,
    getRowCanExpand: () => true,
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-col justify-between gap-3 rounded-lg border bg-muted/20 px-3 py-2.5 sm:flex-row sm:items-center">
        <p className="text-xs leading-5 text-muted-foreground">
          <span className="font-medium text-foreground">
            {databaseLabels.old} is the reference protein; {databaseLabels.new}{" "}
            is the candidate record.
          </span>{" "}
          Detection, position, and area come from the corresponding MS search,
          not from in-silico sequence occurrence.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          disabled={!data.length}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                buildPeptideEvidenceTsv(row, databaseLabels),
              );
              toast.success("Peptide evidence table copied for Excel");
            } catch {
              toast.error("Peptide evidence table could not be copied");
            }
          }}
        >
          <ClipboardCopy /> Copy table for Excel
        </Button>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <Table className="min-w-[920px] select-text">
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    colSpan={header.colSpan}
                    className={
                      header.column.id.endsWith("Area") ? "text-right" : ""
                    }
                  >
                    {header.isPlaceholder ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!header.column.getCanSort()}
                        className="-mx-2 font-medium disabled:opacity-100"
                        onClick={() =>
                          header.column.getCanSort() &&
                          header.column.toggleSorting()
                        }
                      >
                        <HelpLabel
                          tooltip={
                            databaseAwareHeaderTooltip(
                              header.column.id,
                              databaseLabels,
                            ) ??
                            "This heading groups the fields reported for one database search."
                          }
                        >
                          {header.column.id === "oldSearch" ? (
                            databaseLabels.old
                          ) : header.column.id === "newSearch" ? (
                            databaseLabels.new
                          ) : (
                            <table.FlexRender header={header} />
                          )}
                        </HelpLabel>
                      </Button>
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((tableRow) => (
              <Fragment key={tableRow.id}>
                <TableRow key={tableRow.id}>
                  {tableRow.getAllCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className={
                        cell.column.id.endsWith("Area") ? "text-right" : ""
                      }
                    >
                      <table.FlexRender cell={cell} />
                    </TableCell>
                  ))}
                </TableRow>
                {tableRow.getIsExpanded() && (
                  <TableRow key={`${tableRow.id}-detail`}>
                    <TableCell
                      colSpan={tableRow.getAllCells().length}
                      className="bg-muted/10 p-4"
                    >
                      <div className="grid gap-3 lg:grid-cols-2">
                        <SequenceContext
                          label="Old sequence context"
                          tone="old"
                          protein={oldProtein}
                          evidence={tableRow.original.oldEvidence}
                          onExcludeEvidence={
                            oldProtein && onExcludeEvidence
                              ? (peptide) =>
                                  onExcludeEvidence("old", oldProtein, peptide)
                              : undefined
                          }
                        />
                        <SequenceContext
                          label="New sequence context"
                          tone="new"
                          protein={newProtein}
                          evidence={tableRow.original.newEvidence}
                          onExcludeEvidence={
                            newProtein && onExcludeEvidence
                              ? (peptide) =>
                                  onExcludeEvidence("new", newProtein, peptide)
                              : undefined
                          }
                        />
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
            {!data.length && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="h-24 text-center text-muted-foreground"
                >
                  Neither protein has retained detected peptide evidence.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
