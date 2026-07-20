import { useState } from "react";
import {
  columnFacetingFeature,
  columnFilteringFeature,
  constructFilterFn,
  createColumnHelper,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_arrHas,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import type { Column, ReactTable } from "@tanstack/react-table";
import {
  AlignLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowDown,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  Database,
  Dna,
  FileDown,
  FileJson,
  Filter,
  FlaskConical,
  GitCompareArrows,
  HardDrive,
  LoaderCircle,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ModeToggle } from "@/components/mode-toggle";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { applyProjectSettings } from "@/lib/domain";
import {
  getSimilarityBucket,
  similarityBucketLabels,
  similarityBucketOrder,
} from "@/lib/similarity-buckets";
import type { SimilarityBucket } from "@/lib/similarity-buckets";
import type {
  AnalysisSettings,
  ComparisonProject,
  ComparisonRow,
  ReviewStatus,
} from "@/lib/domain";

const similarityBucketFilter = constructFilterFn({
  resolveDataValue: getSimilarityBucket,
  filter: (bucket, selectedBuckets: ReadonlyArray<SimilarityBucket>) =>
    selectedBuckets.includes(bucket),
  autoRemove: (selectedBuckets: ReadonlyArray<SimilarityBucket>) =>
    selectedBuckets.length === 0,
});

const proteinSearchFilter = constructFilterFn({
  resolveFilterValue: (value) =>
    String(value ?? "")
      .trim()
      .toLowerCase(),
  filter: (_value, query: string, row) => {
    const protein = row.original as ComparisonRow;
    return [
      classificationLabels[protein.classification],
      protein.source.accessions.join(" "),
      protein.source.descriptions.join(" "),
      protein.source.preferredNames.join(" "),
      protein.target?.accessions.join(" ") ?? "",
      protein.target?.descriptions.join(" ") ?? "",
      protein.target?.preferredNames.join(" ") ?? "",
    ]
      .join(" ")
      .toLowerCase()
      .includes(query);
  },
  autoRemove: (value) => String(value ?? "").trim() === "",
});

const features = tableFeatures({
  columnFacetingFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    basic: sortFn_basic,
  },
});
const columnHelper = createColumnHelper<typeof features, ComparisonRow>();
const columns = columnHelper.columns([
  columnHelper.accessor("classification", {
    header: "Assessment",
    filterFn: filterFn_arrHas,
    sortFn: "alphanumeric",
    getUniqueValues: (row) => [row.classification],
    enableGlobalFilter: true,
  }),
  columnHelper.accessor((row) => row.source.accessions[0] ?? "—", {
    id: "source",
    header: "Source protein",
    filterFn: filterFn_arrHas,
    sortFn: "alphanumeric",
    enableGlobalFilter: false,
  }),
  columnHelper.accessor((row) => row.target?.accessions[0] ?? "No match", {
    id: "target",
    header: "Best match",
    filterFn: filterFn_arrHas,
    sortFn: "alphanumeric",
    enableGlobalFilter: false,
  }),
  columnHelper.accessor((row) => row.metrics?.identity, {
    id: "identity",
    header: "Identity",
    filterFn: similarityBucketFilter,
    getUniqueValues: (row) => [getSimilarityBucket(row.metrics?.identity)],
    sortFn: "basic",
    sortDescFirst: true,
    sortUndefined: "last",
    enableGlobalFilter: false,
  }),
  columnHelper.accessor((row) => row.metrics?.queryCoverage, {
    id: "coverage",
    header: "Coverage",
    filterFn: similarityBucketFilter,
    getUniqueValues: (row) => [getSimilarityBucket(row.metrics?.queryCoverage)],
    sortFn: "basic",
    sortDescFirst: true,
    sortUndefined: "last",
    enableGlobalFilter: false,
  }),
  columnHelper.accessor("mappablePeptideCount", {
    header: "Peptides",
    sortFn: "basic",
    sortDescFirst: true,
    enableColumnFilter: false,
    enableGlobalFilter: false,
  }),
  columnHelper.display({
    id: "open",
    header: "",
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
  }),
]);

const classificationLabels = {
  exact: "Exact",
  "likely-equivalent": "Likely equivalent",
  related: "Related",
  unique: "Potentially unique",
} as const;

const classificationStyles = {
  exact:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  "likely-equivalent":
    "border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-300",
  related:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  unique:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
} as const;

const classificationOrder = ["exact", "likely-equivalent", "related", "unique"];

type ProteinTable = ReactTable<typeof features, ComparisonRow>;

function FacetedColumnFilter<TValue>({
  table,
  column,
  label,
  formatValue = (value) => value,
  optionOrder,
  searchable = true,
}: {
  table: ProteinTable;
  column: Column<typeof features, ComparisonRow, TValue>;
  label: string;
  formatValue?: (value: string) => string;
  optionOrder?: ReadonlyArray<string>;
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");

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
        };

        return (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  size="sm"
                  variant={selected.size ? "secondary" : "outline"}
                  className="max-w-52 justify-between"
                />
              }
            >
              <Filter />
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
                              : "border-input",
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
                        <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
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
                <span className="text-[10px] text-muted-foreground">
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

const chartConfig = {
  value: { label: "Proteins", color: "var(--chart-2)" },
} satisfies ChartConfig;

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function ClassificationBadge({ row }: { row: ComparisonRow }) {
  return (
    <Badge
      variant="outline"
      className={cn("font-medium", classificationStyles[row.classification])}
    >
      {classificationLabels[row.classification]}
    </Badge>
  );
}

function MetricCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: number;
  detail: string;
  tone: "slate" | "emerald" | "blue" | "violet";
}) {
  const tones = {
    slate: "bg-slate-900 text-white",
    emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    blue: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
    violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  };
  return (
    <Card className="gap-4 shadow-none">
      <CardContent className="flex items-start justify-between pt-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            {label}
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
            {formatNumber(value)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-xl",
            tones[tone],
          )}
        >
          {tone === "slate" ? (
            <Database className="size-4" />
          ) : tone === "emerald" ? (
            <Check className="size-4" />
          ) : tone === "blue" ? (
            <Dna className="size-4" />
          ) : (
            <Sparkles className="size-4" />
          )}
        </span>
      </CardContent>
    </Card>
  );
}

function ThresholdControl({
  label,
  value,
  onChange,
  suffix = "%",
  max = 100,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  max?: number;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-xs text-muted-foreground">{label}</Label>
        <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold tabular-nums">
          {formatNumber(value)}
          {suffix}
        </span>
      </div>
      <Slider
        value={[value]}
        min={0}
        max={max}
        step={1}
        onValueChange={(values) =>
          onChange(Array.isArray(values) ? (values[0] ?? value) : values)
        }
      />
    </div>
  );
}

function SettingsPanel({
  settings,
  onChange,
}: {
  settings: AnalysisSettings;
  onChange: (settings: AnalysisSettings) => void;
}) {
  const set = <TKey extends keyof AnalysisSettings>(
    key: TKey,
    value: AnalysisSettings[TKey],
  ) => onChange({ ...settings, [key]: value });
  return (
    <Card className="h-fit gap-5 shadow-none xl:sticky xl:top-5">
      <CardHeader className="border-b">
        <div className="flex items-center gap-2">
          <Settings2 className="size-4 text-primary" />
          <CardTitle>Sensitivity</CardTitle>
        </div>
        <CardDescription>
          Adjust the evidence gates. Results recalculate immediately.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-4">
          <p className="text-xs font-semibold tracking-[0.12em] uppercase">
            Sequence evidence
          </p>
          <ThresholdControl
            label="Identity"
            value={settings.identityThreshold}
            onChange={(value) => set("identityThreshold", value)}
          />
          <ThresholdControl
            label="Query coverage"
            value={settings.queryCoverageThreshold}
            onChange={(value) => set("queryCoverageThreshold", value)}
          />
          <ThresholdControl
            label="Target coverage"
            value={settings.targetCoverageThreshold}
            onChange={(value) => set("targetCoverageThreshold", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">Require every sequence gate</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Off means any gate may pass.
              </p>
            </div>
            <Switch
              checked={settings.requireAllSequenceGates}
              onCheckedChange={(value) => set("requireAllSequenceGates", value)}
            />
          </div>
        </div>
        <Separator />
        <div className="space-y-4">
          <p className="text-xs font-semibold tracking-[0.12em] uppercase">
            Peptide evidence
          </p>
          <ThresholdControl
            label="Mappable peptides"
            value={settings.minimumMappablePeptides}
            max={15}
            suffix=""
            onChange={(value) => set("minimumMappablePeptides", value)}
          />
          <ThresholdControl
            label="Mappable fraction"
            value={settings.minimumMappablePercent}
            onChange={(value) => set("minimumMappablePercent", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">Proteotypic peptides only</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Use peptides mapping to one detected sequence.
              </p>
            </div>
            <Switch
              checked={settings.proteotypicOnly}
              onCheckedChange={(value) => set("proteotypicOnly", value)}
            />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">Require both peptide gates</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Off means count or percentage may pass.
              </p>
            </div>
            <Switch
              checked={settings.requireAllPeptideGates}
              onCheckedChange={(value) => set("requireAllPeptideGates", value)}
            />
          </div>
        </div>
        <Alert className="border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
          <CircleAlert />
          <AlertTitle>Balanced preset</AlertTitle>
          <AlertDescription>
            90% identity, 80% coverage on both sequences, and ≥3 mapped peptides
            covering ≥50%.
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  );
}

function SequenceAlignment({ row }: { row: ComparisonRow }) {
  const [view, setView] = useState<"alignment" | "diff">("alignment");
  if (!row.target)
    return (
      <p className="text-sm text-muted-foreground">
        No candidate sequence was found in the opposite database.
      </p>
    );

  type ChangeType = "match" | "substitution" | "insertion" | "deletion";
  type PeptideCoverage = {
    mapped: boolean;
    unmapped: boolean;
    proteotypic: boolean;
  };
  type AlignmentColumn = {
    query: string;
    target: string;
    type: ChangeType;
    queryPosition?: number;
    targetPosition?: number;
    peptide?: PeptideCoverage;
  };

  const coreQuery = row.metrics?.queryAligned;
  const coreTarget = row.metrics?.targetAligned;
  let query = row.source.sequence;
  let target = row.target.sequence;
  if (coreQuery && coreTarget) {
    const queryPrefix = row.source.sequence.slice(
      0,
      Math.max(0, (row.metrics?.queryStart ?? 1) - 1),
    );
    const targetPrefix = row.target.sequence.slice(
      0,
      Math.max(0, (row.metrics?.targetStart ?? 1) - 1),
    );
    const prefixLength = Math.max(queryPrefix.length, targetPrefix.length);
    const querySuffix = row.source.sequence.slice(
      row.metrics?.queryEnd ?? row.source.length,
    );
    const targetSuffix = row.target.sequence.slice(
      row.metrics?.targetEnd ?? row.target.length,
    );
    const suffixLength = Math.max(querySuffix.length, targetSuffix.length);
    query =
      queryPrefix.padStart(prefixLength, "-") +
      coreQuery +
      querySuffix.padEnd(suffixLength, "-");
    target =
      targetPrefix.padStart(prefixLength, "-") +
      coreTarget +
      targetSuffix.padEnd(suffixLength, "-");
  }
  const alignmentLength = Math.max(query.length, target.length);
  const peptideByPosition = new Map<number, PeptideCoverage>();
  for (const peptide of row.source.peptides) {
    const maps = row.target.sequence.includes(peptide.sequence);
    for (let position = peptide.start; position <= peptide.end; position += 1) {
      const current = peptideByPosition.get(position) ?? {
        mapped: false,
        unmapped: false,
        proteotypic: false,
      };
      peptideByPosition.set(position, {
        mapped: current.mapped || maps,
        unmapped: current.unmapped || !maps,
        proteotypic: current.proteotypic || peptide.proteotypic,
      });
    }
  }

  let queryPosition = 0;
  let targetPosition = 0;
  const alignmentColumns: AlignmentColumn[] = [];
  for (let index = 0; index < alignmentLength; index += 1) {
    const queryResidue = query[index] ?? "-";
    const targetResidue = target[index] ?? "-";
    if (queryResidue !== "-") queryPosition += 1;
    if (targetResidue !== "-") targetPosition += 1;
    const type: ChangeType =
      queryResidue === targetResidue
        ? "match"
        : queryResidue === "-"
          ? "insertion"
          : targetResidue === "-"
            ? "deletion"
            : "substitution";
    alignmentColumns.push({
      query: queryResidue,
      target: targetResidue,
      type,
      queryPosition: queryResidue === "-" ? undefined : queryPosition,
      targetPosition: targetResidue === "-" ? undefined : targetPosition,
      peptide:
        queryResidue === "-" ? undefined : peptideByPosition.get(queryPosition),
    });
  }

  const runs: Array<{ type: ChangeType; columns: AlignmentColumn[] }> = [];
  for (const column of alignmentColumns) {
    const previous = runs.at(-1);
    if (previous?.type === column.type) previous.columns.push(column);
    else runs.push({ type: column.type, columns: [column] });
  }
  const counts = alignmentColumns.reduce(
    (total, column) => ({ ...total, [column.type]: total[column.type] + 1 }),
    { match: 0, substitution: 0, insertion: 0, deletion: 0 },
  );
  const conservedBlocks = runs.filter((run) => run.type === "match").length;
  const sourceLabel = row.sourceSide === "old" ? "Old" : "New";
  const targetLabel = row.sourceSide === "old" ? "New" : "Old";
  const width = 72;
  const lines: AlignmentColumn[][] = [];
  for (let index = 0; index < alignmentColumns.length; index += width) {
    lines.push(alignmentColumns.slice(index, index + width));
  }
  const firstRun = runs[0];
  const lastRun = runs.at(-1);
  const terminalSummary = [
    firstRun.type === "insertion"
      ? `+${firstRun.columns.length} aa target N-terminal extension`
      : firstRun.type === "deletion"
        ? `${firstRun.columns.length} aa absent from target N-terminus`
        : undefined,
    lastRun !== firstRun && lastRun?.type === "insertion"
      ? `+${lastRun.columns.length} aa target C-terminal extension`
      : lastRun !== firstRun && lastRun?.type === "deletion"
        ? `${lastRun.columns.length} aa absent from target C-terminus`
        : undefined,
  ].filter(Boolean);

  const residueClass = (
    column: AlignmentColumn,
    sequence: "query" | "target",
  ) =>
    cn(
      "inline-block w-[1ch] rounded-[1px] text-center",
      column.type === "match" && "text-foreground/75",
      column.type === "substitution" &&
        "bg-rose-500/10 text-rose-700 dark:text-rose-300",
      column.type === "insertion" &&
        sequence === "target" &&
        "bg-sky-500/10 text-sky-700 dark:text-sky-300",
      column.type === "deletion" &&
        sequence === "query" &&
        "bg-violet-500/10 text-violet-700 dark:text-violet-300",
    );

  const positionRange = (
    changeColumns: AlignmentColumn[],
    sequence: "query" | "target",
  ) => {
    const positions = changeColumns
      .map((column) =>
        sequence === "query" ? column.queryPosition : column.targetPosition,
      )
      .filter((position): position is number => position != null);
    if (!positions.length) return "gap";
    return positions[0] === positions.at(-1)
      ? String(positions[0])
      : `${positions[0]}–${positions.at(-1)}`;
  };

  const changeRuns = runs.filter((run) => run.type !== "match");
  const truncate = (sequence: string) =>
    sequence.length > 160 ? `${sequence.slice(0, 157)}…` : sequence;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-muted/20 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <p className="text-sm font-semibold">Change profile</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {terminalSummary.length
                ? terminalSummary.join(" · ")
                : `${counts.match.toLocaleString()} conserved residues across ${conservedBlocks} block${conservedBlocks === 1 ? "" : "s"}`}
            </p>
          </div>
          <div className="flex rounded-lg border bg-background p-1">
            <Button
              size="sm"
              variant={view === "alignment" ? "secondary" : "ghost"}
              onClick={() => setView("alignment")}
            >
              <AlignLeft /> Alignment
            </Button>
            <Button
              size="sm"
              variant={view === "diff" ? "secondary" : "ghost"}
              onClick={() => setView("diff")}
            >
              <GitCompareArrows /> Diff
            </Button>
          </div>
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
          {runs.map((run, index) => (
            <span
              key={`${run.type}-${index}`}
              title={`${run.type}: ${run.columns.length} aligned positions`}
              className={cn(
                "min-w-px",
                run.type === "match" && "bg-muted-foreground/45",
                run.type === "substitution" && "bg-rose-500/70",
                run.type === "insertion" && "bg-sky-500/70",
                run.type === "deletion" && "bg-violet-500/70",
              )}
              style={{ flexGrow: run.columns.length }}
            />
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
          <Badge variant="outline">{counts.match} exact</Badge>
          <Badge
            className="border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            variant="outline"
          >
            {counts.substitution} substitutions
          </Badge>
          <Badge
            className="border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            variant="outline"
          >
            +{counts.insertion} in target
          </Badge>
          <Badge
            className="border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300"
            variant="outline"
          >
            −{counts.deletion} from target
          </Badge>
        </div>
      </div>

      {view === "alignment" ? (
        <div className="overflow-x-auto rounded-xl border bg-card p-4 text-card-foreground">
          <div className="mb-4 flex min-w-[720px] flex-wrap gap-x-5 gap-y-2 border-b pb-3 text-[10px] text-muted-foreground">
            <span>
              <i className="mr-1.5 inline-block size-2 rounded-sm bg-rose-500/60" />
              Substitution
            </span>
            <span>
              <i className="mr-1.5 inline-block size-2 rounded-sm bg-sky-500/60" />
              Target insertion
            </span>
            <span>
              <i className="mr-1.5 inline-block size-2 rounded-sm bg-violet-500/60" />
              Target deletion
            </span>
            <span>
              <i className="mr-1.5 inline-block h-px w-2 bg-emerald-500" />
              Mapped peptide
            </span>
            <span>
              <i className="mr-1.5 inline-block h-px w-2 bg-amber-500" />
              Unmapped peptide
            </span>
            <span>
              <i className="mr-1.5 inline-block h-0.5 w-2 bg-cyan-500" />
              Proteotypic
            </span>
          </div>
          <div className="space-y-4">
            {lines.slice(0, 30).map((line, lineIndex) => {
              const queryStart = line.find(
                (column) => column.queryPosition,
              )?.queryPosition;
              const targetStart = line.find(
                (column) => column.targetPosition,
              )?.targetPosition;
              return (
                <div
                  key={lineIndex}
                  className="min-w-[720px] font-mono text-[11px] leading-[1.05rem]"
                >
                  <div className="flex gap-3">
                    <span className="w-20 shrink-0 text-right text-muted-foreground">
                      {sourceLabel} {queryStart ?? "—"}
                    </span>
                    <span>
                      {line.map((column, index) => (
                        <span
                          key={index}
                          className={residueClass(column, "query")}
                        >
                          {column.query}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div className="flex gap-3 text-muted-foreground/30">
                    <span className="w-20 shrink-0" />
                    <span>
                      {line
                        .map((column) =>
                          column.type === "match"
                            ? "|"
                            : column.type === "substitution"
                              ? "·"
                              : " ",
                        )
                        .join("")}
                    </span>
                  </div>
                  <div className="flex gap-3">
                    <span className="w-20 shrink-0 text-right text-muted-foreground">
                      {targetLabel} {targetStart ?? "—"}
                    </span>
                    <span>
                      {line.map((column, index) => (
                        <span
                          key={index}
                          className={residueClass(column, "target")}
                        >
                          {column.target}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div className="flex gap-3">
                    <span className="w-20 shrink-0 text-right text-[9px] text-muted-foreground/70">
                      Peptides
                    </span>
                    <span>
                      {line.map((column, index) => (
                        <span
                          key={index}
                          className={cn(
                            "inline-block w-[1ch] text-center",
                            column.peptide?.proteotypic
                              ? "font-semibold text-cyan-600 dark:text-cyan-400"
                              : column.peptide?.mapped
                                ? "text-emerald-600 dark:text-emerald-400"
                                : column.peptide?.unmapped
                                  ? "text-amber-600 dark:text-amber-400"
                                  : "text-border/60",
                          )}
                        >
                          {column.peptide ? "━" : "·"}
                        </span>
                      ))}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {lines.length > 30 && (
            <p className="mt-5 text-xs text-muted-foreground">
              Showing the first 2,160 aligned positions of{" "}
              {alignmentColumns.length.toLocaleString()}.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold">Changed regions</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Matches are collapsed so structural differences remain
                scannable.
              </p>
            </div>
            <Badge variant="secondary">
              {changeRuns.length} change block
              {changeRuns.length === 1 ? "" : "s"}
            </Badge>
          </div>
          {!changeRuns.length && (
            <Alert className="border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <Check />
              <AlertTitle>No sequence changes</AlertTitle>
              <AlertDescription>
                The full aligned protein sequence is identical.
              </AlertDescription>
            </Alert>
          )}
          {changeRuns.map((run, index) => {
            const querySequence = truncate(
              run.columns
                .map((column) => column.query)
                .filter((residue) => residue !== "-")
                .join(""),
            );
            const targetSequence = truncate(
              run.columns
                .map((column) => column.target)
                .filter((residue) => residue !== "-")
                .join(""),
            );
            const label =
              run.type === "insertion"
                ? "Target insertion"
                : run.type === "deletion"
                  ? "Target deletion"
                  : "Substitution";
            return (
              <div key={index} className="overflow-hidden rounded-lg border">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/40 px-3 py-2">
                  <Badge
                    variant="outline"
                    className={cn(
                      run.type === "insertion" &&
                        "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
                      run.type === "deletion" &&
                        "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
                      run.type === "substitution" &&
                        "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
                    )}
                  >
                    {label}
                  </Badge>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    Source {positionRange(run.columns, "query")} · Target{" "}
                    {positionRange(run.columns, "target")}
                  </span>
                </div>
                <div className="space-y-1.5 bg-muted/30 p-3 font-mono text-[11px]">
                  {run.type !== "insertion" && (
                    <div className="flex gap-3 text-violet-700 dark:text-violet-300">
                      <span className="w-12 shrink-0 text-muted-foreground">
                        − {sourceLabel}
                      </span>
                      <span
                        className={cn(
                          run.type === "substitution" &&
                            "text-rose-700 dark:text-rose-300",
                        )}
                      >
                        {querySequence}
                      </span>
                    </div>
                  )}
                  {run.type !== "deletion" && (
                    <div className="flex gap-3 text-sky-700 dark:text-sky-300">
                      <span className="w-12 shrink-0 text-muted-foreground">
                        + {targetLabel}
                      </span>
                      <span
                        className={cn(
                          run.type === "substitution" &&
                            "text-rose-700 dark:text-rose-300",
                        )}
                      >
                        {targetSequence}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <p className="text-[11px] text-muted-foreground">
            {counts.match.toLocaleString()} unchanged residues are collapsed
            across {conservedBlocks} conserved block
            {conservedBlocks === 1 ? "" : "s"}.
          </p>
        </div>
      )}
    </div>
  );
}

function DetailSheet({
  row,
  onClose,
  onReview,
}: {
  row?: ComparisonRow;
  onClose: () => void;
  onReview: (id: string, status: ReviewStatus, note: string) => void;
}) {
  const [draftNote, setDraftNote] = useState("");
  const [draftStatus, setDraftStatus] = useState<ReviewStatus>("unreviewed");
  const currentNote = row?.reviewNote ?? "";
  const currentStatus = row?.reviewStatus ?? "unreviewed";
  const note = draftNote || currentNote;
  const status = draftStatus === "unreviewed" ? currentStatus : draftStatus;
  return (
    <Sheet open={Boolean(row)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-[min(92vw,980px)]! sm:max-w-none!">
        {row && (
          <>
            <SheetHeader className="border-b px-6 py-5">
              <div className="flex items-center gap-2">
                <ClassificationBadge row={row} />
                <Badge variant="secondary">
                  {row.exact
                    ? "Both databases"
                    : `${row.sourceSide === "old" ? "Old" : "New"} source`}
                </Badge>
              </div>
              <SheetTitle className="mt-2 font-mono text-lg">
                {row.source.accessions.join(", ")}
              </SheetTitle>
              <SheetDescription className="line-clamp-2">
                {row.source.descriptions[0] || "No description supplied"}
              </SheetDescription>
            </SheetHeader>
            <ScrollArea className="min-h-0 flex-1 px-6">
              <div className="space-y-6 py-6">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    {
                      label: "Identity",
                      value: `${formatNumber(row.metrics?.identity ?? 0, 1)}%`,
                    },
                    {
                      label: "Query coverage",
                      value: `${formatNumber(row.metrics?.queryCoverage ?? 0, 1)}%`,
                    },
                    {
                      label: "Target coverage",
                      value: `${formatNumber(row.metrics?.targetCoverage ?? 0, 1)}%`,
                    },
                    {
                      label: "Mapped peptides",
                      value: `${row.mappablePeptideCount}/${row.source.peptideCount}`,
                    },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-xl border bg-muted/30 p-3"
                    >
                      <p className="text-[11px] text-muted-foreground">
                        {metric.label}
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">
                        {metric.value}
                      </p>
                    </div>
                  ))}
                </div>
                <Tabs defaultValue="alignment">
                  <TabsList>
                    <TabsTrigger value="alignment">
                      Sequence alignment
                    </TabsTrigger>
                    <TabsTrigger value="peptides">Peptide evidence</TabsTrigger>
                    <TabsTrigger value="metadata">Metadata</TabsTrigger>
                  </TabsList>
                  <TabsContent value="alignment" className="pt-4">
                    <SequenceAlignment row={row} />
                  </TabsContent>
                  <TabsContent value="peptides" className="pt-4">
                    <div className="overflow-hidden rounded-xl border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Peptide</TableHead>
                            <TableHead>Position</TableHead>
                            <TableHead>Maps to target</TableHead>
                            <TableHead>Proteotypic</TableHead>
                            <TableHead className="text-right">Area</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {row.source.peptides.map((peptide) => {
                            const maps =
                              row.target?.sequence.includes(peptide.sequence) ??
                              false;
                            return (
                              <TableRow key={peptide.key}>
                                <TableCell className="font-mono text-xs">
                                  {peptide.sequence}
                                </TableCell>
                                <TableCell>
                                  {peptide.start}–{peptide.end}
                                </TableCell>
                                <TableCell>
                                  {maps ? (
                                    <Badge className="bg-emerald-600">
                                      Maps
                                    </Badge>
                                  ) : (
                                    <Badge variant="secondary">No</Badge>
                                  )}
                                </TableCell>
                                <TableCell>
                                  {peptide.proteotypic ? "Yes" : "Shared"}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {formatNumber(peptide.totalArea)}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  </TabsContent>
                  <TabsContent value="metadata" className="space-y-4 pt-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="rounded-xl border p-4">
                        <p className="text-xs font-semibold tracking-wider uppercase">
                          Source
                        </p>
                        <dl className="mt-3 space-y-2 text-sm">
                          <div>
                            <dt className="text-muted-foreground">Accession</dt>
                            <dd className="font-mono">
                              {row.source.accessions.join(", ")}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Length</dt>
                            <dd>{row.source.length} aa</dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              Preferred name
                            </dt>
                            <dd>
                              {row.source.preferredNames.join(", ") || "—"}
                            </dd>
                          </div>
                        </dl>
                      </div>
                      <div className="rounded-xl border p-4">
                        <p className="text-xs font-semibold tracking-wider uppercase">
                          Best match
                        </p>
                        <dl className="mt-3 space-y-2 text-sm">
                          <div>
                            <dt className="text-muted-foreground">Accession</dt>
                            <dd className="font-mono">
                              {row.target?.accessions.join(", ") ?? "—"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">Length</dt>
                            <dd>
                              {row.target ? `${row.target.length} aa` : "—"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              Description
                            </dt>
                            <dd>{row.target?.descriptions[0] ?? "—"}</dd>
                          </div>
                        </dl>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
                <Separator />
                <div className="space-y-3">
                  <div>
                    <Label>Review decision</Label>
                    <p className="mt-1 text-xs text-muted-foreground">
                      This is analyst interpretation and is kept separate from
                      computed evidence.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        "unreviewed",
                        "equivalent",
                        "different",
                        "needs-review",
                      ] as ReviewStatus[]
                    ).map((option) => (
                      <Button
                        key={option}
                        size="sm"
                        variant={status === option ? "default" : "outline"}
                        onClick={() => setDraftStatus(option)}
                      >
                        {option.replace("-", " ")}
                      </Button>
                    ))}
                  </div>
                  <Textarea
                    value={note}
                    onChange={(event) => setDraftNote(event.target.value)}
                    placeholder="Add rationale, follow-up, or risk-assessment notes…"
                    rows={4}
                  />
                  <Button onClick={() => onReview(row.id, status, note)}>
                    Save review
                  </Button>
                </div>
              </div>
            </ScrollArea>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

export function ProteinDashboard({
  project,
  onProjectChange,
  onExportXlsx,
  onExportJson,
  onNewProject,
  exporting,
  saveState,
  desktopShell = false,
}: {
  project: ComparisonProject;
  onProjectChange: (project: ComparisonProject) => void;
  onExportXlsx: () => void;
  onExportJson: () => void;
  onNewProject: () => void;
  exporting: boolean;
  saveState: "saved" | "saving" | "error";
  desktopShell?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const table = useTable({
    features,
    columns,
    data: project.rows,
    globalFilterFn: proteinSearchFilter,
    initialState: {
      pagination: { pageIndex: 0, pageSize: 25 },
    },
    getRowId: (row) => row.id,
  });
  const filteredRowCount = table.getFilteredRowModel().rows.length;
  const selected = project.rows.find((row) => row.id === selectedId);
  const chartData = [
    { label: "Exact", value: project.counts.both, fill: "#059669" },
    { label: "Old only", value: project.counts.oldOnly, fill: "#64748b" },
    { label: "New only", value: project.counts.newOnly, fill: "#0ea5e9" },
  ];
  const assessmentData = [
    {
      label: "Equivalent",
      value: project.counts.likelyEquivalent,
      fill: "#0891b2",
    },
    { label: "Related", value: project.counts.related, fill: "#d97706" },
    { label: "Unique", value: project.counts.unique, fill: "#e11d48" },
  ];

  const updateSettings = (settings: AnalysisSettings) =>
    onProjectChange(applyProjectSettings(project, settings));
  const review = (id: string, status: ReviewStatus, note: string) => {
    onProjectChange({
      ...project,
      rows: project.rows.map((row) =>
        row.id === id
          ? { ...row, reviewStatus: status, reviewNote: note }
          : row,
      ),
    });
  };

  return (
    <main
      className={cn(
        "w-full px-4 py-5 sm:px-6",
        desktopShell ? "max-w-none" : "mx-auto max-w-[1600px] lg:px-8",
      )}
    >
      {!desktopShell && (
        <div className="mb-5 flex flex-col justify-between gap-4 border-b pb-5 md:flex-row md:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Badge variant="secondary">
                <FlaskConical className="size-3" />
                Comparison complete
              </Badge>
              <Badge
                variant={
                  project.engine.name === "NCBI BLAST+" ? "default" : "outline"
                }
              >
                {project.engine.name}
              </Badge>
              <Badge variant="outline">
                {saveState === "saving" ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : saveState === "error" ? (
                  <CircleAlert className="size-3 text-destructive" />
                ) : (
                  <HardDrive className="size-3" />
                )}
                {saveState === "saving"
                  ? "Saving locally"
                  : saveState === "error"
                    ? "Save failed"
                    : "Saved locally"}
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">
              HCP sequence reconciliation
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Evidence-first comparison of detected proteins and their observed
              peptide support.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ModeToggle />
            <Button variant="outline" onClick={onNewProject}>
              New comparison
            </Button>
            <Button variant="outline" onClick={onExportJson}>
              <FileJson />
              Project JSON
            </Button>
            <Button onClick={onExportXlsx} disabled={exporting}>
              <FileDown />
              {exporting ? "Preparing…" : "Export XLSX"}
            </Button>
          </div>
        </div>
      )}

      {project.engine.name !== "NCBI BLAST+" && (
        <Alert className="mb-5 border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <CircleAlert />
          <AlertTitle>Exploratory alignment engine</AlertTitle>
          <AlertDescription>{project.engine.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Sequence groups"
          value={project.rows.length}
          detail={`${project.oldDatabase.summary.sequenceGroups} Old · ${project.newDatabase.summary.sequenceGroups} New`}
          tone="slate"
        />
        <MetricCard
          label="Exact in both"
          value={project.counts.both}
          detail="Identical full protein sequence"
          tone="emerald"
        />
        <MetricCard
          label="Likely equivalent"
          value={project.counts.likelyEquivalent}
          detail="Passes sequence and peptide gates"
          tone="blue"
        />
        <MetricCard
          label="Potentially unique"
          value={project.counts.unique}
          detail="Fails current equivalence gates"
          tone="violet"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="gap-4 shadow-none">
          <CardHeader>
            <CardTitle>Database partition</CardTitle>
            <CardDescription>
              Full-sequence identity before approximate matching.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ left: 10, right: 28 }}
              >
                <CartesianGrid horizontal={false} />
                <YAxis
                  dataKey="label"
                  type="category"
                  tickLine={false}
                  axisLine={false}
                  width={68}
                />
                <XAxis type="number" hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={5} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
        <Card className="gap-4 shadow-none">
          <CardHeader>
            <CardTitle>Unmatched sequence assessment</CardTitle>
            <CardDescription>
              Classification under the current evidence thresholds.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart data={assessmentData} margin={{ left: 0, right: 6 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card className="min-w-0 gap-0 overflow-hidden shadow-none">
          <CardHeader className="border-b">
            <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
              <div>
                <CardTitle>Protein comparisons</CardTitle>
                <CardDescription>
                  {formatNumber(filteredRowCount)} of{" "}
                  {formatNumber(project.rows.length)} sequence groups · select a
                  row to inspect evidence
                </CardDescription>
              </div>
              <div className="relative">
                <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={String(table.state.globalFilter ?? "")}
                  onChange={(event) =>
                    table.setGlobalFilter(event.target.value)
                  }
                  placeholder="Search accession or description"
                  className="w-full pl-8 sm:w-80"
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
              <FacetedColumnFilter
                table={table}
                column={table.getColumn("classification")!}
                label="Assessment"
                optionOrder={classificationOrder}
                formatValue={(value) =>
                  classificationLabels[
                    value as keyof typeof classificationLabels
                  ]
                }
              />
              <FacetedColumnFilter
                table={table}
                column={table.getColumn("source")!}
                label="Source protein"
              />
              <FacetedColumnFilter
                table={table}
                column={table.getColumn("target")!}
                label="Best match"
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
                  Clear all
                </Button>
              )}
              <span className="ml-auto hidden text-[10px] text-muted-foreground xl:inline">
                Facet counts update with the other active filters
              </span>
            </div>
          </CardHeader>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((group) => (
                  <TableRow key={group.id}>
                    {group.headers.map((header) => (
                      <TableHead
                        key={header.id}
                        className={cn(
                          header.id === "identity" ||
                            header.id === "coverage" ||
                            header.id === "mappablePeptideCount"
                            ? "text-right"
                            : "",
                        )}
                      >
                        {header.isPlaceholder ? null : header.column.getCanSort() ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={cn(
                              "-mx-2 font-medium",
                              header.id === "identity" ||
                                header.id === "coverage" ||
                                header.id === "mappablePeptideCount"
                                ? "ml-auto"
                                : "",
                            )}
                            title="Sort this column; hold Shift for multi-sort"
                            onClick={(event) =>
                              header.column.toggleSorting(
                                undefined,
                                event.shiftKey,
                              )
                            }
                          >
                            <table.FlexRender header={header} />
                            {header.column.getIsSorted() === "asc" ? (
                              <ArrowUp />
                            ) : header.column.getIsSorted() === "desc" ? (
                              <ArrowDown />
                            ) : (
                              <ArrowUpDown className="text-muted-foreground/60" />
                            )}
                            {header.column.getIsSorted() &&
                              table.state.sorting.length > 1 && (
                                <span className="font-mono text-[9px] text-muted-foreground">
                                  {header.column.getSortIndex() + 1}
                                </span>
                              )}
                          </Button>
                        ) : (
                          <table.FlexRender header={header} />
                        )}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((tableRow) => {
                  const row = tableRow.original;
                  return (
                    <TableRow
                      key={row.id}
                      onClick={() => setSelectedId(row.id)}
                      className="cursor-pointer"
                    >
                      <TableCell>
                        <ClassificationBadge row={row} />
                      </TableCell>
                      <TableCell>
                        <p className="max-w-48 truncate font-mono text-xs font-semibold">
                          {row.source.accessions[0]}
                        </p>
                        <p className="mt-0.5 max-w-48 truncate text-xs text-muted-foreground">
                          {row.source.descriptions[0]}
                        </p>
                      </TableCell>
                      <TableCell>
                        <p className="max-w-48 truncate font-mono text-xs">
                          {row.target?.accessions[0] ?? "No candidate"}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {row.target ? `${row.target.length} aa` : "—"}
                        </p>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {row.metrics
                          ? `${formatNumber(row.metrics.identity, 1)}%`
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto w-24">
                          <div className="mb-1 flex justify-between text-[10px] text-muted-foreground">
                            <span>Q</span>
                            <span>
                              {formatNumber(row.metrics?.queryCoverage ?? 0)}%
                            </span>
                          </div>
                          <Progress value={row.metrics?.queryCoverage ?? 0} />
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {row.mappablePeptideCount}/{row.source.peptideCount}
                      </TableCell>
                      <TableCell>
                        <ChevronRight className="size-4 text-muted-foreground" />
                      </TableCell>
                    </TableRow>
                  );
                })}
                {!table.getRowModel().rows.length && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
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
                {filteredRowCount
                  ? `${(
                      table.state.pagination.pageIndex *
                        table.state.pagination.pageSize +
                      1
                    ).toLocaleString()}–${Math.min(
                      (table.state.pagination.pageIndex + 1) *
                        table.state.pagination.pageSize,
                      filteredRowCount,
                    ).toLocaleString()} of ${filteredRowCount.toLocaleString()}`
                  : "0 results"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="mr-1 hidden sm:inline">Rows</span>
              <Select
                value={String(table.state.pagination.pageSize)}
                onValueChange={(value) => table.setPageSize(Number(value))}
              >
                <SelectTrigger size="sm" className="w-16">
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
        </Card>
        <SettingsPanel settings={project.settings} onChange={updateSettings} />
      </div>
      <DetailSheet
        row={selected}
        onClose={() => setSelectedId(undefined)}
        onReview={review}
      />
    </main>
  );
}
