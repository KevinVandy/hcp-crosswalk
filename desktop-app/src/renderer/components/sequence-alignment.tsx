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
import type { ComparisonRow, PairAlignmentRescue } from "@/lib/domain";
import { isAlignmentResultCurrent } from "@shared/alignment-rescue";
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

export function SequenceAlignment({
  row,
  rescue,
  onRunRescue,
  onSavePreferred,
  onExportFigure,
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
        A complete Old/New sequence pair is not available for this comparison.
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
      ? `+${firstRun.columns.length} aa New N-terminal extension`
      : firstRun?.type === "only-old"
        ? `${firstRun.columns.length} aa present only at the Old N-terminus`
        : undefined,
    lastRun !== firstRun && lastRun?.type === "only-new"
      ? `+${lastRun.columns.length} aa New C-terminal extension`
      : lastRun !== firstRun && lastRun?.type === "only-old"
        ? `${lastRun.columns.length} aa present only at the Old C-terminus`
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
                {formatNumber(selectedResult.statistics.identity, 1)}% identity
              </Badge>
              <Badge variant="outline">
                {formatNumber(selectedResult.statistics.oldCoverage, 1)}% Old
                coverage
              </Badge>
              <Badge variant="outline">
                {formatNumber(selectedResult.statistics.newCoverage, 1)}% New
                coverage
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
            {alignment.counts["only-old"]} only in Old
          </Badge>
          <Badge
            className="border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
            variant="outline"
          >
            {alignment.counts["only-new"]} only in New
          </Badge>
        </div>
        {(displayMetrics?.hsps.length ?? 0) > 0 && (
          <div className="mt-4 space-y-2 rounded-lg border bg-background/70 p-3">
            <div className="flex items-center justify-between gap-3 text-[10px] text-muted-foreground">
              <HelpLabel tooltip="Each bar is one BLAST high-scoring segment pair positioned on the complete Old or New protein. Solid bars belong to the non-overlapping chain used for aggregate identity and coverage; outlined bars remain available for audit but are not double-counted.">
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
                  <span className="w-8 text-[9px] text-muted-foreground capitalize">
                    {side}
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
                Only in Old
              </span>
              <span>
                <i className="mr-1.5 inline-block size-2 rounded-sm bg-sky-500/60" />
                Only in New
              </span>
              <span className="text-emerald-700 dark:text-emerald-300">
                ━ Old detected peptide
              </span>
              <span className="text-sky-700 dark:text-sky-300">
                ━ New detected peptide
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
                      <span className="w-24 shrink-0 text-right text-muted-foreground">
                        Old {oldStart ?? "—"}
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
                      <span className="w-24 shrink-0 text-right text-[9px] text-emerald-700 dark:text-emerald-300">
                        Old peptides
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={cn(
                              "inline-block w-[1ch] border-b-2 text-center",
                              column.oldPeptide
                                ? "border-emerald-500"
                                : "border-transparent",
                            )}
                          >
                            &nbsp;
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className="flex gap-3">
                      <span className="w-24 shrink-0" />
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
                      <span className="w-24 shrink-0 text-right text-muted-foreground">
                        New {newStart ?? "—"}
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
                      <span className="w-24 shrink-0 text-right text-[9px] text-sky-700 dark:text-sky-300">
                        New peptides
                      </span>
                      <span>
                        {line.map((column, index) => (
                          <span
                            key={index}
                            className={cn(
                              "inline-block w-[1ch] border-b-2 text-center",
                              column.newPeptide
                                ? "border-sky-500"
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
                        ? "Only in Old"
                        : "Only in New"}{" "}
                    · aligned positions {run.start + 1}–{run.end + 1}
                  </p>
                  {oldSequence && (
                    <div className="flex gap-2">
                      <span className="w-10 shrink-0 text-muted-foreground">
                        Old
                      </span>
                      <span className="break-all">{oldSequence}</span>
                    </div>
                  )}
                  {newSequence && (
                    <div className="mt-1 flex gap-2">
                      <span className="w-10 shrink-0 text-muted-foreground">
                        New
                      </span>
                      <span className="break-all">{newSequence}</span>
                    </div>
                  )}
                </div>
              );
            })
          ) : (
            <p className="text-sm text-muted-foreground">
              The Old and New protein sequences are identical.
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
