import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import {
  aggregationFn_max,
  columnFacetingFeature,
  columnFilteringFeature,
  columnGroupingFeature,
  columnPinningFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  constructAggregationFn,
  constructFilterFn,
  createColumnHelper,
  createExpandedRowModel,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createGroupedRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_arrHas,
  globalFilteringFeature,
  metaHelper,
  rowAggregationFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type {
  Column,
  ReactTable,
  Row,
  TableFeatures,
} from "@tanstack/react-table";
import { rankItem } from "@tanstack/match-sorter-utils";
import type { RankingInfo } from "@tanstack/match-sorter-utils";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  ChevronsUpDown,
  Columns3,
  Copy,
  FileDown,
  Filter,
  Group,
  Maximize2,
  LoaderCircle,
  PanelLeft,
  PanelRight,
  PinOff,
  Plus,
  Search,
  StickyNote,
  X,
} from "lucide-react";

import { ClassificationBadge } from "@/components/classification-badge";
import { FullSequenceDialog } from "@/components/full-sequence-dialog";
import { HelpLabel, InfoTooltip } from "@/components/help-tooltip";
import { TruncatedText } from "@/components/truncated-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  assessmentLabels,
  assessmentOrder,
  buildNormalizedAlignment,
  compareAssessmentRank,
  compareBestCandidate,
  getNewProteinGroupKey,
  getOldProteinGroupKey,
  normalizeComparisonSides,
} from "@/lib/comparison-view";
import {
  getSimilarityBucket,
  similarityBucketLabels,
  similarityBucketOrder,
} from "@/lib/similarity-buckets";
import { cn } from "@/lib/utils";
import { reviewStatusLabels } from "@/lib/domain";
import type {
  ComparisonProject,
  ComparisonRow,
  ProteinReconciliationOutcome,
} from "@/lib/domain";
import type { ReviewStatus } from "@/lib/domain";
import type { TableExportFormat } from "@shared/ipc";
import { projectDatabaseLabels } from "@shared/database-labels";
import { initializeProjectReconciliation } from "@shared/reconciliation";
import type { SimilarityBucket } from "@/lib/similarity-buckets";

const similarityBucketFilter = constructFilterFn({
  resolveDataValue: getSimilarityBucket,
  filter: (bucket, selectedBuckets: ReadonlyArray<SimilarityBucket>) =>
    selectedBuckets.includes(bucket),
  autoRemove: (selectedBuckets: ReadonlyArray<SimilarityBucket>) =>
    selectedBuckets.length === 0,
});

type ComparisonTableRow = ComparisonRow & {
  proteinOutcomeFacet?: ProteinReconciliationOutcome[];
};

const proteinOutcomeFilter = constructFilterFn({
  resolveDataValue: (value: unknown) =>
    Array.isArray(value) ? (value as ProteinReconciliationOutcome[]) : [],
  filter: (
    outcomes: ProteinReconciliationOutcome[],
    selected: ReadonlyArray<ProteinReconciliationOutcome>,
  ) => selected.some((outcome) => outcomes.includes(outcome)),
  autoRemove: (selected: ReadonlyArray<ProteinReconciliationOutcome>) =>
    selected.length === 0,
});

const proteinOutcomeOrder: ProteinReconciliationOutcome[] = [
  "needs-reconciliation",
  "equivalent",
  "unique",
];

const proteinOutcomeLabels: Record<ProteinReconciliationOutcome, string> = {
  "needs-reconciliation": "Needs reconciliation",
  equivalent: "Equivalent",
  unique: "Unique",
};

type SharedPeptideOperator = "equal" | "greater-than";
type SharedPeptideFilterValue = {
  operator: SharedPeptideOperator;
  value: number;
};

function normalizeSharedPeptideFilter(
  value: unknown,
): SharedPeptideFilterValue | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return { operator: "greater-than", value: Math.max(0, Math.trunc(value)) };
  }
  if (!value || typeof value !== "object") return undefined;
  const candidate = value as Partial<SharedPeptideFilterValue>;
  if (
    (candidate.operator !== "equal" && candidate.operator !== "greater-than") ||
    typeof candidate.value !== "number" ||
    !Number.isFinite(candidate.value)
  ) {
    return undefined;
  }
  return {
    operator: candidate.operator,
    value: Math.max(0, Math.trunc(candidate.value)),
  };
}

const minimumSharedPeptideFilter = constructFilterFn({
  resolveFilterValue: normalizeSharedPeptideFilter,
  filter: (_value, filter, row) => {
    if (!filter) return true;
    const count = (row.original as ComparisonRow).peptideMetrics
      .sharedDetectedCount;
    return filter.operator === "equal"
      ? count === filter.value
      : count > filter.value;
  },
  autoRemove: (value) => !normalizeSharedPeptideFilter(value),
});

interface ProteinSearchFilterMeta {
  itemRank?: RankingInfo;
}

type ProteinSearchFeatures = TableFeatures & {
  filterMeta: ProteinSearchFilterMeta;
};

const proteinSearchFilters = {
  contains: constructFilterFn({
    resolveFilterValue: (value) =>
      String(value ?? "")
        .trim()
        .toLowerCase(),
    filter: (_value, query: string, row) => {
      const comparison = row.original as ComparisonRow;
      const { oldProtein, newProtein } = normalizeComparisonSides(comparison);
      return [
        assessmentLabels[comparison.classification],
        oldProtein?.accessions.join(" ") ?? "",
        oldProtein?.descriptions.join(" ") ?? "",
        oldProtein?.preferredNames.join(" ") ?? "",
        newProtein?.accessions.join(" ") ?? "",
        newProtein?.descriptions.join(" ") ?? "",
        newProtein?.preferredNames.join(" ") ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    },
    autoRemove: (value) => String(value ?? "").trim() === "",
  }),
  fuzzy: constructFilterFn<ProteinSearchFeatures, ComparisonRow>({
    resolveFilterValue: (value) => String(value ?? "").trim(),
    filter: (_value, query: string, row, _columnId, addMeta) => {
      const comparison = row.original as ComparisonRow;
      const { oldProtein, newProtein } = normalizeComparisonSides(comparison);
      const itemRank = rankItem(
        [
          assessmentLabels[comparison.classification],
          oldProtein?.accessions.join(" ") ?? "",
          oldProtein?.descriptions.join(" ") ?? "",
          oldProtein?.preferredNames.join(" ") ?? "",
          newProtein?.accessions.join(" ") ?? "",
          newProtein?.descriptions.join(" ") ?? "",
          newProtein?.preferredNames.join(" ") ?? "",
        ].join(" "),
        query,
      );
      addMeta?.({ itemRank });
      return itemRank.passed;
    },
    autoRemove: (value) => String(value ?? "").trim() === "",
  }),
};

const bestAssessmentAggregation = constructAggregationFn({
  aggregate: ({ rows }) =>
    rows
      .map((row) => row.original as ComparisonRow)
      .sort(compareBestCandidate)[0]?.classification,
});

const bestCandidatePeptideAggregation = constructAggregationFn({
  aggregate: ({ rows }) =>
    rows
      .map((row) => row.original as ComparisonRow)
      .sort(compareBestCandidate)[0]?.peptideMetrics.sharedContainmentPercent,
});

const comparisonFeatures = tableFeatures({
  columnSizingFeature,
  columnVisibilityFeature,
  columnPinningFeature,
  columnFacetingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowAggregationFeature,
  columnGroupingFeature,
  rowSortingFeature,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  filteredRowModel: createFilteredRowModel(),
  filterMeta: metaHelper<ProteinSearchFilterMeta>(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  groupedRowModel: createGroupedRowModel(),
  sortedRowModel: createSortedRowModel(),
  expandedRowModel: createExpandedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  aggregationFns: {
    bestAssessment: bestAssessmentAggregation,
    bestCandidatePeptide: bestCandidatePeptideAggregation,
    max: aggregationFn_max,
  },
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
  },
});

const columnHelper = createColumnHelper<
  typeof comparisonFeatures,
  ComparisonRow
>();

const reconciliationQueueOrder = [
  "evidence-changed",
  "exact",
  "automatic-unique",
  "needs-reconciliation",
  "provisional-equivalent",
  "completed",
] as const;

type ReconciliationQueue = (typeof reconciliationQueueOrder)[number];

const reconciliationQueueLabels: Record<ReconciliationQueue, string> = {
  "evidence-changed": "Evidence changed — reconfirm",
  exact: "Exact matches",
  "automatic-unique": "Automatic unique (0 shared)",
  "needs-reconciliation": "Needs reconciliation (1 shared)",
  "provisional-equivalent": "Provisional equivalent (2+ shared)",
  completed: "Analyst completed",
};

function reconciliationQueue(row: ComparisonRow): ReconciliationQueue {
  if (row.reconciliation?.requiresReconfirmation) return "evidence-changed";
  if (row.reconciliation?.confirmed) return "completed";
  if (row.exact) return "exact";
  if (!row.oldProtein || !row.newProtein) return "automatic-unique";
  if (row.peptideMetrics.sharedDetectedCount === 0) return "automatic-unique";
  if (
    row.peptideMetrics.sharedDetectedCount === 1 ||
    row.reconciliation?.current === "needs-reconciliation"
  ) {
    return "needs-reconciliation";
  }
  if (
    !row.reconciliation ||
    row.reconciliation.current === "accepted-equivalent"
  ) {
    return "provisional-equivalent";
  }
  return "completed";
}

const columns = columnHelper.columns([
  columnHelper.display({
    id: "pairNumber",
    header: "#",
    size: 64,
    minSize: 64,
    enableSorting: false,
    enableGrouping: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    enableHiding: false,
  }),
  columnHelper.display({
    id: "reportSelection",
    header: "",
    size: 70,
    minSize: 70,
    enableSorting: false,
    enableGrouping: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
  }),
  columnHelper.accessor("classification", {
    header: "Assessment",
    filterFn: filterFn_arrHas,
    sortFn: (left, right, columnId) =>
      compareAssessmentRank(left.getValue(columnId), right.getValue(columnId)),
    aggregationFn: "bestAssessment",
    getUniqueValues: (row) => [row.classification],
    getGroupingValue: (row) => row.classification,
    enableGlobalFilter: true,
  }),
  columnHelper.accessor("reviewStatus", {
    id: "decision",
    header: "Decision",
    sortFn: "alphanumeric",
    enableGrouping: false,
    filterFn: filterFn_arrHas,
    getUniqueValues: (row) => [row.reviewStatus],
    enableGlobalFilter: false,
  }),
  columnHelper.accessor(reconciliationQueue, {
    id: "reconciliationQueue",
    header: "Reconciliation queue",
    filterFn: filterFn_arrHas,
    getUniqueValues: (row) => [reconciliationQueue(row)],
    enableSorting: false,
    enableGrouping: false,
    enableGlobalFilter: false,
    enableHiding: false,
    enablePinning: false,
  }),
  columnHelper.accessor(
    (row) => (row as ComparisonTableRow).proteinOutcomeFacet ?? [],
    {
      id: "proteinOutcome",
      header: "Protein outcome",
      filterFn: proteinOutcomeFilter,
      getUniqueValues: (row) =>
        (row as ComparisonTableRow).proteinOutcomeFacet ?? [],
      enableSorting: false,
      enableGrouping: false,
      enableGlobalFilter: false,
      enableHiding: false,
      enablePinning: false,
    },
  ),
  columnHelper.accessor(
    (row) => (row.reviewNote.trim() ? "has-notes" : "no-notes"),
    {
      id: "reviewNotes",
      header: "Review notes",
      filterFn: filterFn_arrHas,
      getUniqueValues: (row) => [
        row.reviewNote.trim() ? "has-notes" : "no-notes",
      ],
      enableSorting: false,
      enableGrouping: false,
      enableGlobalFilter: false,
      enableHiding: false,
      enablePinning: false,
    },
  ),
  columnHelper.accessor(
    (row) =>
      normalizeComparisonSides(row).oldProtein?.accessions[0] ??
      "No Old candidate",
    {
      id: "oldProtein",
      header: "Old protein",
      filterFn: filterFn_arrHas,
      sortFn: "alphanumeric",
      getGroupingValue: getOldProteinGroupKey,
      enableGlobalFilter: false,
    },
  ),
  columnHelper.accessor(
    (row) =>
      normalizeComparisonSides(row).newProtein?.accessions[0] ??
      "No New candidate",
    {
      id: "newProtein",
      header: "New protein",
      filterFn: filterFn_arrHas,
      sortFn: "alphanumeric",
      getGroupingValue: getNewProteinGroupKey,
      enableGlobalFilter: false,
    },
  ),
  columnHelper.accessor((row) => row.peptideMetrics.sharedContainmentPercent, {
    id: "peptideMatch",
    header: "Shared detected",
    sortFn: "basic",
    aggregationFn: "bestCandidatePeptide",
    sortDescFirst: true,
    enableGrouping: false,
    filterFn: minimumSharedPeptideFilter,
    enableGlobalFilter: false,
  }),
  columnHelper.accessor((row) => row.metrics?.identity, {
    id: "identity",
    header: "Identity",
    filterFn: similarityBucketFilter,
    getUniqueValues: (row) => [getSimilarityBucket(row.metrics?.identity)],
    sortFn: "basic",
    aggregationFn: "max",
    sortDescFirst: true,
    sortUndefined: "last",
    enableGrouping: false,
    enableGlobalFilter: false,
  }),
  columnHelper.accessor((row) => row.metrics?.hsps.length ?? 0, {
    id: "candidateEvidence",
    header: "Candidate evidence",
    sortFn: "basic",
    sortDescFirst: true,
    enableGrouping: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
  }),
  columnHelper.accessor(
    (row) => {
      const sides = normalizeComparisonSides(row);
      if (sides.oldCoverage == null || sides.newCoverage == null)
        return undefined;
      return Math.min(sides.oldCoverage, sides.newCoverage);
    },
    {
      id: "coverage",
      header: "Coverage",
      filterFn: similarityBucketFilter,
      getUniqueValues: (row) => {
        const sides = normalizeComparisonSides(row);
        const coverage =
          sides.oldCoverage == null || sides.newCoverage == null
            ? undefined
            : Math.min(sides.oldCoverage, sides.newCoverage);
        return [getSimilarityBucket(coverage)];
      },
      sortFn: "basic",
      aggregationFn: "max",
      sortDescFirst: true,
      sortUndefined: "last",
      enableGrouping: false,
      enableGlobalFilter: false,
    },
  ),
  columnHelper.display({
    id: "actions",
    header: "Actions",
    size: 260,
    minSize: 260,
    enableSorting: false,
    enableGrouping: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
  }),
]);

const headerTooltips: Record<string, string> = {
  pairNumber:
    "The pair’s position after the current filters, grouping, and sorting are applied. Numbers continue across pages; a collapsed group shows the range occupied by all of its candidate pairs.",
  classification:
    "The app’s computed relationship call for this Old/New pair under the current evidence gates. The biological order is Exact, Likely equivalent, Related, Sequence-related only, then Potentially unique; changing sensitivity never changes BLAST HSPs.",
  decision:
    "The saved analyst review decision for this specific Old/New candidate pair. Exact Match can be assigned automatically when the full sequences and detected peptide sets are identical; changing a decision does not alter computed evidence.",
  oldProtein:
    "The Old database protein used as the default reference and grouping anchor. A group can contain several New candidates that point back to the same Old protein.",
  newProtein:
    "The New database protein participating in this candidate comparison. Expanding an Old-protein group reveals every retained New candidate associated with that Old reference.",
  identity:
    "The percentage of aligned amino-acid positions containing the same residue in Old and New. It describes agreement inside the alignment and should be interpreted with both coverage values.",
  coverage:
    "The cell shows the percentage of each complete protein covered by the selected non-overlapping HSP chain. The faceted bucket uses the lower value so a short fragment cannot look like a full-length crosswalk.",
  peptideMatch:
    "The count is the intersection of unmodified peptide sequences actually detected in both searches. The percentage divides that intersection by the smaller detected-peptide set, so it measures how completely the smaller evidence set is shared.",
  actions:
    "Opens the complete comparison details or launches the full Old/New sequence explorer directly. Inspecting a row does not change its evidence or review state.",
  reportSelection:
    "Select up to 25 individual candidate rows to include as detailed sections in a PDF report. Selection does not alter comparison evidence or analyst review decisions.",
  candidateEvidence:
    "Shows why this canonical pair was retained and how many BLAST HSPs are auditable. A pair can originate from either BLAST direction, a peptide detected in both searches, or several of those sources at once.",
};

type ComparisonTableInstance = ReactTable<
  typeof comparisonFeatures,
  ComparisonRow
>;

const reviewStatusOrder: ReviewStatus[] = [
  "unreviewed",
  "exact-match",
  "equivalent",
  "unique",
  "needs-review",
];

const reviewNoteFacetOrder = ["has-notes", "no-notes"] as const;

const reviewNoteFacetLabels: Record<
  (typeof reviewNoteFacetOrder)[number],
  string
> = {
  "has-notes": "Has notes",
  "no-notes": "No notes",
};

function ReportSelectionHeader({ table }: { table: ComparisonTableInstance }) {
  const rows = table
    .getFilteredRowModel()
    .flatRows.filter((row) => row.getCanSelect())
    .slice(0, 25);
  const selectedCount = rows.filter(
    (row) => table.state.rowSelection[row.id],
  ).length;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  return (
    <Checkbox
      aria-label="Select up to 25 filtered comparisons for detailed PDF report"
      checked={allSelected}
      indeterminate={selectedCount > 0 && !allSelected}
      disabled={rows.length === 0}
      onCheckedChange={(checked) =>
        table.setRowSelection(
          checked ? Object.fromEntries(rows.map((row) => [row.id, true])) : {},
        )
      }
    />
  );
}

function ReviewDecisionCell({
  row,
  disabled,
  onReview,
}: {
  row: ComparisonRow;
  disabled: boolean;
  onReview?: (id: string, status: ReviewStatus, note: string) => void;
}) {
  return (
    <div
      className="flex items-center gap-1.5"
      onClick={(event) => event.stopPropagation()}
    >
      <Select
        value={row.reviewStatus}
        disabled={disabled || !onReview}
        onValueChange={(value) => {
          if (value && value in reviewStatusLabels) {
            onReview?.(row.id, value as ReviewStatus, row.reviewNote);
          }
        }}
      >
        <SelectTrigger
          size="sm"
          className="w-36 bg-background"
          aria-label={`Review decision for ${row.oldProtein?.accessions[0] ?? "Old protein"} and ${row.newProtein?.accessions[0] ?? "New protein"}`}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {reviewStatusOrder.map((status) => (
            <SelectItem key={status} value={status}>
              {reviewStatusLabels[status]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {row.reviewNote.trim() && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span
                tabIndex={0}
                aria-label="Show review note"
                className="inline-flex size-7 shrink-0 cursor-help items-center justify-center rounded-md text-amber-700 outline-none hover:bg-amber-500/10 focus-visible:ring-2 focus-visible:ring-ring/50 dark:text-amber-300"
              />
            }
          >
            <StickyNote className="size-4" aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent className="max-w-80 whitespace-pre-wrap leading-5">
            {row.reviewNote}
          </TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

const columnVisibilityLabels: Record<string, string> = {
  pairNumber: "Pair number",
  classification: "Assessment",
  decision: "Decision",
  oldProtein: "Old protein",
  newProtein: "New protein",
  peptideMatch: "Shared detected",
  identity: "Identity",
  coverage: "Coverage",
  actions: "Actions",
  reportSelection: "Report selection",
  candidateEvidence: "Candidate evidence",
};

function ColumnVisibilityMenu({ table }: { table: ComparisonTableInstance }) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Choose columns"
            className="shrink-0 bg-card shadow-sm dark:shadow-none"
          />
        }
      >
        <Columns3 />
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2" align="end">
        <div className="border-b px-2 pb-2">
          <p className="text-xs font-semibold">Columns</p>
          <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
            Choose which columns are visible and where they stay pinned.
          </p>
        </div>
        <table.Subscribe
          selector={(state) => ({
            columnVisibility: state.columnVisibility,
            columnPinning: state.columnPinning,
          })}
        >
          {() => (
            <div className="pt-1">
              {table
                .getAllLeafColumns()
                .filter((column) => column.getCanHide() || column.getCanPin())
                .map((column) => (
                  <div
                    key={column.id}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-muted"
                  >
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <Checkbox
                        checked={column.getIsVisible()}
                        disabled={!column.getCanHide()}
                        onCheckedChange={(checked) =>
                          column.toggleVisibility(checked)
                        }
                      />
                      <span className="truncate">
                        {columnVisibilityLabels[column.id] ?? column.id}
                      </span>
                    </label>
                    {column.getCanPin() && (
                      <div className="flex shrink-0 items-center rounded-md border bg-background/70 p-0.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Pin ${columnVisibilityLabels[column.id] ?? column.id} to left`}
                          aria-pressed={column.getIsPinned() === "start"}
                          className="rounded-sm aria-pressed:bg-muted"
                          onClick={() => column.pin("start")}
                        >
                          <PanelLeft />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Unpin ${columnVisibilityLabels[column.id] ?? column.id}`}
                          aria-pressed={!column.getIsPinned()}
                          className="rounded-sm aria-pressed:bg-muted"
                          onClick={() => column.pin(false)}
                        >
                          <PinOff />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          aria-label={`Pin ${columnVisibilityLabels[column.id] ?? column.id} to right`}
                          aria-pressed={column.getIsPinned() === "end"}
                          className="rounded-sm aria-pressed:bg-muted"
                          onClick={() => column.pin("end")}
                        >
                          <PanelRight />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
            </div>
          )}
        </table.Subscribe>
      </PopoverContent>
    </Popover>
  );
}

function pinnedColumnStyles<TValue>(
  column: Column<typeof comparisonFeatures, ComparisonRow, TValue>,
  zIndex: number,
): CSSProperties {
  const pinned = column.getIsPinned();
  return {
    position: pinned ? "sticky" : "relative",
    insetInlineStart:
      pinned === "start" ? `${column.getStart("start")}px` : undefined,
    insetInlineEnd:
      pinned === "end" ? `${column.getAfter("end")}px` : undefined,
    width: pinned ? `${column.getSize()}px` : undefined,
    minWidth: pinned ? `${column.getSize()}px` : undefined,
    zIndex: pinned ? zIndex : undefined,
  };
}

function pinnedColumnClasses<TValue>(
  column: Column<typeof comparisonFeatures, ComparisonRow, TValue>,
  surface: "header" | "grouped" | "row",
) {
  const pinned = column.getIsPinned();
  if (!pinned) return undefined;
  return cn(
    pinned === "start" && "border-r shadow-[8px_0_12px_-12px_rgb(0_0_0/0.5)]",
    pinned === "end" && "border-l shadow-[-8px_0_12px_-12px_rgb(0_0_0/0.5)]",
    surface === "header" && "bg-card/[0.97]",
    surface === "grouped" &&
      "bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]/[0.97] group-hover/row:bg-[color-mix(in_oklab,var(--muted)_75%,var(--card))]/[0.97]",
    surface === "row" &&
      "bg-card/[0.97] group-hover/row:bg-[color-mix(in_oklab,var(--muted)_20%,var(--card))]/[0.97]",
  );
}

function FacetedColumnFilter<TValue>({
  table,
  column,
  label,
  formatValue = (value) => value,
  optionOrder,
  searchable = true,
}: {
  table: ComparisonTableInstance;
  column: Column<typeof comparisonFeatures, ComparisonRow, TValue>;
  label: string;
  formatValue?: (value: string) => string;
  optionOrder?: ReadonlyArray<string>;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  return (
    <table.Subscribe selector={(state) => state.columnFilters}>
      {() => {
        const filterValue = column.getFilterValue();
        const selectedValues = Array.isArray(filterValue)
          ? filterValue.map(String)
          : [];
        const selected = new Set(selectedValues);
        const counts = new Map<string, number>(
          Array.from(column.getFacetedUniqueValues().entries()).map(
            ([value, count]) => [String(value), count],
          ),
        );
        for (const value of selectedValues) {
          if (!counts.has(value)) counts.set(value, 0);
        }
        const order = new Map(
          optionOrder?.map((value, index) => [value, index]) ?? [],
        );
        const options = Array.from(counts.entries()).sort(
          ([valueA], [valueB]) => {
            if (optionOrder) {
              return (
                (order.get(valueA) ?? Number.MAX_SAFE_INTEGER) -
                (order.get(valueB) ?? Number.MAX_SAFE_INTEGER)
              );
            }
            if (selected.has(valueA) !== selected.has(valueB))
              return selected.has(valueA) ? -1 : 1;
            return formatValue(valueA).localeCompare(
              formatValue(valueB),
              undefined,
              { numeric: true },
            );
          },
        );
        const normalizedQuery = query.trim().toLowerCase();
        const matchingOptions = options.filter(([value]) =>
          formatValue(value).toLowerCase().includes(normalizedQuery),
        );
        const visibleOptions = matchingOptions.slice(0, 100);

        const toggle = (value: string) => {
          const next = selected.has(value)
            ? selectedValues.filter((selectedValue) => selectedValue !== value)
            : [...selectedValues, value];
          column.setFilterValue(next.length ? next : undefined);
        };
        const clear = () => {
          table.setColumnFilters((filters) =>
            filters.filter((filter) => filter.id !== column.id),
          );
          setQuery("");
          setOpen(false);
        };

        return (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label={`Filter by ${label}`}
                  className={cn(
                    "max-w-52 justify-between border-foreground/15 bg-card shadow-sm hover:bg-card/80 aria-expanded:bg-card dark:bg-card dark:hover:bg-card/90 dark:aria-expanded:bg-card dark:shadow-none",
                    selected.size &&
                      "border-primary/40 bg-primary/10 dark:bg-primary/15",
                  )}
                />
              }
            >
              <span className="truncate">{label}</span>
              {selected.size > 0 && (
                <Badge
                  variant="secondary"
                  className="ml-1 min-w-5 justify-center px-1 tabular-nums"
                >
                  {selected.size}
                </Badge>
              )}
              <ChevronsUpDown className="ml-auto text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent
              className="flex w-72 flex-col overflow-hidden bg-popover p-0"
              style={{ maxHeight: "min(28rem, var(--available-height))" }}
            >
              <div className="shrink-0 border-b bg-popover p-2">
                {searchable ? (
                  <div className="relative">
                    <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder={`Search ${label.toLowerCase()}…`}
                      className="pl-8"
                    />
                  </div>
                ) : (
                  <p className="px-1 py-1 text-xs font-medium">{label}</p>
                )}
              </div>
              <div
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-popover"
                style={{ scrollbarGutter: "stable" }}
              >
                <div className="p-1.5">
                  {visibleOptions.map(([value, count]) => {
                    const checked = selected.has(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        role="option"
                        aria-selected={checked}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        onClick={() => toggle(value)}
                      >
                        <span
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded-sm border",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-foreground/45 bg-background shadow-xs dark:border-input dark:bg-input/30 dark:shadow-none",
                          )}
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <span
                          className="min-w-0 flex-1 truncate"
                          title={formatValue(value)}
                        >
                          {formatValue(value)}
                        </span>
                        <span className="font-mono text-[0.68rem] text-muted-foreground tabular-nums">
                          {count.toLocaleString()}
                        </span>
                      </button>
                    );
                  })}
                  {!visibleOptions.length && (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                      No facet values found.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 items-center justify-between border-t bg-popover px-2 py-1.5">
                <span className="text-[0.68rem] text-muted-foreground">
                  {matchingOptions.length > 100
                    ? `First 100 of ${matchingOptions.length.toLocaleString()}`
                    : `${matchingOptions.length.toLocaleString()} option${matchingOptions.length === 1 ? "" : "s"}`}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    clear();
                  }}
                >
                  Clear filter
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        );
      }}
    </table.Subscribe>
  );
}

function MinimumSharedPeptidesFilter({
  table,
  column,
}: {
  table: ComparisonTableInstance;
  column: Column<typeof comparisonFeatures, ComparisonRow, unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [draftOperator, setDraftOperator] =
    useState<SharedPeptideOperator>("equal");

  return (
    <table.Subscribe selector={(state) => state.columnFilters}>
      {() => {
        const filterValue = column.getFilterValue();
        const activeFilter = normalizeSharedPeptideFilter(filterValue);
        const operator = activeFilter?.operator ?? draftOperator;
        const threshold = activeFilter?.value;
        const clear = () => {
          table.setColumnFilters((filters) =>
            filters.filter((filter) => filter.id !== column.id),
          );
          setOpen(false);
        };

        return (
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-label="Filter by shared detected peptide count"
                  className={cn(
                    "max-w-56 justify-between border-foreground/15 bg-card shadow-sm hover:bg-card/80 aria-expanded:bg-card dark:bg-card dark:hover:bg-card/90 dark:aria-expanded:bg-card dark:shadow-none",
                    threshold != null &&
                      "border-primary/40 bg-primary/10 dark:bg-primary/15",
                  )}
                />
              }
            >
              <span className="truncate">
                {threshold == null
                  ? "Shared peptides"
                  : `Shared peptides ${operator === "equal" ? "=" : ">"} ${threshold}`}
              </span>
              <ChevronsUpDown className="ml-2 text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0" align="start">
              <div className="space-y-1 border-b p-3">
                <p className="text-xs font-semibold">
                  Shared detected peptide count
                </p>
                <p className="text-[0.72rem] leading-4 text-muted-foreground">
                  Filter pairs by the exact number of distinct shared detected
                  peptide sequences, or require more than a selected number. No
                  shared-peptide filter is applied by default.
                </p>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2 p-3">
                <div className="space-y-2">
                  <label className="text-xs font-medium">Comparison</label>
                  <div
                    className="flex rounded-lg border bg-muted/30 p-0.5"
                    role="group"
                    aria-label="Shared peptide comparison operator"
                  >
                    {(
                      [
                        ["equal", "Equal to"],
                        ["greater-than", "Greater than"],
                      ] as const
                    ).map(([value, label]) => (
                      <Button
                        key={value}
                        type="button"
                        size="xs"
                        variant={operator === value ? "default" : "ghost"}
                        className="flex-1 px-1.5"
                        aria-pressed={operator === value}
                        onClick={() => {
                          setDraftOperator(value);
                          if (threshold != null) {
                            column.setFilterValue({
                              operator: value,
                              value: threshold,
                            });
                          }
                        }}
                      >
                        {label}
                      </Button>
                    ))}
                  </div>
                </div>
                <div className="space-y-2">
                  <label
                    htmlFor="shared-peptide-threshold"
                    className="text-xs font-medium"
                  >
                    Peptides
                  </label>
                  <Input
                    id="shared-peptide-threshold"
                    type="number"
                    min={0}
                    step={1}
                    value={threshold ?? ""}
                    placeholder="Any"
                    onChange={(event) => {
                      const value = event.target.value;
                      column.setFilterValue(
                        value === ""
                          ? undefined
                          : {
                              operator,
                              value: Math.max(0, Math.trunc(Number(value))),
                            },
                      );
                    }}
                  />
                </div>
              </div>
              <div className="flex items-center justify-between border-t px-2 py-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    column.setFilterValue(undefined);
                    setOpen(false);
                  }}
                >
                  Reset to all
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={clear}>
                  Clear filter
                </Button>
              </div>
            </PopoverContent>
          </Popover>
        );
      }}
    </table.Subscribe>
  );
}

const groupingLabels: Record<string, string> = {
  oldProtein: "Old protein",
  newProtein: "New protein",
  classification: "Assessment",
};

const groupingOptions = ["oldProtein", "newProtein", "classification"] as const;

function GroupingToolbar({ table }: { table: ComparisonTableInstance }) {
  const [addOpen, setAddOpen] = useState(false);
  const grouping = table.state.grouping;
  const available = groupingOptions.filter(
    (columnId) => !grouping.includes(columnId),
  );

  const move = (index: number, direction: -1 | 1) => {
    const next = [...grouping];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    table.setGrouping(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <HelpLabel tooltip="Grouping reorganizes the currently visible comparison rows into expandable folders; it does not remove evidence or recalculate matches. Groups are nested from left to right, and filters are applied before the groups are built.">
        <span className="flex items-center gap-1.5 text-xs font-medium">
          <Group className="size-3.5 text-primary" />
          Group by
        </span>
      </HelpLabel>
      {grouping.map((columnId, index) => (
        <div
          key={columnId}
          className="flex h-8 items-center rounded-full border border-foreground/15 bg-card pl-3 text-xs font-medium text-card-foreground shadow-sm dark:shadow-none"
        >
          <span>{groupingLabels[columnId] ?? columnId}</span>
          <button
            type="button"
            className="ml-1 rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-35"
            aria-label={`Move ${groupingLabels[columnId]} grouping left`}
            disabled={index === 0}
            onClick={() => move(index, -1)}
          >
            <ChevronLeft className="size-3" />
          </button>
          <button
            type="button"
            className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-35"
            aria-label={`Move ${groupingLabels[columnId]} grouping right`}
            disabled={index === grouping.length - 1}
            onClick={() => move(index, 1)}
          >
            <ChevronRight className="size-3" />
          </button>
          <button
            type="button"
            className="mr-1 rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            aria-label={`Remove ${groupingLabels[columnId]} grouping`}
            onClick={() =>
              table.setGrouping(
                grouping.filter((groupId) => groupId !== columnId),
              )
            }
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
      {available.length > 0 && (
        <Popover open={addOpen} onOpenChange={setAddOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-foreground/15 bg-card shadow-sm dark:bg-card dark:shadow-none"
              />
            }
          >
            <Plus />
            Add group
          </PopoverTrigger>
          <PopoverContent className="w-52 p-1.5" align="start">
            {available.map((columnId) => (
              <button
                key={columnId}
                type="button"
                className="flex w-full items-center rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                onClick={() => {
                  table.setGrouping([...grouping, columnId]);
                  setAddOpen(false);
                }}
              >
                {groupingLabels[columnId]}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {grouping.join("|") !== "oldProtein" && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => table.resetGrouping()}
        >
          Reset grouping
        </Button>
      )}
      {!grouping.length && (
        <span className="text-[0.68rem] text-muted-foreground">
          Comparisons are ungrouped.
        </span>
      )}
    </div>
  );
}

const sortingLabels: Record<string, string> = {
  classification: "Assessment",
  decision: "Decision",
  oldProtein: "Old protein",
  newProtein: "New protein",
  peptideMatch: "Shared detected",
  candidateEvidence: "Candidate evidence",
  identity: "Identity",
  coverage: "Coverage",
};

const sortingOptions = [
  "classification",
  "decision",
  "oldProtein",
  "newProtein",
  "peptideMatch",
  "candidateEvidence",
  "identity",
  "coverage",
] as const;

const descendingSortDefaults = new Set([
  "peptideMatch",
  "candidateEvidence",
  "identity",
  "coverage",
]);

function SortingToolbar({ table }: { table: ComparisonTableInstance }) {
  const [addOpen, setAddOpen] = useState(false);
  const sorting = table.state.sorting;
  const available = sortingOptions.filter(
    (columnId) => !sorting.some((sort) => sort.id === columnId),
  );
  const defaultSorting =
    sorting.length === 2 &&
    sorting[0]?.id === "classification" &&
    sorting[0].desc === false &&
    sorting[1]?.id === "peptideMatch" &&
    sorting[1].desc === true;

  const move = (index: number, direction: -1 | 1) => {
    const next = [...sorting];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    table.setSorting(next);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-3">
      <HelpLabel tooltip="Sorting ranks rows within their current grouping. Sort pills are applied from left to right; changing them does not alter evidence, assessments, or saved comparisons.">
        <span className="flex items-center gap-1.5 text-xs font-medium">
          <ArrowUpDown className="size-3.5 text-primary" />
          Sort by
        </span>
      </HelpLabel>
      {sorting.map((sort, index) => {
        const label = sortingLabels[sort.id] ?? sort.id;
        const nextDirection = sort.desc ? "ascending" : "descending";
        return (
          <div
            key={sort.id}
            className="flex h-8 items-center rounded-full border border-foreground/15 bg-card pl-1 text-xs font-medium text-card-foreground shadow-sm dark:shadow-none"
          >
            <button
              type="button"
              className="flex h-full items-center gap-1.5 rounded-full px-2 hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              aria-label={`Change ${label} sort to ${nextDirection}`}
              onClick={() =>
                table.setSorting(
                  sorting.map((current, currentIndex) =>
                    currentIndex === index
                      ? { ...current, desc: !current.desc }
                      : current,
                  ),
                )
              }
            >
              {sort.desc ? (
                <ArrowDown className="size-3" />
              ) : (
                <ArrowUp className="size-3" />
              )}
              <span>{label}</span>
              <span className="font-mono text-[0.68rem] text-muted-foreground">
                {index + 1}
              </span>
            </button>
            <button
              type="button"
              className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-35"
              aria-label={`Move ${label} sort left`}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            >
              <ChevronLeft className="size-3" />
            </button>
            <button
              type="button"
              className="rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-35"
              aria-label={`Move ${label} sort right`}
              disabled={index === sorting.length - 1}
              onClick={() => move(index, 1)}
            >
              <ChevronRight className="size-3" />
            </button>
            <button
              type="button"
              className="mr-1 rounded-full p-1 text-muted-foreground hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
              aria-label={`Remove ${label} sort`}
              onClick={() =>
                table.setSorting(
                  sorting.filter((_, currentIndex) => currentIndex !== index),
                )
              }
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
      {available.length > 0 && (
        <Popover open={addOpen} onOpenChange={setAddOpen}>
          <PopoverTrigger
            render={
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="border-foreground/15 bg-card shadow-sm dark:bg-card dark:shadow-none"
              />
            }
          >
            <Plus />
            Add sort
          </PopoverTrigger>
          <PopoverContent className="w-52 p-1.5" align="start">
            {available.map((columnId) => (
              <button
                key={columnId}
                type="button"
                aria-label={`Add ${sortingLabels[columnId]} sort`}
                className="flex w-full items-center rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                onClick={() => {
                  table.setSorting([
                    ...sorting,
                    {
                      id: columnId,
                      desc: descendingSortDefaults.has(columnId),
                    },
                  ]);
                  setAddOpen(false);
                }}
              >
                {sortingLabels[columnId]}
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
      {!defaultSorting && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => table.resetSorting()}
        >
          Reset sorting
        </Button>
      )}
      {!sorting.length && (
        <span className="text-[0.68rem] text-muted-foreground">
          Rows keep their source order.
        </span>
      )}
    </div>
  );
}

function countLeafRows(
  rows: Row<typeof comparisonFeatures, ComparisonRow>[],
): number {
  return rows.reduce(
    (count, row) =>
      count + (row.getIsGrouped() ? countLeafRows(row.subRows) : 1),
    0,
  );
}

function orderedLeafRows(
  rows: Row<typeof comparisonFeatures, ComparisonRow>[],
): Row<typeof comparisonFeatures, ComparisonRow>[] {
  return rows.flatMap((row) =>
    row.getIsGrouped() ? orderedLeafRows(row.subRows) : [row],
  );
}

function firstLeaf(
  row: Row<typeof comparisonFeatures, ComparisonRow>,
): Row<typeof comparisonFeatures, ComparisonRow> {
  return row.getIsGrouped() && row.subRows[0] ? firstLeaf(row.subRows[0]) : row;
}

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function CoverageCell({ row }: { row: ComparisonRow }) {
  const sides = normalizeComparisonSides(row);
  return (
    <div className="ml-auto w-28 space-y-1">
      <div className="flex items-center gap-2 text-[0.7rem] font-medium text-foreground/75">
        <span className="w-7">Old</span>
        <Progress value={sides.oldCoverage ?? 0} className="h-1 flex-1" />
        <span className="w-8 text-right tabular-nums">
          {formatNumber(sides.oldCoverage ?? 0)}%
        </span>
      </div>
      <div className="flex items-center gap-2 text-[0.7rem] font-medium text-foreground/75">
        <span className="w-7">New</span>
        <Progress value={sides.newCoverage ?? 0} className="h-1 flex-1" />
        <span className="w-8 text-right tabular-nums">
          {formatNumber(sides.newCoverage ?? 0)}%
        </span>
      </div>
    </div>
  );
}

function PeptideMatchCell({ row }: { row: ComparisonRow }) {
  return (
    <div className="text-right">
      <p className="font-mono text-xs tabular-nums">
        {row.peptideMetrics.sharedDetectedCount} shared ·{" "}
        {formatNumber(row.peptideMetrics.sharedContainmentPercent, 1)}%
      </p>
      <p className="mt-0.5 text-[0.72rem] font-medium text-foreground/75">
        {row.peptideMetrics.oldDetectedCount} Old ·{" "}
        {row.peptideMetrics.newDetectedCount} New
      </p>
    </div>
  );
}

export function ComparisonTable({
  project,
  onSelect,
  lastInspectedId,
  onReview,
  onExport,
  exporting = false,
  filterNeedsReconciliationRequest = 0,
  focusProteinRequest,
}: {
  project: ComparisonProject;
  onSelect: (row: ComparisonRow) => void;
  lastInspectedId?: string;
  onReview?: (id: string, status: ReviewStatus, note: string) => void;
  onExport?: (
    format: TableExportFormat,
    scope: {
      filteredIds: string[];
      selectedIds: string[];
    },
  ) => void;
  exporting?: boolean;
  filterNeedsReconciliationRequest?: number;
  focusProteinRequest?: { token: number; query: string };
}) {
  const databaseLabels = projectDatabaseLabels(project);
  const [sequenceRow, setSequenceRow] = useState<ComparisonRow>();
  const [exportFormat, setExportFormat] = useState<TableExportFormat>("xlsx");
  const reconciliationProteins = useMemo(
    () =>
      project.reconciliation?.proteins ??
      initializeProjectReconciliation(project).reconciliation!.proteins,
    [project, project.reconciliation?.proteins],
  );
  const proteinOutcomesById = useMemo(
    () =>
      new Map(
        reconciliationProteins.map((protein) => [
          `${protein.side}:${protein.proteinId}`,
          protein.outcome,
        ]),
      ),
    [reconciliationProteins],
  );
  const tableData = useMemo(
    () =>
      project.rows
        .filter((row) => row.active !== false)
        .map((row): ComparisonTableRow => {
          const outcomes = new Set<ProteinReconciliationOutcome>();
          if (row.oldProtein) {
            const outcome = proteinOutcomesById.get(`old:${row.oldProtein.id}`);
            if (outcome) outcomes.add(outcome);
          }
          if (row.newProtein) {
            const outcome = proteinOutcomesById.get(`new:${row.newProtein.id}`);
            if (outcome) outcomes.add(outcome);
          }
          return { ...row, proteinOutcomeFacet: [...outcomes] };
        }),
    [project.rows, proteinOutcomesById],
  );
  const table = useTable({
    features: comparisonFeatures,
    columns,
    data: tableData,
    globalFilterFn: proteinSearchFilters.contains,
    groupedColumnMode: false,
    paginateExpandedRows: false,
    autoResetExpanded: false,
    autoResetPageIndex: false,
    initialState: {
      grouping: ["oldProtein"],
      columnFilters: [
        {
          id: "peptideMatch",
          value: { operator: "greater-than", value: 0 },
        },
      ],
      columnVisibility: {
        candidateEvidence: false,
        coverage: false,
        reconciliationQueue: false,
        proteinOutcome: false,
        reviewNotes: false,
      },
      columnPinning: { start: ["pairNumber"], end: [] },
      expanded: {},
      sorting: [
        { id: "classification", desc: false },
        { id: "peptideMatch", desc: true },
      ],
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    getRowId: (row) => row.id,
    enableRowSelection: (row) => !row.getIsGrouped(),
  });

  const pageResetKey = JSON.stringify([
    table.state.globalFilter,
    table.state.columnFilters,
    table.state.grouping,
    table.state.sorting,
    table.state.pagination.pageSize,
  ]);

  useEffect(() => {
    table.firstPage();
    // Reset only for intentional view changes, not when a saved review updates project data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageResetKey]);

  const pageCount = table.getPageCount();
  const pageIndex = table.state.pagination.pageIndex;

  useEffect(() => {
    if (pageIndex < pageCount) return;
    table.setPageIndex(Math.max(0, pageCount - 1));
    // Keep a valid final page if an update reduces the number of displayed groups.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageCount, pageIndex]);

  useEffect(() => {
    if (!filterNeedsReconciliationRequest) return;
    table.getColumn("proteinOutcome")?.setFilterValue(["needs-reconciliation"]);
    table.firstPage();
    // This is an explicit request token; table state changes must not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterNeedsReconciliationRequest]);

  useEffect(() => {
    if (!focusProteinRequest?.token) return;
    table.resetColumnFilters(true);
    table.setGlobalFilter(focusProteinRequest.query);
    table.firstPage();
    // This is an explicit request token; table state changes must not retrigger it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusProteinRequest?.token]);

  const exportScope = () => {
    const projectIds = new Set(project.rows.map((row) => row.id));
    return {
      filteredIds: table
        .getFilteredRowModel()
        .flatRows.map((row) => row.original.id)
        .filter((id) => projectIds.has(id)),
      selectedIds: Object.entries(table.state.rowSelection)
        .filter(([, selected]) => selected)
        .map(([id]) => id)
        .filter((id) => projectIds.has(id))
        .slice(0, 25),
    };
  };

  const filteredComparisonCount = table.getFilteredRowModel().rows.length;
  const pairOrdinalById = new Map(
    orderedLeafRows(table.getSortedRowModel().rows).map((row, index) => [
      row.original.id,
      index + 1,
    ]),
  );
  const groupedTopLevelCount = table.state.grouping.length
    ? table.getGroupedRowModel().rows.length
    : filteredComparisonCount;
  const pageUnit = table.state.grouping.length ? "groups" : "comparisons";
  const sequenceSides = sequenceRow
    ? normalizeComparisonSides(sequenceRow)
    : undefined;
  const lastInspectedRow = project.rows.find(
    (row) => row.id === lastInspectedId,
  );
  const lastInspectedSides = lastInspectedRow
    ? normalizeComparisonSides(lastInspectedRow)
    : undefined;
  const lastInspectedIsFilteredIn = lastInspectedId
    ? table
        .getFilteredRowModel()
        .flatRows.some((row) => row.original.id === lastInspectedId)
    : false;
  const lastInspectedIsOnPage = lastInspectedId
    ? table
        .getRowModel()
        .flatRows.some((row) => row.original.id === lastInspectedId)
    : false;

  return (
    <Card className="min-w-0 gap-0 overflow-hidden">
      <CardHeader className="border-b">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <CardTitle>
              <HelpLabel tooltip="Each collapsed folder uses an Old protein as its reference and ranks every retained New candidate beneath it. Each canonical pair appears once even when BLAST discovered it in both directions.">
                Protein comparisons
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              {groupedTopLevelCount.toLocaleString()}{" "}
              {table.state.grouping.length ? "top-level groups" : "comparisons"}{" "}
              · {filteredComparisonCount.toLocaleString()} comparison rows
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {onExport && (
              <div className="flex items-center gap-1.5">
                <Select
                  value={exportFormat}
                  onValueChange={(value) =>
                    value && setExportFormat(value as TableExportFormat)
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="w-24 bg-card"
                    aria-label="Export format"
                  >
                    <span>{exportFormat.toUpperCase()}</span>
                  </SelectTrigger>
                  <SelectContent align="end">
                    <SelectItem value="xlsx">XLSX</SelectItem>
                    <SelectItem value="csv">CSV</SelectItem>
                    <SelectItem value="pdf">PDF</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="sm"
                  disabled={exporting || filteredComparisonCount === 0}
                  onClick={() => onExport(exportFormat, exportScope())}
                >
                  {exporting ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <FileDown />
                  )}
                  Export {exportFormat.toUpperCase()}
                </Button>
              </div>
            )}
            <div className="relative">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <span className="absolute top-1/2 right-2.5 z-10 -translate-y-1/2">
                <InfoTooltip content="Searches assessments, accessions, preferred names, and descriptions from both Old and New records. Matching occurs before grouping, so a folder remains visible only when at least one candidate inside it matches." />
              </span>
              <Input
                value={String(table.state.globalFilter ?? "")}
                onChange={(event) => table.setGlobalFilter(event.target.value)}
                placeholder={`Search ${databaseLabels.old} or ${databaseLabels.new} protein`}
                aria-label="Search protein comparisons"
                className="w-full pr-8 pl-8 sm:w-80"
              />
            </div>
            <ColumnVisibilityMenu table={table} />
          </div>
        </div>

        <div className="mt-4 -mx-4 -mb-4 divide-y bg-muted/60 border-t">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <HelpLabel tooltip="Filters narrow the visible comparison rows before grouping. They do not change evidence thresholds, recalculate assessments, or modify saved comparisons.">
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <Filter className="size-3.5 text-primary" />
                Filter by
              </span>
            </HelpLabel>
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("classification")!}
              label="Assessment"
              optionOrder={assessmentOrder}
              formatValue={(value) =>
                assessmentLabels[value as keyof typeof assessmentLabels]
              }
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("decision")!}
              label="Review decision"
              searchable={false}
              optionOrder={reviewStatusOrder}
              formatValue={(value) => reviewStatusLabels[value as ReviewStatus]}
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("proteinOutcome")!}
              label="Protein outcome"
              searchable={false}
              optionOrder={proteinOutcomeOrder}
              formatValue={(value) =>
                proteinOutcomeLabels[value as ProteinReconciliationOutcome]
              }
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("reconciliationQueue")!}
              label="Pair review queue"
              searchable={false}
              optionOrder={reconciliationQueueOrder}
              formatValue={(value) =>
                reconciliationQueueLabels[value as ReconciliationQueue]
              }
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("reviewNotes")!}
              label="Review notes"
              searchable={false}
              optionOrder={reviewNoteFacetOrder}
              formatValue={(value) =>
                reviewNoteFacetLabels[
                  value as (typeof reviewNoteFacetOrder)[number]
                ]
              }
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("oldProtein")!}
              label={`${databaseLabels.old} protein`}
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("newProtein")!}
              label={`${databaseLabels.new} protein`}
            />
            <MinimumSharedPeptidesFilter
              table={table}
              column={table.getColumn("peptideMatch")!}
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("identity")!}
              label="Identity range"
              searchable={false}
              optionOrder={similarityBucketOrder}
              formatValue={(value) =>
                similarityBucketLabels[value as SimilarityBucket]
              }
            />
            <FacetedColumnFilter
              table={table}
              column={table.getColumn("coverage")!}
              label="Coverage range"
              searchable={false}
              optionOrder={similarityBucketOrder}
              formatValue={(value) =>
                similarityBucketLabels[value as SimilarityBucket]
              }
            />
            {(table.state.columnFilters.length > 0 ||
              Boolean(table.state.globalFilter)) && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  table.resetColumnFilters(true);
                  table.setGlobalFilter("");
                }}
              >
                Clear all filters
              </Button>
            )}
          </div>

          <GroupingToolbar table={table} />
          <SortingToolbar table={table} />
        </div>
      </CardHeader>

      {lastInspectedRow && lastInspectedSides && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-300/70 bg-sky-50 px-4 py-2.5 text-sky-950 dark:border-sky-800 dark:bg-sky-950/35 dark:text-sky-100">
          <div className="min-w-0">
            <p className="text-xs font-semibold">Last inspected pair</p>
            <p className="select-text mt-0.5 truncate font-mono text-xs">
              {lastInspectedSides.oldProtein?.accessions.join(", ") ??
                "No Old candidate"}
              {" ↔ "}
              {lastInspectedSides.newProtein?.accessions.join(", ") ??
                "No New candidate"}
            </p>
            {!lastInspectedIsFilteredIn ? (
              <p className="mt-0.5 text-[0.68rem] text-sky-900 dark:text-sky-100">
                This pair is outside the active table filters.
              </p>
            ) : !lastInspectedIsOnPage ? (
              <p className="mt-0.5 text-[0.68rem] text-sky-900 dark:text-sky-100">
                This pair is outside the current page or inside a collapsed
                group.
              </p>
            ) : null}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0 bg-background"
            onClick={() => onSelect(lastInspectedRow)}
          >
            Reopen
          </Button>
        </div>
      )}

      <div className="overflow-x-auto">
        <Table className="min-w-[1180px]">
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="bg-card">
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    data-pinned={header.column.getIsPinned() || undefined}
                    style={pinnedColumnStyles(header.column, 20)}
                    className={cn(
                      ["identity", "coverage", "peptideMatch"].includes(
                        header.id,
                      ) && "text-right",
                      pinnedColumnClasses(header.column, "header"),
                    )}
                  >
                    {header.isPlaceholder ? null : header.id ===
                      "reportSelection" ? (
                      <ReportSelectionHeader table={table} />
                    ) : (
                      <div
                        className={cn(
                          "flex items-center gap-1",
                          ["identity", "coverage", "peptideMatch"].includes(
                            header.id,
                          ) && "justify-end",
                        )}
                      >
                        {header.column.getCanSort() ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="-mx-2 font-medium"
                            title="Sort this column; hold Shift for multi-sort"
                            onClick={(event) =>
                              header.column.toggleSorting(
                                undefined,
                                event.shiftKey,
                              )
                            }
                          >
                            <HelpLabel tooltip={headerTooltips[header.id]}>
                              {header.id === "oldProtein" ? (
                                `${databaseLabels.old} protein`
                              ) : header.id === "newProtein" ? (
                                `${databaseLabels.new} protein`
                              ) : (
                                <table.FlexRender header={header} />
                              )}
                            </HelpLabel>
                            {header.column.getIsSorted() === "asc" ? (
                              <ArrowUp />
                            ) : header.column.getIsSorted() === "desc" ? (
                              <ArrowDown />
                            ) : (
                              <ArrowUpDown className="text-muted-foreground/60" />
                            )}
                            {header.column.getIsSorted() &&
                              table.state.sorting.length > 1 && (
                                <span className="font-mono text-[0.68rem] text-muted-foreground">
                                  {header.column.getSortIndex() + 1}
                                </span>
                              )}
                          </Button>
                        ) : (
                          <HelpLabel tooltip={headerTooltips[header.id]}>
                            {header.id === "oldProtein" ? (
                              `${databaseLabels.old} protein`
                            ) : header.id === "newProtein" ? (
                              `${databaseLabels.new} protein`
                            ) : (
                              <table.FlexRender header={header} />
                            )}
                          </HelpLabel>
                        )}
                        {header.column.getIsGrouped() && (
                          <div className="ml-auto flex items-center gap-0.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Expand all ${columnVisibilityLabels[header.id] ?? header.id} groups`}
                              disabled={table.getIsAllRowsExpanded()}
                              onClick={() => table.toggleAllRowsExpanded(true)}
                            >
                              <ChevronsDown />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={`Collapse all ${columnVisibilityLabels[header.id] ?? header.id} groups`}
                              disabled={!table.getIsSomeRowsExpanded()}
                              onClick={() => table.toggleAllRowsExpanded(false)}
                            >
                              <ChevronsUp />
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((tableRow) => {
              const grouped = tableRow.getIsGrouped();
              const bestRow = grouped ? firstLeaf(tableRow) : tableRow;
              const comparison = bestRow.original;
              const sides = normalizeComparisonSides(comparison);
              const candidateCount = grouped
                ? countLeafRows(tableRow.subRows)
                : 1;
              const visibleCells = tableRow.getVisibleCellsByColumnId();
              const pinnedSurface = grouped ? "grouped" : "row";
              const isLastInspected =
                !grouped && comparison.id === lastInspectedId;
              const containsLastInspected =
                grouped &&
                Boolean(lastInspectedId) &&
                tableRow
                  .getLeafRows()
                  .some((row) => row.original.id === lastInspectedId);
              const rowOrdinals = orderedLeafRows([tableRow])
                .map((row) => pairOrdinalById.get(row.original.id))
                .filter((value): value is number => value != null);
              const firstOrdinal = rowOrdinals[0];
              const lastOrdinal = rowOrdinals[rowOrdinals.length - 1];
              const pairNumberLabel =
                firstOrdinal == null
                  ? ""
                  : grouped && lastOrdinal !== firstOrdinal
                    ? `${firstOrdinal.toLocaleString()}–${lastOrdinal?.toLocaleString()}`
                    : firstOrdinal.toLocaleString();
              return (
                <TableRow
                  key={tableRow.id}
                  data-last-inspected={isLastInspected || undefined}
                  className={cn(
                    "group/row",
                    grouped
                      ? "cursor-pointer bg-muted/60 hover:bg-muted/75"
                      : "cursor-pointer bg-card hover:bg-muted/20",
                    tableRow.depth > 0 &&
                      "animate-in fade-in-0 slide-in-from-top-1 duration-200 ease-out motion-reduce:animate-none",
                    isLastInspected &&
                      "bg-sky-200/90 ring-2 ring-inset ring-sky-500 hover:bg-sky-300/90 [&>td:first-child]:border-l-4 [&>td:first-child]:border-l-sky-700 dark:bg-sky-900/70 dark:ring-sky-400 dark:hover:bg-sky-800/80",
                    containsLastInspected &&
                      "bg-sky-100/90 ring-1 ring-inset ring-sky-400 hover:bg-sky-200/90 dark:bg-sky-950/60 dark:ring-sky-600 dark:hover:bg-sky-900/70",
                  )}
                  onClick={() => {
                    if (grouped) {
                      tableRow.toggleExpanded();
                      return;
                    }
                    onSelect(comparison);
                  }}
                >
                  {visibleCells.pairNumber && (
                    <TableCell
                      aria-label={
                        grouped
                          ? `Comparison numbers ${pairNumberLabel}`
                          : `Comparison number ${pairNumberLabel}`
                      }
                      data-pinned={
                        visibleCells.pairNumber.column.getIsPinned() ||
                        undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.pairNumber.column,
                        10,
                      )}
                      className={cn(
                        "text-right font-mono text-xs font-semibold tabular-nums text-foreground/75",
                        pinnedColumnClasses(
                          visibleCells.pairNumber.column,
                          pinnedSurface,
                        ),
                      )}
                    >
                      {pairNumberLabel}
                    </TableCell>
                  )}
                  {visibleCells.reportSelection && (
                    <TableCell
                      className={pinnedColumnClasses(
                        visibleCells.reportSelection.column,
                        pinnedSurface,
                      )}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {!grouped && (
                        <Checkbox
                          aria-label={`Include ${sides.oldProtein?.accessions[0] ?? "Old protein"} and ${sides.newProtein?.accessions[0] ?? "New protein"} in detailed PDF report`}
                          checked={tableRow.getIsSelected()}
                          disabled={
                            !tableRow.getIsSelected() &&
                            Object.values(table.state.rowSelection).filter(
                              Boolean,
                            ).length >= 25
                          }
                          onCheckedChange={(checked) =>
                            tableRow.toggleSelected(Boolean(checked), {
                              selectChildren: false,
                            })
                          }
                        />
                      )}
                    </TableCell>
                  )}
                  {visibleCells.classification && (
                    <TableCell
                      data-pinned={
                        visibleCells.classification.column.getIsPinned() ||
                        undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.classification.column,
                        10,
                      )}
                      className={pinnedColumnClasses(
                        visibleCells.classification.column,
                        pinnedSurface,
                      )}
                    >
                      <div
                        className="flex items-center gap-2"
                        style={{ paddingLeft: tableRow.depth * 96 }}
                      >
                        {grouped && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label={
                                tableRow.getIsExpanded()
                                  ? "Collapse comparison group"
                                  : "Expand comparison group"
                              }
                              aria-expanded={tableRow.getIsExpanded()}
                              onClick={(event) => {
                                event.stopPropagation();
                                tableRow.toggleExpanded();
                              }}
                            >
                              {tableRow.getIsExpanded() ? (
                                <ChevronDown />
                              ) : (
                                <ChevronRight />
                              )}
                            </Button>
                            <span className="font-mono text-xs font-semibold text-foreground/80">
                              ({candidateCount.toLocaleString()})
                            </span>
                          </>
                        )}
                        <ClassificationBadge row={comparison} />
                        {isLastInspected && (
                          <Badge className="bg-sky-700 text-[0.68rem] text-white hover:bg-sky-700">
                            Last inspected
                          </Badge>
                        )}
                        {containsLastInspected && (
                          <Badge
                            variant="outline"
                            className="border-sky-600 text-[0.68rem] font-semibold text-sky-900 dark:text-sky-100"
                          >
                            Contains last inspected
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                  )}
                  {visibleCells.decision && (
                    <TableCell
                      data-pinned={
                        visibleCells.decision.column.getIsPinned() || undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.decision.column,
                        10,
                      )}
                      className={pinnedColumnClasses(
                        visibleCells.decision.column,
                        pinnedSurface,
                      )}
                    >
                      <ReviewDecisionCell
                        row={comparison}
                        disabled={grouped}
                        onReview={onReview}
                      />
                    </TableCell>
                  )}
                  {visibleCells.oldProtein && (
                    <TableCell
                      data-pinned={
                        visibleCells.oldProtein.column.getIsPinned() ||
                        undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.oldProtein.column,
                        10,
                      )}
                      className={pinnedColumnClasses(
                        visibleCells.oldProtein.column,
                        pinnedSurface,
                      )}
                    >
                      <div
                        className="flex min-w-0 items-start gap-2"
                        style={{
                          paddingLeft: grouped
                            ? tableRow.depth * 10
                            : Math.max(0, tableRow.depth - 1) * 12,
                        }}
                      >
                        {!grouped && tableRow.depth > 0 && (
                          <span className="mt-0.5 text-muted-foreground">
                            ↳
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <span className="select-text truncate font-mono text-xs font-semibold">
                              {sides.oldProtein?.accessions[0] ??
                                "No Old candidate"}
                            </span>
                            {sides.oldProtein && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="shrink-0"
                                aria-label={`Copy Old accession ${sides.oldProtein.accessions[0]}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  void navigator.clipboard.writeText(
                                    sides.oldProtein!.accessions.join("\n"),
                                  );
                                  toast.success("Old accessions copied");
                                }}
                              >
                                <Copy />
                              </Button>
                            )}
                          </div>
                          <TruncatedText
                            text={
                              sides.oldProtein?.descriptions[0] ??
                              "No Old protein record"
                            }
                            className="mt-0.5 max-w-52 text-xs text-muted-foreground"
                          />
                          {grouped && (
                            <p className="mt-1 text-[0.7rem] font-medium text-foreground/70">
                              {groupingLabels[
                                tableRow.groupingColumnId ?? ""
                              ] ?? "Group"}{" "}
                              · {candidateCount.toLocaleString()} candidate
                              {candidateCount === 1 ? "" : "s"}
                            </p>
                          )}
                        </div>
                      </div>
                    </TableCell>
                  )}
                  {visibleCells.newProtein && (
                    <TableCell
                      data-pinned={
                        visibleCells.newProtein.column.getIsPinned() ||
                        undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.newProtein.column,
                        10,
                      )}
                      className={pinnedColumnClasses(
                        visibleCells.newProtein.column,
                        pinnedSurface,
                      )}
                    >
                      <div className="flex items-center gap-1">
                        <span className="select-text truncate font-mono text-xs">
                          {sides.newProtein?.accessions[0] ??
                            "No New candidate"}
                        </span>
                        {sides.newProtein && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className="shrink-0"
                            aria-label={`Copy New accession ${sides.newProtein.accessions[0]}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              void navigator.clipboard.writeText(
                                sides.newProtein!.accessions.join("\n"),
                              );
                              toast.success("New accessions copied");
                            }}
                          >
                            <Copy />
                          </Button>
                        )}
                      </div>
                      <TruncatedText
                        text={
                          sides.newProtein
                            ? `${sides.newProtein.length.toLocaleString()} aa · ${sides.newProtein.descriptions[0] ?? ""}`
                            : "—"
                        }
                        className="mt-0.5 max-w-52 text-xs text-muted-foreground"
                      />
                      {grouped && (
                        <p className="mt-1 text-[0.7rem] font-medium text-primary">
                          Best candidate under current sort
                        </p>
                      )}
                    </TableCell>
                  )}
                  {visibleCells.peptideMatch && (
                    <TableCell
                      data-pinned={
                        visibleCells.peptideMatch.column.getIsPinned() ||
                        undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.peptideMatch.column,
                        10,
                      )}
                      className={cn(
                        "text-right",
                        pinnedColumnClasses(
                          visibleCells.peptideMatch.column,
                          pinnedSurface,
                        ),
                      )}
                    >
                      <PeptideMatchCell row={comparison} />
                    </TableCell>
                  )}
                  {visibleCells.identity && (
                    <TableCell
                      data-pinned={
                        visibleCells.identity.column.getIsPinned() || undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.identity.column,
                        10,
                      )}
                      className={cn(
                        "text-right font-mono text-xs tabular-nums",
                        pinnedColumnClasses(
                          visibleCells.identity.column,
                          pinnedSurface,
                        ),
                      )}
                    >
                      {comparison.metrics
                        ? `${formatNumber(comparison.metrics.identity, 1)}%`
                        : "—"}
                    </TableCell>
                  )}
                  {visibleCells.candidateEvidence && (
                    <TableCell
                      className={pinnedColumnClasses(
                        visibleCells.candidateEvidence.column,
                        pinnedSurface,
                      )}
                    >
                      <p className="text-[0.68rem]">
                        {comparison.metrics?.hsps.length ?? 0} HSP
                        {(comparison.metrics?.hsps.length ?? 0) === 1
                          ? ""
                          : "s"}
                      </p>
                      <p className="mt-0.5 max-w-36 text-[0.7rem] text-foreground/70">
                        {comparison.exact
                          ? "Exact full sequence"
                          : comparison.candidateBasis
                              .map((basis) =>
                                basis === "shared-peptide"
                                  ? "Shared peptide"
                                  : basis === "blast-old-to-new"
                                    ? "Old→New"
                                    : "New→Old",
                              )
                              .join(" · ") || "Unmatched"}
                      </p>
                    </TableCell>
                  )}
                  {visibleCells.coverage && (
                    <TableCell
                      data-pinned={
                        visibleCells.coverage.column.getIsPinned() || undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.coverage.column,
                        10,
                      )}
                      className={cn(
                        "text-right",
                        pinnedColumnClasses(
                          visibleCells.coverage.column,
                          pinnedSurface,
                        ),
                      )}
                    >
                      <CoverageCell row={comparison} />
                    </TableCell>
                  )}
                  {visibleCells.actions && (
                    <TableCell
                      data-pinned={
                        visibleCells.actions.column.getIsPinned() || undefined
                      }
                      style={pinnedColumnStyles(
                        visibleCells.actions.column,
                        10,
                      )}
                      className={pinnedColumnClasses(
                        visibleCells.actions.column,
                        pinnedSurface,
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        {grouped ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={(event) => {
                              event.stopPropagation();
                              onSelect(comparison);
                            }}
                          >
                            Inspect best
                          </Button>
                        ) : (
                          <>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={(event) => {
                                event.stopPropagation();
                                onSelect(comparison);
                              }}
                            >
                              Inspect
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={!sides.oldProtein || !sides.newProtein}
                              onClick={(event) => {
                                event.stopPropagation();
                                setSequenceRow(comparison);
                              }}
                            >
                              <Maximize2 />
                              Full Sequence
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {!table.getRowModel().rows.length && (
              <TableRow>
                <TableCell
                  colSpan={table.getVisibleLeafColumns().length}
                  className="h-32 text-center text-muted-foreground"
                >
                  No proteins match these filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col items-start justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <span>
            Page {table.state.pagination.pageIndex + 1} of{" "}
            {Math.max(1, table.getPageCount())}
          </span>
          <span className="hidden sm:inline">·</span>
          <span className="hidden sm:inline">
            {groupedTopLevelCount
              ? `${(
                  table.state.pagination.pageIndex *
                    table.state.pagination.pageSize +
                  1
                ).toLocaleString()}–${Math.min(
                  (table.state.pagination.pageIndex + 1) *
                    table.state.pagination.pageSize,
                  groupedTopLevelCount,
                ).toLocaleString()} of ${groupedTopLevelCount.toLocaleString()} ${pageUnit}`
              : `0 ${pageUnit}`}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="mr-1 hidden sm:inline">
            <HelpLabel tooltip="Sets the number of top-level groups shown on each page; expanded child candidates stay with their parent and can temporarily exceed this number. When grouping is off, it controls comparison rows instead.">
              Rows
            </HelpLabel>
          </span>
          <Select
            value={String(table.state.pagination.pageSize)}
            onValueChange={(value) => table.setPageSize(Number(value))}
          >
            <SelectTrigger
              size="sm"
              className="w-16"
              aria-label="Rows per page"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {[25, 50, 100].map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            disabled={!table.getCanPreviousPage()}
            onClick={() => table.previousPage()}
          >
            <ArrowLeft />
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!table.getCanNextPage()}
            onClick={() => table.nextPage()}
          >
            Next
            <ArrowRight />
          </Button>
        </div>
      </div>

      {sequenceRow && sequenceSides && (
        <FullSequenceDialog
          open
          onOpenChange={(open) => {
            if (!open) setSequenceRow(undefined);
          }}
          alignment={buildNormalizedAlignment(sequenceRow)}
          oldProtein={sequenceSides.oldProtein}
          newProtein={sequenceSides.newProtein}
          hsps={sequenceRow.metrics?.hsps}
        />
      )}
    </Card>
  );
}
