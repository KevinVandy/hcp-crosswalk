import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minus, Plus, ScanLine } from "lucide-react";

import { HelpLabel } from "@/components/help-tooltip";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import type {
  NormalizedAlignment,
  NormalizedAlignmentColumn,
} from "@/lib/comparison-view";
import { cn } from "@/lib/utils";
import type { BlastHsp, ProteinGroup } from "@/lib/domain";

type SequenceExplorerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  alignment: NormalizedAlignment;
  oldProtein?: ProteinGroup;
  newProtein?: ProteinGroup;
  hsps?: BlastHsp[];
};

type Segment = {
  start: number;
  end: number;
};

function booleanSegments(
  columns: NormalizedAlignmentColumn[],
  predicate: (column: NormalizedAlignmentColumn) => boolean,
) {
  const segments: Segment[] = [];
  for (const [index, column] of columns.entries()) {
    if (!predicate(column)) continue;
    const previous = segments.at(-1);
    if (previous && previous.end === index - 1) previous.end = index;
    else segments.push({ start: index, end: index });
  }
  return segments;
}

function ProteinIdentifier({
  label,
  protein,
  tone,
}: {
  label: string;
  protein?: ProteinGroup;
  tone: "old" | "new";
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-lg border px-3 py-2",
        tone === "old"
          ? "border-emerald-500/25 bg-emerald-500/5"
          : "border-sky-500/25 bg-sky-500/5",
      )}
    >
      <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 truncate font-mono text-xs font-semibold">
        {protein?.accessions.join(", ") ?? "No candidate"}
      </p>
      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
        {protein?.descriptions[0] ?? "No protein record is available."}
      </p>
    </div>
  );
}

export function FullSequenceDialog({
  open,
  onOpenChange,
  alignment,
  oldProtein,
  newProtein,
  hsps = [],
}: SequenceExplorerProps) {
  const [zoom, setZoom] = useState(100);
  const [viewport, setViewport] = useState({ left: 0, width: 1 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const alignmentLength = Math.max(1, alignment.columns.length);
  const viewportColumn = Math.min(
    alignmentLength - 1,
    Math.max(0, Math.floor(viewport.left * alignmentLength)),
  );
  const oldViewportPosition =
    alignment.columns
      .slice(viewportColumn)
      .find((column) => column.oldPosition != null)?.oldPosition ?? "—";
  const newViewportPosition =
    alignment.columns
      .slice(viewportColumn)
      .find((column) => column.newPosition != null)?.newPosition ?? "—";
  const residueWidth = Math.max(7, zoom * 0.11);
  const fontSize = Math.max(7, zoom * 0.105);
  const oldLineLabel = oldProtein?.accessions[0] ?? "Old";
  const newLineLabel = newProtein?.accessions[0] ?? "New";

  const oldPeptideSegments = useMemo(
    () => booleanSegments(alignment.columns, (column) => column.oldPeptide),
    [alignment.columns],
  );
  const newPeptideSegments = useMemo(
    () => booleanSegments(alignment.columns, (column) => column.newPeptide),
    [alignment.columns],
  );
  const hspSegments = useMemo(
    () =>
      hsps
        .map((hsp) => {
          const start = alignment.columns.findIndex(
            (column) =>
              column.oldPosition === hsp.oldStart ||
              column.newPosition === hsp.newStart,
          );
          let end = -1;
          for (
            let index = alignment.columns.length - 1;
            index >= 0;
            index -= 1
          ) {
            const column = alignment.columns[index];
            if (
              column.oldPosition === hsp.oldEnd ||
              column.newPosition === hsp.newEnd
            ) {
              end = index;
              break;
            }
          }
          return { start, end, selected: hsp.selected, id: hsp.id };
        })
        .filter(
          (segment) => segment.start >= 0 && segment.end >= segment.start,
        ),
    [alignment.columns, hsps],
  );

  const updateViewport = () => {
    const element = scrollRef.current;
    if (!element) return;
    setViewport({
      left: element.scrollWidth ? element.scrollLeft / element.scrollWidth : 0,
      width: element.scrollWidth
        ? Math.min(1, element.clientWidth / element.scrollWidth)
        : 1,
    });
  };

  useEffect(() => {
    if (!open) return;
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(updateViewport);
    observer.observe(element);
    updateViewport();
    return () => observer.disconnect();
  }, [open, zoom, alignmentLength]);

  const changeZoom = (nextZoom: number) => {
    const element = scrollRef.current;
    const center = element?.scrollWidth
      ? (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth
      : 0;
    setZoom(Math.max(50, Math.min(250, nextZoom)));
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const nextElement = scrollRef.current;
        if (!nextElement) return;
        nextElement.scrollLeft =
          center * nextElement.scrollWidth - nextElement.clientWidth / 2;
        updateViewport();
      }),
    );
  };

  const scrollFromMinimap = (clientX: number) => {
    const minimap = minimapRef.current;
    const scroll = scrollRef.current;
    if (!minimap || !scroll) return;
    const bounds = minimap.getBoundingClientRect();
    const ratio = Math.max(
      0,
      Math.min(1, (clientX - bounds.left) / bounds.width),
    );
    scroll.scrollLeft = ratio * scroll.scrollWidth - scroll.clientWidth / 2;
    updateViewport();
  };

  const renderResidues = (sequence: "old" | "new", underline = false) =>
    alignment.columns.map((column, index) => {
      const residue =
        sequence === "old" ? column.oldResidue : column.newResidue;
      const peptide =
        sequence === "old" ? column.oldPeptide : column.newPeptide;
      return (
        <span
          key={index}
          className={cn(
            "inline-flex shrink-0 items-center justify-center text-center",
            !underline &&
              column.type === "substitution" &&
              "bg-rose-500/12 text-rose-700 dark:text-rose-300",
            !underline &&
              column.type === "only-old" &&
              sequence === "old" &&
              "bg-violet-500/12 text-violet-700 dark:text-violet-300",
            !underline &&
              column.type === "only-new" &&
              sequence === "new" &&
              "bg-sky-500/12 text-sky-700 dark:text-sky-300",
            underline &&
              peptide &&
              (sequence === "old"
                ? "border-b-2 border-[#C62828] dark:border-[#EF5350]"
                : "border-b-2 border-[#1565C0] dark:border-[#64B5F6]"),
          )}
          style={{ width: residueWidth }}
        >
          {underline ? "\u00a0" : residue}
        </span>
      );
    });

  const renderMinimapSegments = (
    segments: Segment[],
    className: string,
    top: string,
  ) =>
    segments.map((segment, index) => (
      <span
        key={`${segment.start}-${segment.end}-${index}`}
        className={cn("absolute h-1 rounded-full", className)}
        style={{
          top,
          left: `${(segment.start / alignmentLength) * 100}%`,
          width: `${Math.max(
            0.18,
            ((segment.end - segment.start + 1) / alignmentLength) * 100,
          )}%`,
        }}
      />
    ));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(92vh,980px)] w-[96vw]! max-w-[1800px]! grid-rows-[auto_auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-0">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <Maximize2 className="size-4 text-primary" />
            Full sequence explorer
          </DialogTitle>
          <DialogDescription>
            Scroll the complete Old/New alignment horizontally. Peptide
            underlines reflect what was detected independently in each search.
          </DialogDescription>
          <div className="grid gap-2 pt-2 md:grid-cols-2">
            <ProteinIdentifier
              label="Old database"
              protein={oldProtein}
              tone="old"
            />
            <ProteinIdentifier
              label="New database"
              protein={newProtein}
              tone="new"
            />
          </div>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 border-b px-5 pb-3">
          <HelpLabel tooltip="Zoom changes the width of every aligned amino-acid position while preserving the center of the current viewport. It changes only this visualization and has no effect on alignment or comparison scores.">
            <span className="text-xs font-medium">Sequence zoom</span>
          </HelpLabel>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Zoom out"
            onClick={() => changeZoom(zoom - 10)}
          >
            <Minus />
          </Button>
          <Slider
            aria-label="Full sequence zoom"
            className="w-44"
            min={50}
            max={250}
            step={5}
            value={[zoom]}
            onValueChange={(value) =>
              changeZoom(Array.isArray(value) ? (value[0] ?? zoom) : value)
            }
          />
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Zoom in"
            onClick={() => changeZoom(zoom + 10)}
          >
            <Plus />
          </Button>
          <span className="w-12 text-right font-mono text-xs tabular-nums">
            {zoom.toFixed(1)}%
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => changeZoom(100)}
          >
            Reset
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const element = scrollRef.current;
              if (!element) return;
              const available = Math.max(1, element.clientWidth - 160);
              changeZoom(
                Math.max(50, Math.min(250, available / alignmentLength / 0.11)),
              );
              element.scrollLeft = 0;
            }}
          >
            <ScanLine />
            Fit width
          </Button>
        </div>

        <div
          ref={scrollRef}
          className="min-h-0 overflow-auto bg-muted/10"
          onScroll={updateViewport}
        >
          <div
            className="min-h-full min-w-max px-4 py-5 font-mono"
            style={{ fontSize, lineHeight: 1.25 }}
          >
            <div className="flex">
              <span className="sticky left-0 z-10 w-36 shrink-0 truncate bg-background/95 pr-4 text-right font-semibold text-muted-foreground backdrop-blur">
                {oldLineLabel} {oldViewportPosition}
              </span>
              <span className="flex">{renderResidues("old")}</span>
            </div>
            <div className="flex">
              <span className="sticky left-0 z-10 w-36 shrink-0 truncate bg-background/95 pr-4 text-right text-[9px] text-[#C62828] backdrop-blur dark:text-[#EF5350]">
                {oldLineLabel} peptides
              </span>
              <span className="flex">{renderResidues("old", true)}</span>
            </div>
            <div className="flex">
              <span className="sticky left-0 z-10 w-36 shrink-0 bg-background/95 backdrop-blur" />
              <span
                className="flex"
                aria-label="Full sequence alignment annotation"
              >
                {alignment.columns.map((column, index) => (
                  <span
                    key={index}
                    data-alignment-annotation={column.type}
                    className={cn(
                      "inline-flex shrink-0 items-center justify-center text-center font-semibold",
                      column.type === "match" && "text-foreground/70",
                      column.type === "substitution" &&
                        "text-rose-700 dark:text-rose-300",
                      (column.type === "only-old" ||
                        column.type === "only-new") &&
                        "text-transparent",
                    )}
                    style={{ width: residueWidth }}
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
            <div className="flex">
              <span className="sticky left-0 z-10 w-36 shrink-0 truncate bg-background/95 pr-4 text-right font-semibold text-muted-foreground backdrop-blur">
                {newLineLabel} {newViewportPosition}
              </span>
              <span className="flex">{renderResidues("new")}</span>
            </div>
            <div className="flex">
              <span className="sticky left-0 z-10 w-36 shrink-0 truncate bg-background/95 pr-4 text-right text-[9px] text-[#1565C0] backdrop-blur dark:text-[#64B5F6]">
                {newLineLabel} peptides
              </span>
              <span className="flex">{renderResidues("new", true)}</span>
            </div>
          </div>
        </div>

        <div className="border-t bg-background px-5 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
            <HelpLabel tooltip="The minimap compresses the entire alignment into one track. Sequence changes and detected peptide spans are marked proportionally; click or drag anywhere on it to move the full-sequence viewport.">
              <span className="font-medium text-foreground">
                Alignment minimap
              </span>
            </HelpLabel>
            <span>{alignmentLength.toLocaleString()} aligned positions</span>
          </div>
          <div
            ref={minimapRef}
            role="slider"
            aria-label="Full sequence viewport"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(viewport.left * 100)}
            tabIndex={0}
            className="relative h-14 cursor-ew-resize overflow-hidden rounded-lg border bg-muted/30 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onPointerDown={(event) => {
              draggingRef.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              scrollFromMinimap(event.clientX);
            }}
            onPointerMove={(event) => {
              if (draggingRef.current) scrollFromMinimap(event.clientX);
            }}
            onPointerUp={(event) => {
              draggingRef.current = false;
              event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            onKeyDown={(event) => {
              const element = scrollRef.current;
              if (!element) return;
              if (event.key === "ArrowLeft") {
                element.scrollLeft -= element.clientWidth * 0.25;
                event.preventDefault();
              }
              if (event.key === "ArrowRight") {
                element.scrollLeft += element.clientWidth * 0.25;
                event.preventDefault();
              }
            }}
          >
            {hspSegments.map((segment) => (
              <span
                key={segment.id}
                className={cn(
                  "absolute top-1 h-1.5 rounded-sm border",
                  segment.selected
                    ? "border-primary bg-primary/80"
                    : "border-muted-foreground/70 bg-transparent",
                )}
                style={{
                  left: `${(segment.start / alignmentLength) * 100}%`,
                  width: `${Math.max(
                    0.18,
                    ((segment.end - segment.start + 1) / alignmentLength) * 100,
                  )}%`,
                }}
              />
            ))}
            {alignment.runs
              .filter((run) => run.type !== "match")
              .map((run, index) => (
                <span
                  key={`${run.type}-${index}`}
                  className={cn(
                    "absolute top-3 h-2 rounded-sm",
                    run.type === "substitution" && "bg-rose-500/80",
                    run.type === "only-old" && "bg-violet-500/80",
                    run.type === "only-new" && "bg-sky-500/80",
                  )}
                  style={{
                    left: `${(run.start / alignmentLength) * 100}%`,
                    width: `${Math.max(
                      0.18,
                      ((run.end - run.start + 1) / alignmentLength) * 100,
                    )}%`,
                  }}
                />
              ))}
            {renderMinimapSegments(
              oldPeptideSegments,
              "bg-[#C62828]",
              "1.6rem",
            )}
            {renderMinimapSegments(
              newPeptideSegments,
              "bg-[#1565C0]",
              "2.3rem",
            )}
            <span
              className="pointer-events-none absolute inset-y-0 rounded border-2 border-foreground/65 bg-foreground/8"
              style={{
                left: `${viewport.left * 100}%`,
                width: `${Math.max(1, viewport.width * 100)}%`,
              }}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-muted-foreground">
            <span className="text-primary">━ Selected BLAST HSP</span>
            <span>▭ Alternate BLAST HSP</span>
            <span className="text-rose-600 dark:text-rose-300">
              ■ Substitution
            </span>
            <span className="text-violet-600 dark:text-violet-300">
              ■ Only in Old
            </span>
            <span className="text-sky-600 dark:text-sky-300">
              ■ Only in New
            </span>
            <span className="text-[#C62828] dark:text-[#EF5350]">
              ━ {oldLineLabel} peptide
            </span>
            <span className="text-[#1565C0] dark:text-[#64B5F6]">
              ━ {newLineLabel} peptide
            </span>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
