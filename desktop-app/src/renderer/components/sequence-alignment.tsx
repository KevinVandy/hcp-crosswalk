import { useMemo, useState } from "react";
import {
  AlignLeft,
  GitCompareArrows,
  Maximize2,
  Minus,
  Plus,
} from "lucide-react";

import { FullSequenceDialog } from "@/components/full-sequence-dialog";
import { HelpLabel } from "@/components/help-tooltip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import {
  buildNormalizedAlignment,
  normalizeComparisonSides,
} from "@/lib/comparison-view";
import { cn } from "@/lib/utils";
import type {
  AlignmentChangeType,
  NormalizedAlignmentColumn,
} from "@/lib/comparison-view";
import type { ComparisonRow } from "@/lib/domain";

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

export function SequenceAlignment({ row }: { row: ComparisonRow }) {
  const [view, setView] = useState<"alignment" | "diff">("alignment");
  const [zoom, setZoom] = useState(100);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const sides = normalizeComparisonSides(row);
  const alignment = useMemo(() => buildNormalizedAlignment(row), [row]);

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
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setExplorerOpen(true)}
            >
              <Maximize2 />
              Open full sequence
            </Button>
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
      </div>

      {view === "alignment" ? (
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
                onClick={() => setZoom((current) => Math.max(70, current - 10))}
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
                  <div className="flex gap-3 text-muted-foreground/30">
                    <span className="w-24 shrink-0" />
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
      />
    </div>
  );
}
