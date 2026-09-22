import { useEffect, useMemo, useState } from "react";
import {
  AlignLeft,
  Check,
  Download,
  GitCompareArrows,
  LoaderCircle,
  Maximize2,
  Minus,
  Plus,
} from "lucide-react";

import { FullSequenceDialog } from "@/components/full-sequence-dialog";
import { HelpLabel } from "@/components/help-tooltip";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  buildNormalizedAlignment,
  buildBlastHspAlignment,
  buildAlignmentFromStrings,
  normalizeComparisonSides,
} from "@/lib/comparison-view";
import { buildRefinedAlignment } from "@shared/refined-alignment";
import { buildAlignmentFigureSvg } from "@/lib/alignment-svg";
import { cn } from "@/lib/utils";
import type {
  AlignmentChangeType,
  NormalizedAlignmentColumn,
} from "@/lib/comparison-view";
import type {
  ComparisonProject,
  ComparisonRow,
  PairAlignmentRescue,
} from "@/lib/domain";
import {
  isAlignmentResultCurrent,
  summarizeSavedAlignment,
} from "@shared/alignment-rescue";
import { alignmentQualityWarnings } from "@shared/alignment-quality";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function changeStyle(type: AlignmentChangeType) {
  return cn(
    type === "match" && "bg-muted-foreground/40",
    type === "substitution" && "bg-rose-500/70",
    type === "only-old" && "bg-violet-500/70",
    type === "only-new" && "bg-sky-500/70",
  );
}

function residueClass(
  column: NormalizedAlignmentColumn,
  sequence: "old" | "new",
) {
  return cn(
    "inline-block w-[1ch] rounded-[1px] text-center",
    column.type === "match" && "text-foreground/75",
    column.type === "substitution" &&
      "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    column.type === "only-old" &&
      sequence === "old" &&
      "bg-violet-500/10 text-violet-700 dark:text-violet-300",
    column.type === "only-new" &&
      sequence === "new" &&
      "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  );
}

function methodLabel(method: "sensitive-blast" | "peptide-anchored") {
  return method === "sensitive-blast" ? "Sensitive BLAST" : "Peptide-anchored";
}

const parameterLabels: Record<string, string> = {
  task: "Task",
  matrix: "Matrix",
  wordSize: "Word size",
  gapOpen: "Gap open",
  gapExtend: "Gap extend",
  seg: "Low-complexity filter",
  compositionBasedStatistics: "Composition statistics",
  eValue: "E-value threshold",
  maximumTargetSequences: "Maximum targets",
  useSmithWatermanTraceback: "Smith–Waterman traceback",
  terminalGapPenalty: "Terminal gap penalty",
  anchorType: "Anchors",
};

function directionLabel(
  direction: "old-to-new" | "new-to-old" | "pairwise" | undefined,
  labels: { old: string; new: string },
  sensitive: boolean,
) {
  if (sensitive || direction === "pairwise")
    return `${labels.old} query → ${labels.new} subject`;
  if (direction === "old-to-new")
    return `${labels.old} query → ${labels.new} database`;
  if (direction === "new-to-old")
    return `${labels.new} query → ${labels.old} database`;
  return "No BLAST direction recorded";
}

export function SequenceAlignment({
  row,
  rescue,
  onRunRescue,
  onSavePreferred,
  onExportFigure,
  standardEngine,
  databaseLabels = { old: "Old", new: "New" },
}: {
  row: ComparisonRow;
  rescue?: PairAlignmentRescue;
  onRunRescue?: () => Promise<void>;
  onSavePreferred?: (resultId: string) => Promise<void>;
  onExportFigure?: (
    contents: string,
    suggestedFileName: string,
  ) => Promise<boolean>;
  databaseLabels?: { old: string; new: string };
  standardEngine?: ComparisonProject["engine"];
}) {
  const [view, setView] = useState<"refined" | "blast" | "diff">("refined");
  const [zoom, setZoom] = useState(100);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [runningRescue, setRunningRescue] = useState(false);
  const [savingPreferred, setSavingPreferred] = useState(false);
  const storedPreferredResultId = rescue?.preferredResultId ?? "standard";
  const preferredIsCurrent =
    rescue?.preferredResultId === "standard" ||
    rescue?.results.some(
      (result) =>
        result.id === rescue.preferredResultId &&
        isAlignmentResultCurrent(row, result),
    );
  const effectivePreferred = preferredIsCurrent
    ? (rescue?.preferredResultId ?? "standard")
    : "standard";
  const [selectedResultId, setSelectedResultId] =
    useState<string>(effectivePreferred);
  useEffect(() => {
    setSelectedResultId(effectivePreferred);
    setView("refined");
  }, [row.id, effectivePreferred]);
  const selectedResult = rescue?.results.find(
    (result) => result.id === selectedResultId,
  );
  const displayMetrics = selectedResult ? selectedResult.metrics : row.metrics;
  const sides = normalizeComparisonSides(row);
  const oldLineLabel = sides.oldProtein?.accessions[0] ?? databaseLabels.old;
  const newLineLabel = sides.newProtein?.accessions[0] ?? databaseLabels.new;
  const alignment = useMemo(() => {
    if (selectedResult) {
      if (view === "blast" && selectedResult.metrics) {
        return buildBlastHspAlignment({
          ...row,
          metrics: selectedResult.metrics,
        });
      }
      return buildAlignmentFromStrings(
        selectedResult.oldAligned,
        selectedResult.newAligned,
        row.oldProtein,
        row.newProtein,
      );
    }
    return view === "blast"
      ? buildBlastHspAlignment(row)
      : buildNormalizedAlignment(row);
  }, [row, selectedResult, view]);
  const refined = useMemo(() => buildRefinedAlignment(row), [row]);
  const displayWarnings = selectedResult?.warnings ?? refined.warnings;
  const completeStatistics = useMemo(
    () =>
      selectedResult?.statistics ??
      summarizeSavedAlignment(row, refined.oldAligned, refined.newAligned),
    [refined.newAligned, refined.oldAligned, row, selectedResult],
  );
  const qualityWarnings = useMemo(
    () =>
      alignmentQualityWarnings(
        displayMetrics,
        completeStatistics,
        row.peptideMetrics.sharedSequences.length,
      ),
    [completeStatistics, displayMetrics, row.peptideMetrics.sharedSequences],
  );
  const methodName = selectedResult
    ? methodLabel(selectedResult.method)
    : row.exact
      ? "Exact full-sequence comparison"
      : "Standard database-search BLAST";
  const methodDescription = selectedResult
    ? selectedResult.method === "sensitive-blast"
      ? "A dedicated, more permissive BLASTP comparison is run for this pair. Its selected HSPs are then used as anchors for a complete display; compatible shared-peptide anchors and deterministic affine-gap refinement can add residue pairs outside the BLAST HSPs."
      : "Uniquely placed shared detected peptides are fixed as experimental anchors. HCP Crosswalk applies a deterministic BLOSUM62 affine-gap alignment between anchors with unpenalized terminal gaps. This method does not run BLAST."
    : row.exact
      ? "The representative protein sequences are identical across their complete lengths; BLAST candidate searching was not required for this pair."
      : "This pair was found during the database-wide BLASTP candidate search. Raw metrics use a deterministic nonoverlapping HSP chain; the complete display subsequently fills terminal and intervening regions without changing those raw HSP metrics.";
  const methodParameters = selectedResult?.parameters ??
    standardEngine?.parameters ?? {
      method: row.exact ? "exact sequence" : "recorded with project",
    };
  const methodVersion =
    selectedResult?.engineVersion ?? standardEngine?.version;
  const metricDirection = directionLabel(
    displayMetrics?.metricDirection,
    databaseLabels,
    selectedResult?.method === "sensitive-blast",
  );

  const exportSvg = async () => {
    if (!sides.oldProtein || !sides.newProtein) return;
    const resultLabel = selectedResult
      ? `${methodLabel(selectedResult.method)} (${new Date(selectedResult.generatedAt).toLocaleString()})`
      : "Standard alignment";
    const svg = buildAlignmentFigureSvg({
      alignment,
      oldProtein: sides.oldProtein,
      newProtein: sides.newProtein,
      databaseLabels,
      resultLabel,
      viewLabel:
        view === "blast" ? "BLAST HSP view" : "Refined complete-sequence view",
      metrics: displayMetrics,
    });
    const safe = (value: string) =>
      value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "");
    const suggestedFileName = `HCP-Crosswalk-${safe(sides.oldProtein.accessions[0] ?? "old")}-vs-${safe(sides.newProtein.accessions[0] ?? "new")}-${view}.svg`;
    try {
      if (onExportFigure) {
        const exported = await onExportFigure(svg, suggestedFileName);
        if (exported)
          toast.success("Publication-quality SVG alignment exported");
        return;
      }
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = suggestedFileName;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Publication-quality SVG alignment exported");
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Alignment figure could not be exported",
      );
    }
  };

  if (!sides.oldProtein || !sides.newProtein) {
    return (
      <p className="text-sm text-muted-foreground">
        A complete {databaseLabels.old}/{databaseLabels.new} sequence pair is
        not available for this comparison.
      </p>
    );
  }

  const conservedBlocks = alignment.runs.filter(
    (run) => run.type === "match",
  ).length;
  const firstRun = alignment.runs[0];
  const lastRun = alignment.runs.at(-1);
  const terminalSummary = [
    firstRun?.type === "only-new"
      ? `+${firstRun.columns.length} aa ${databaseLabels.new} N-terminal extension`
      : firstRun?.type === "only-old"
        ? `${firstRun.columns.length} aa present only at the ${databaseLabels.old} N-terminus`
        : undefined,
    lastRun !== firstRun && lastRun?.type === "only-new"
      ? `+${lastRun.columns.length} aa ${databaseLabels.new} C-terminal extension`
      : lastRun !== firstRun && lastRun?.type === "only-old"
        ? `${lastRun.columns.length} aa present only at the ${databaseLabels.old} C-terminus`
        : undefined,
  ].filter(Boolean);
  const residuesPerLine = Math.max(
    24,
    Math.min(96, Math.round((72 * 100) / zoom)),
  );
  const lines: NormalizedAlignmentColumn[][] = [];
  for (
    let index = 0;
    index < alignment.columns.length;
    index += residuesPerLine
  ) {
    lines.push(alignment.columns.slice(index, index + residuesPerLine));
  }
  const visibleLines = lines.slice(0, 30);
  const inlineFontSize = Math.max(9, Math.min(18, zoom * 0.11));
  const changeRuns = alignment.runs.filter((run) => run.type !== "match");

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-violet-500/25 bg-violet-500/5 p-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Alignment result</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Rescue runs only for this pair. Every generated result remains
              available and does not change reconciliation decisions.
            </p>
            <Select
              value={selectedResultId}
              onValueChange={(value) => {
                if (value) {
                  setSelectedResultId(value);
                  setView("refined");
                }
              }}
            >
              <SelectTrigger
                className="mt-3 w-full max-w-xl bg-background"
                aria-label="Alignment result"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="standard">Standard alignment</SelectItem>
                {[...(rescue?.results ?? [])].reverse().map((result) => {
                  const current = isAlignmentResultCurrent(row, result);
                  return (
                    <SelectItem key={result.id} value={result.id}>
                      {methodLabel(result.method)} ·{" "}
                      {new Date(result.generatedAt).toLocaleString()}
                      {!current ? " · out of date" : ""}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            {onRunRescue && (
              <Button
                type="button"
                variant="outline"
                disabled={runningRescue}
                onClick={async () => {
                  setRunningRescue(true);
                  try {
                    await onRunRescue();
                    toast.success("Alignment rescue completed for this pair");
                  } catch (caught) {
                    toast.error(
                      caught instanceof Error
                        ? caught.message
                        : "Alignment rescue failed",
                    );
                  } finally {
                    setRunningRescue(false);
                  }
                }}
              >
                {runningRescue ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <GitCompareArrows />
                )}
                {runningRescue ? "Running rescue…" : "Run alignment rescue"}
              </Button>
            )}
            {onSavePreferred && (
              <Button
                type="button"
                disabled={
                  savingPreferred ||
                  storedPreferredResultId === selectedResultId ||
                  Boolean(
                    selectedResult &&
                    !isAlignmentResultCurrent(row, selectedResult),
                  )
                }
                onClick={async () => {
                  setSavingPreferred(true);
                  try {
                    await onSavePreferred(selectedResultId);
                    toast.success("Preferred alignment saved");
                  } catch (caught) {
                    toast.error(
                      caught instanceof Error
                        ? caught.message
                        : "Preferred alignment could not be saved",
                    );
                  } finally {
                    setSavingPreferred(false);
                  }
                }}
              >
                {savingPreferred ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Check />
                )}
                {storedPreferredResultId === selectedResultId
                  ? "Preferred"
                  : "Save as preferred"}
              </Button>
            )}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
          {selectedResultId === "standard" ? (
            <Badge variant="secondary">Standard analysis</Badge>
          ) : selectedResult ? (
            <>
              <Badge variant="secondary">
                {methodLabel(selectedResult.method)}
              </Badge>
              {rescue?.recommendedResultId === selectedResult.id && (
                <Badge>Recommended from latest run</Badge>
              )}
              <Badge variant="outline">
                {formatNumber(selectedResult.statistics.identity, 1)}%
                complete-display identity
              </Badge>
              <Badge variant="outline">
                {formatNumber(selectedResult.statistics.oldCoverage, 1)}%{" "}
                {databaseLabels.old} complete coverage
              </Badge>
              <Badge variant="outline">
                {formatNumber(selectedResult.statistics.newCoverage, 1)}%{" "}
                {databaseLabels.new} complete coverage
              </Badge>
              <Badge variant="outline">
                {selectedResult.statistics.sharedPeptidesAligned} shared
                peptides aligned
              </Badge>
              {!isAlignmentResultCurrent(row, selectedResult) && (
                <Badge
                  className="border-amber-500 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                  variant="outline"
                >
                  Out of date — rerun rescue before saving
                </Badge>
              )}
            </>
          ) : null}
          {storedPreferredResultId === selectedResultId && (
            <Badge className="bg-emerald-700 text-white">Opens first</Badge>
          )}
          {rescue && !preferredIsCurrent && (
            <Badge
              className="border-amber-500 bg-amber-500/10 text-amber-900 dark:text-amber-200"
              variant="outline"
            >
              Saved preferred result is out of date; Standard opened
            </Badge>
          )}
        </div>
        {rescue?.history.length ? (
          <div className="mt-3 border-t pt-3">
            <p className="text-xs font-semibold">Alignment audit history</p>
            <div className="mt-2 max-h-28 space-y-2 overflow-y-auto text-[11px] text-muted-foreground">
              {[...rescue.history].reverse().map((event) => (
                <p key={event.id}>
                  <span className="font-medium text-foreground">
                    {event.type === "rescue-run"
                      ? "Rescue run"
                      : "Preferred alignment changed"}
                  </span>{" "}
                  · {new Date(event.timestamp).toLocaleString()} · {event.note}
                </p>
              ))}
            </div>
          </div>
        ) : null}
      </div>
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-col justify-between gap-2 md:flex-row md:items-start">
          <div>
            <p className="text-sm font-semibold">{methodName}</p>
            <p className="mt-1 max-w-4xl text-xs leading-5 text-muted-foreground">
              {methodDescription}
            </p>
          </div>
          {methodVersion && (
            <Badge variant="outline" className="shrink-0">
              BLAST {methodVersion}
            </Badge>
          )}
        </div>
        <p className="mt-3 text-xs">
          <span className="font-medium">Direction:</span> {metricDirection}
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {Object.entries(methodParameters).map(([key, value]) => (
            <Badge key={key} variant="outline" className="font-normal">
              {parameterLabels[key] ?? key}: {String(value)}
            </Badge>
          ))}
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {displayMetrics ? (
            <div className="rounded-lg border bg-muted/10 p-3">
              <p className="text-xs font-semibold">
                {row.exact ? "Exact-sequence metrics" : "BLAST HSP metrics"}
              </p>
              <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                {row.exact
                  ? "Calculated from the identical complete representative sequences."
                  : "Calculated only across the selected BLAST high-scoring segment chain."}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="block font-semibold">
                    {formatNumber(displayMetrics.identity, 1)}%
                  </span>
                  identity
                </div>
                <div>
                  <span className="block font-semibold">
                    {formatNumber(displayMetrics.oldCoverage, 1)}%
                  </span>
                  {databaseLabels.old} coverage
                </div>
                <div>
                  <span className="block font-semibold">
                    {formatNumber(displayMetrics.newCoverage, 1)}%
                  </span>
                  {databaseLabels.new} coverage
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border bg-muted/10 p-3 text-xs text-muted-foreground">
              This peptide-anchored method has no underlying BLAST HSP metric
              set.
            </div>
          )}
          <div className="rounded-lg border bg-muted/10 p-3">
            <p className="text-xs font-semibold">Complete-display metrics</p>
            <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
              Recalculated across residue pairs in the complete displayed
              alignment; these values can differ substantially from BLAST.
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              <div>
                <span className="block font-semibold">
                  {formatNumber(completeStatistics.identity, 1)}%
                </span>
                identity
              </div>
              <div>
                <span className="block font-semibold">
                  {formatNumber(completeStatistics.oldCoverage, 1)}%
                </span>
                {databaseLabels.old} coverage
              </div>
              <div>
                <span className="block font-semibold">
                  {formatNumber(completeStatistics.newCoverage, 1)}%
                </span>
                {databaseLabels.new} coverage
              </div>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {completeStatistics.gaps.toLocaleString()} gap columns ·{" "}
              {completeStatistics.sharedPeptidesAligned} of{" "}
              {row.peptideMetrics.sharedSequences.length} shared peptides at
              recorded coordinates
            </p>
          </div>
        </div>
      </div>
      {qualityWarnings.map((warning) => (
        <Alert
          key={warning.code}
          className="border-amber-300/70 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30"
        >
          <AlertTitle>{warning.title}</AlertTitle>
          <AlertDescription>
            {warning.message} This advisory does not reject the result, alter
            its recommendation, or change reconciliation.
          </AlertDescription>
        </Alert>
      ))}
      <div className="rounded-xl border bg-muted/20 p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <p className="text-sm font-semibold">Change profile</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {terminalSummary.length
                ? terminalSummary.join(" · ")
                : `${alignment.counts.match.toLocaleString()} conserved residues across ${conservedBlocks} block${conservedBlocks === 1 ? "" : "s"}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border bg-background p-1">
              <Button
                size="sm"
                variant={view === "refined" ? "secondary" : "ghost"}
                onClick={() => setView("refined")}
              >
                <AlignLeft /> Refined
              </Button>
              {(!selectedResult || selectedResult.metrics) && (
                <Button
                  size="sm"
                  variant={view === "blast" ? "secondary" : "ghost"}
                  onClick={() => setView("blast")}
                >
                  <AlignLeft /> BLAST HSPs
                </Button>
              )}
              <Button
                size="sm"
                variant={view === "diff" ? "secondary" : "ghost"}
                onClick={() => setView("diff")}
              >
                <GitCompareArrows /> Diff
              </Button>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExplorerOpen(true)}
            >
              <Maximize2 />
              Open full sequence
            </Button>
            {view !== "diff" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void exportSvg()}
              >
                <Download />
                Export SVG figure
              </Button>
            )}
          </div>
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
          {alignment.runs.map((run, index) => (
            <span
              key={`${run.type}-${index}`}
              title={`${run.type}: ${run.columns.length} aligned positions`}
              className={cn("min-w-px", changeStyle(run.type))}
              style={{ flexGrow: run.columns.length }}
            />
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-[11px]">
          <Badge variant="outline">{alignment.counts.match} exact</Badge>
          <Badge
            className="border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            variant="outline"
          >
            {alignment.counts.substitution} substitutions
          </Badge>
          <Badge
            className="border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300"
            variant="outline"
          >
            {alignment.counts["only-old"]} only in {databaseLabels.old}
          </Badge>
          <Badge
            className="border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            variant="outline"
          >
            {alignment.counts["only-new"]} only in {databaseLabels.new}
          </Badge>
        </div>
        {(displayMetrics?.hsps.length ?? 0) > 0 && (
          <div className="mt-4 space-y-2 rounded-lg border bg-background/70 p-3">
            <div className="flex items-center justify-between gap-3 text-[10px] text-muted-foreground">
              <HelpLabel
                tooltip={`Each bar is one BLAST high-scoring segment pair positioned on the complete ${databaseLabels.old} or ${databaseLabels.new} protein. Solid bars belong to the non-overlapping chain used for aggregate identity and coverage; outlined bars remain available for audit but are not double-counted.`}
              >
                <span className="font-medium text-foreground">
                  BLAST HSP overview
                </span>
              </HelpLabel>
              <span>
                {displayMetrics?.selectedHspIds.length ?? 0} selected ·{" "}
                {(displayMetrics?.hsps.length ?? 0) -
                  (displayMetrics?.selectedHspIds.length ?? 0)}{" "}
                alternate
              </span>
            </div>
            {(["old", "new"] as const).map((side) => {
              const protein =
                side === "old" ? sides.oldProtein : sides.newProtein;
              return (
                <div key={side} className="flex items-center gap-2">
                  <span className="w-24 truncate text-[9px] text-muted-foreground">
                    {databaseLabels[side]}
                  </span>
                  <div className="relative h-3 flex-1 rounded bg-muted">
                    {displayMetrics?.hsps.map((hsp) => {
                      const start =
                        side === "old" ? hsp.oldStart : hsp.newStart;
                      const end = side === "old" ? hsp.oldEnd : hsp.newEnd;
                      return (
                        <span
                          key={`${side}-${hsp.id}`}
                          title={`${hsp.selected ? "Selected" : "Alternate"} HSP: ${start}–${end}, ${formatNumber(hsp.identity, 1)}% identity`}
                          className={cn(
                            "absolute top-0.5 h-2 min-w-px rounded-sm border",
                            hsp.selected
                              ? "border-primary bg-primary/75"
                              : "border-muted-foreground/60 bg-transparent",
                          )}
                          style={{
                            left: `${((start - 1) / Math.max(1, protein?.length ?? 1)) * 100}%`,
                            width: `${((end - start + 1) / Math.max(1, protein?.length ?? 1)) * 100}%`,
                          }}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {view !== "diff" ? (
        <>
          {view === "refined" && displayWarnings.length > 0 && (
            <Alert className="border-amber-300/60 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30">
              <AlertTitle>Alignment refinement limit reached</AlertTitle>
              <AlertDescription>
                {displayWarnings.join(" ")} The affected region is not shown as
                a biological match.
              </AlertDescription>
            </Alert>
          )}
          <div className="overflow-x-auto rounded-xl border bg-card p-4 text-card-foreground">
            <div className="mb-4 flex min-w-[680px] flex-wrap items-center gap-x-5 gap-y-2 border-b pb-3 text-[10px] text-muted-foreground">
              <span>
                <i className="mr-1.5 inline-block size-2 rounded-sm bg-rose-500/60" />
                Substitution
              </span>
              <span>
                <i className="mr-1.5 inline-block size-2 rounded-sm bg-violet-500/60" />
                Only in {databaseLabels.old}
              </span>
              <span>
                <i className="mr-1.5 inline-block size-2 rounded-sm bg-sky-500/60" />
                Only in {databaseLabels.new}
              </span>
              <span className="text-[#C62828] dark:text-[#EF5350]">
                ━ {databaseLabels.old} detected peptide
              </span>
              <span className="text-[#1565C0] dark:text-[#64B5F6]">
                ━ {databaseLabels.new} detected peptide
              </span>
              <div className="ml-auto flex items-center gap-2">
                <HelpLabel tooltip="Inline zoom changes residue size and the number of amino acids wrapped onto each line. It affects only legibility; use the full sequence explorer for continuous horizontal navigation.">
                  <span className="font-medium text-foreground">Zoom</span>
                </HelpLabel>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Zoom sequence out"
                  onClick={() =>
                    setZoom((current) => Math.max(70, current - 10))
                  }
                >
                  <Minus />
                </Button>
                <Slider
                  aria-label="Inline sequence zoom"
                  className="w-24"
                  min={70}
                  max={180}
                  step={5}
                  value={[zoom]}
                  onValueChange={(value) =>
                    setZoom(Array.isArray(value) ? (value[0] ?? zoom) : value)
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Zoom sequence in"
                  onClick={() =>
                    setZoom((current) => Math.min(180, current + 10))
                  }
                >
                  <Plus />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => setZoom(100)}
                >
                  Reset
                </Button>
              </div>
            </div>

            <div className="space-y-5">
              {visibleLines.map((line, lineIndex) => {
                const oldStart = line.find(
                  (column) => column.oldPosition != null,
                )?.oldPosition;
                const newStart = line.find(
                  (column) => column.newPosition != null,
                )?.newPosition;
                return (
                  <div
                    key={lineIndex}
                    className="min-w-[680px] font-mono"
                    style={{ fontSize: inlineFontSize, lineHeight: 1.15 }}
                  >
                    <div className="flex gap-3">
                      <span className="w-36 shrink-0 truncate text-right font-semibold text-muted-foreground">
                        {oldLineLabel} {oldStart ?? "—"}
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={residueClass(column, "old")}
                          >
                            {column.oldResidue}
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-36 shrink-0 truncate text-right text-[9px] text-[#C62828] dark:text-[#EF5350]">
                        {oldLineLabel} peptides
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={cn(
                              "inline-block w-[1ch] border-b-2 text-center",
                              column.oldPeptide
                                ? "border-[#C62828] dark:border-[#EF5350]"
                                : "border-transparent",
                            )}
                          >
                            &nbsp;
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-36 shrink-0" />
                      <span
                        className="flex"
                        aria-label="Inline alignment annotation"
                      >
                        {line.map((column, index) => (
                          <span
                            key={index}
                            data-alignment-annotation={column.type}
                            className={cn(
                              "inline-flex w-[1ch] shrink-0 items-center justify-center text-center font-semibold",
                              column.type === "match" && "text-foreground/70",
                              column.type === "substitution" &&
                                "text-rose-700 dark:text-rose-300",
                              (column.type === "only-old" ||
                                column.type === "only-new") &&
                                "text-transparent",
                            )}
                          >
                            {column.type === "match"
                              ? "|"
                              : column.type === "substitution"
                                ? "·"
                                : "\u00a0"}
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-36 shrink-0 truncate text-right font-semibold text-muted-foreground">
                        {newLineLabel} {newStart ?? "—"}
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={residueClass(column, "new")}
                          >
                            {column.newResidue}
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-36 shrink-0 truncate text-right text-[9px] text-[#1565C0] dark:text-[#64B5F6]">
                        {newLineLabel} peptides
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={cn(
                              "inline-block w-[1ch] border-b-2 text-center",
                              column.newPeptide
                                ? "border-[#1565C0] dark:border-[#64B5F6]"
                                : "border-transparent",
                            )}
                          >
                            &nbsp;
                          </span>
                        ))}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {lines.length > visibleLines.length && (
              <div className="mt-5 flex items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3 text-xs text-muted-foreground">
                <span>
                  Showing the first{" "}
                  {(visibleLines.length * residuesPerLine).toLocaleString()} of{" "}
                  {alignment.columns.length.toLocaleString()} aligned positions.
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setExplorerOpen(true)}
                >
                  <Maximize2 />
                  View entire sequence
                </Button>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="space-y-2 rounded-xl border bg-card p-4">
          {changeRuns.length ? (
            changeRuns.map((run, index) => {
              const oldSequence = run.columns
                .map((column) => column.oldResidue)
                .join("")
                .replaceAll("-", "");
              const newSequence = run.columns
                .map((column) => column.newResidue)
                .join("")
                .replaceAll("-", "");
              return (
                <div
                  key={`${run.type}-${index}`}
                  className="rounded-lg border bg-muted/15 p-3 font-mono text-xs"
                >
                  <p className="mb-2 font-sans text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                    {run.type === "substitution"
                      ? "Substitution"
                      : run.type === "only-old"
                        ? `Only in ${databaseLabels.old}`
                        : `Only in ${databaseLabels.new}`}{" "}
                    · aligned positions {run.start + 1}–{run.end + 1}
                  </p>
                  {oldSequence && (
                    <div className="flex gap-2">
                      <span className="w-32 shrink-0 truncate text-muted-foreground">
                        {databaseLabels.old}
                      </span>
                      <span className="break-all">{oldSequence}</span>
                    </div>
                  )}
                  {newSequence && (
                    <div className="mt-1 flex gap-2">
                      <span className="w-32 shrink-0 truncate text-muted-foreground">
                        {databaseLabels.new}
                      </span>
                      <span className="break-all">{newSequence}</span>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground">
              The {databaseLabels.old} and {databaseLabels.new} protein
              sequences are identical.
            </p>
          )}
          <p className="pt-2 text-[11px] text-muted-foreground">
            {alignment.counts.match.toLocaleString()} unchanged residues are
            omitted from this compact change-only view.
          </p>
        </div>
      )}

      <FullSequenceDialog
        open={explorerOpen}
        onOpenChange={setExplorerOpen}
        alignment={alignment}
        oldProtein={sides.oldProtein}
        newProtein={sides.newProtein}
        hsps={displayMetrics?.hsps}
      />
    </div>
  );
}
