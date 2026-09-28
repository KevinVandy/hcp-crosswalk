import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCopy,
  Dna,
  Download,
  FileUp,
  GitCompareArrows,
  Eye,
  LoaderCircle,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";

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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  FastaExplorerAlignment,
  FastaExplorerDetail,
  FastaExplorerEntry,
  FastaExplorerSearchField,
  FastaExplorerSession,
  WorkbookSelection,
} from "@shared/ipc";
import {
  cleanDatabaseLabel,
  newComparisonDatabaseLabels,
  suggestDatabaseLabel,
} from "@shared/database-labels";
import { buildAlignmentFromStrings } from "@/lib/comparison-view";
import { buildAlignmentFigureSvg } from "@/lib/alignment-svg";
import type { ProteinGroup } from "@/lib/domain";
import { TheoreticalDigestPanel } from "@/components/theoretical-digest-panel";

type Selection = Pick<
  FastaExplorerEntry,
  "side" | "accession" | "name" | "detected"
>;

async function copyText(value: string, label: string) {
  await navigator.clipboard.writeText(value);
  toast.success(`${label} copied`);
}

function FastaFileCard({
  label,
  file,
  onChoose,
}: {
  label: string;
  file?: WorkbookSelection;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      className="rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/50"
      onClick={onChoose}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        <FileUp className="size-4" /> {label}
      </span>
      <span className="mt-2 block truncate text-xs text-muted-foreground">
        {file
          ? `${file.name} · ${(file.size / 1_048_576).toFixed(1)} MB`
          : "Choose .fasta, .fa, or .faa"}
      </span>
    </button>
  );
}

function EntryRow({
  entry,
  selected,
  onSelect,
  onSimilar,
  busy,
  labels,
  copySelected,
  onToggleCopy,
  onDetails,
}: {
  entry: FastaExplorerEntry;
  selected: boolean;
  onSelect: () => void;
  onSimilar: () => void;
  busy: boolean;
  labels: { old: string; new: string };
  copySelected: boolean;
  onToggleCopy: () => void;
  onDetails: () => void;
}) {
  return (
    <div className="grid grid-cols-[auto_minmax(7rem,0.7fr)_minmax(12rem,2fr)_auto] items-start gap-3 border-b px-3 py-2.5 text-xs last:border-b-0">
      <Checkbox
        className="mt-0.5"
        checked={copySelected}
        onCheckedChange={onToggleCopy}
        aria-label={`Select ${entry.accession} for copying`}
      />
      <div>
        <div className="flex items-center gap-1">
          <p className="select-text font-mono font-semibold">
            {entry.accession}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Copy accession ${entry.accession}`}
            onClick={() => void copyText(entry.accession, "Accession")}
          >
            <ClipboardCopy />
          </Button>
        </div>
        <p className="mt-1 text-muted-foreground">
          {entry.length.toLocaleString()} aa
        </p>
      </div>
      <div className="min-w-0">
        <div className="flex items-start gap-1">
          <p className="select-text font-medium">
            {entry.name || entry.identifier}
          </p>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`Copy protein name ${entry.accession}`}
            onClick={() =>
              void copyText(entry.name || entry.identifier, "Protein name")
            }
          >
            <ClipboardCopy />
          </Button>
        </div>
        <p className="mt-1 line-clamp-2 text-muted-foreground">
          {entry.description}
        </p>
        <div className="mt-1.5 flex gap-1.5">
          <Badge variant="outline">{labels[entry.side]}</Badge>
          {entry.detected && (
            <Badge className="bg-emerald-700 text-white">
              Detected · {entry.detectedPeptides.length} peptides
            </Badge>
          )}
          {entry.similarity && (
            <>
              <Badge variant="secondary">
                {entry.similarity.identity.toFixed(1)}% identity
              </Badge>
              <Badge variant="outline">
                {entry.similarity.queryCoverage.toFixed(1)}% query coverage
              </Badge>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Button size="sm" variant="ghost" onClick={onDetails}>
          <Eye /> Details
        </Button>
        <Button
          size="sm"
          variant={selected ? "default" : "outline"}
          onClick={onSelect}
        >
          {selected ? <Check /> : <GitCompareArrows />}{" "}
          {selected ? "Selected" : "Compare"}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onSimilar}>
          Similar
        </Button>
      </div>
    </div>
  );
}

function FastaDetailDialog({
  detail,
  label,
  onClose,
}: {
  detail?: FastaExplorerDetail;
  label: string;
  onClose: () => void;
}) {
  return (
    <Dialog open={Boolean(detail)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        {detail && (
          <>
            <DialogHeader>
              <DialogTitle>
                {detail.accession} · {detail.name || detail.identifier}
              </DialogTitle>
              <DialogDescription>
                {label} · {detail.length.toLocaleString()} amino acids
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold">Complete FASTA header</p>
                <p className="mt-1 select-text rounded-md border bg-muted/20 p-3 font-mono text-xs">
                  {detail.header}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold">Full sequence</p>
                <p className="mt-1 max-h-72 select-text overflow-auto break-all rounded-md border bg-muted/20 p-3 font-mono text-xs leading-5">
                  {detail.sequence}
                </p>
              </div>
            </div>
            <DialogFooter className="flex-wrap">
              <Button
                variant="outline"
                onClick={() => void copyText(detail.accession, "Accession")}
              >
                <ClipboardCopy /> Copy accession
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void copyText(
                    detail.name || detail.identifier,
                    "Protein name",
                  )
                }
              >
                <ClipboardCopy /> Copy name
              </Button>
              <Button
                variant="outline"
                onClick={() => void copyText(detail.sequence, "Sequence")}
              >
                <ClipboardCopy /> Copy sequence
              </Button>
              <Button
                onClick={() => void copyText(detail.fasta, "FASTA entry")}
              >
                <ClipboardCopy /> Copy FASTA
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function peptidePositions(sequence: string, peptides: string[]) {
  const covered = new Set<number>();
  for (const peptide of peptides) {
    let found = sequence.indexOf(peptide);
    while (found >= 0) {
      for (let index = found; index < found + peptide.length; index += 1)
        covered.add(index + 1);
      found = sequence.indexOf(peptide, found + 1);
    }
  }
  return covered;
}

function SequenceLine({
  sequence,
  start,
  covered,
  tone,
}: {
  sequence: string;
  start: number;
  covered: Set<number>;
  tone: "left" | "right";
}) {
  let position = start;
  return (
    <span className="whitespace-pre font-mono">
      {[...sequence].map((residue, index) => {
        const coordinate = residue === "-" ? undefined : position++;
        return (
          <span
            key={index}
            className={
              coordinate && covered.has(coordinate)
                ? tone === "left"
                  ? "font-semibold underline decoration-[#C62828] decoration-[3px] underline-offset-2 dark:decoration-[#EF5350]"
                  : "font-semibold underline decoration-[#1565C0] decoration-[3px] underline-offset-2 dark:decoration-[#64B5F6]"
                : undefined
            }
          >
            {residue}
          </span>
        );
      })}
    </span>
  );
}

function explorerProtein(
  entry: FastaExplorerEntry,
  alignedSequence: string,
  side: "old" | "new",
): ProteinGroup {
  const sequence = alignedSequence.replaceAll("-", "");
  const peptides = entry.detectedPeptides.flatMap((peptide, peptideIndex) => {
    const evidence = [];
    let found = sequence.indexOf(peptide);
    let occurrence = 0;
    while (found >= 0) {
      evidence.push({
        key: `${entry.accession}:${peptideIndex}:${occurrence}`,
        sequence: peptide,
        modifiedSequence: peptide,
        start: found + 1,
        end: found + peptide.length,
        totalArea: 0,
        proteotypic: false,
      });
      occurrence += 1;
      found = sequence.indexOf(peptide, found + 1);
    }
    return evidence;
  });
  return {
    id: `${side}:${entry.accession}`,
    side,
    sequence,
    length: sequence.length,
    accessions: [entry.accession],
    names: entry.name ? [entry.name] : [],
    descriptions: entry.description ? [entry.description] : [],
    preferredNames: [],
    peptides,
    peptideCount: peptides.length,
    totalArea: 0,
  };
}

export function AlignmentView({
  alignment,
  labels,
  onExportFigure,
  afterAlignment,
  showTheoreticalDigest = true,
}: {
  alignment: FastaExplorerAlignment;
  labels: { old: string; new: string };
  onExportFigure?: (
    contents: string,
    suggestedFileName: string,
  ) => Promise<boolean>;
  afterAlignment?: ReactNode;
  showTheoreticalDigest?: boolean;
}) {
  const [exporting, setExporting] = useState(false);
  const width = 72;
  const leftFullSequence = alignment.fullLength.leftAligned.replaceAll("-", "");
  const rightFullSequence = alignment.fullLength.rightAligned.replaceAll(
    "-",
    "",
  );
  const leftCovered = useMemo(
    () => peptidePositions(leftFullSequence, alignment.left.detectedPeptides),
    [leftFullSequence, alignment.left.detectedPeptides],
  );
  const rightCovered = useMemo(
    () => peptidePositions(rightFullSequence, alignment.right.detectedPeptides),
    [rightFullSequence, alignment.right.detectedPeptides],
  );
  const leftProtein = useMemo(
    () =>
      explorerProtein(alignment.left, alignment.fullLength.leftAligned, "old"),
    [alignment.fullLength.leftAligned, alignment.left],
  );
  const rightProtein = useMemo(
    () =>
      explorerProtein(
        alignment.right,
        alignment.fullLength.rightAligned,
        "new",
      ),
    [alignment.fullLength.rightAligned, alignment.right],
  );
  const normalizedAlignment = useMemo(
    () =>
      buildAlignmentFromStrings(
        alignment.fullLength.leftAligned,
        alignment.fullLength.rightAligned,
        leftProtein,
        rightProtein,
      ),
    [
      alignment.fullLength.leftAligned,
      alignment.fullLength.rightAligned,
      leftProtein,
      rightProtein,
    ],
  );
  const exportSvg = async () => {
    const figureLabels = {
      old: labels[alignment.left.side],
      new: labels[alignment.right.side],
    };
    const svg = buildAlignmentFigureSvg({
      alignment: normalizedAlignment,
      oldProtein: leftProtein,
      newProtein: rightProtein,
      databaseLabels: figureLabels,
      resultLabel: alignment.method.name,
      viewLabel: `${alignment.method.queryAccession} query → ${alignment.method.subjectAccession} subject`,
      metrics: {
        identity: alignment.identity,
        positiveSimilarity: alignment.positiveSimilarity,
        oldCoverage: alignment.leftCoverage,
        newCoverage: alignment.rightCoverage,
      },
      completeMetrics: {
        identity: alignment.completeStatistics.identity,
        oldCoverage: alignment.completeStatistics.leftCoverage,
        newCoverage: alignment.completeStatistics.rightCoverage,
        gaps: alignment.completeStatistics.gaps,
      },
    });
    const safe = (value: string) =>
      value.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-|-$/g, "");
    const suggestedFileName = `HCP-Crosswalk-${safe(alignment.left.accession)}-vs-${safe(alignment.right.accession)}-fasta-explorer.svg`;
    setExporting(true);
    try {
      const exported = onExportFigure
        ? await onExportFigure(svg, suggestedFileName)
        : !(
            await window.hcpCrosswalk.exportAlignmentFigure(
              svg,
              suggestedFileName,
            )
          ).canceled;
      if (exported) toast.success("Publication-quality SVG alignment exported");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Alignment figure could not be exported",
      );
    } finally {
      setExporting(false);
    }
  };
  const chunks = [];
  const parameterLabel = (key: string) =>
    ({
      task: "Task",
      matrix: "Matrix",
      wordSize: "Word size",
      gapOpen: "Gap open",
      gapExtend: "Gap extend",
      seg: "Low-complexity filter",
      compositionBasedStatistics: "Composition statistics",
      eValue: "E-value threshold",
      useSmithWatermanTraceback: "Smith–Waterman traceback",
    })[key] ?? key;
  for (
    let offset = 0;
    offset < alignment.fullLength.leftAligned.length;
    offset += width
  ) {
    const left = alignment.fullLength.leftAligned.slice(offset, offset + width);
    const right = alignment.fullLength.rightAligned.slice(
      offset,
      offset + width,
    );
    const leftStart =
      alignment.fullLength.leftAligned.slice(0, offset).replaceAll("-", "")
        .length + 1;
    const rightStart =
      alignment.fullLength.rightAligned.slice(0, offset).replaceAll("-", "")
        .length + 1;
    const marks = [...left]
      .map((residue, index) =>
        residue === right[index] && residue !== "-"
          ? "|"
          : residue !== "-" && right[index] !== "-"
            ? "."
            : " ",
      )
      .join("");
    chunks.push(
      <div
        key={offset}
        className="mb-4 min-w-max font-mono text-[12px] leading-5"
      >
        <div className="grid grid-cols-[10rem_3.5rem_auto] gap-2">
          <span className="truncate font-semibold text-muted-foreground">
            {alignment.left.accession}
          </span>
          <span className="text-right font-semibold text-muted-foreground tabular-nums">
            {leftStart}
          </span>
          <SequenceLine
            sequence={left}
            start={leftStart}
            covered={leftCovered}
            tone="left"
          />
        </div>
        <div className="grid grid-cols-[10rem_3.5rem_auto] gap-2">
          <span />
          <span />
          <span className="whitespace-pre text-foreground/70">{marks}</span>
        </div>
        <div className="grid grid-cols-[10rem_3.5rem_auto] gap-2">
          <span className="truncate font-semibold text-muted-foreground">
            {alignment.right.accession}
          </span>
          <span className="text-right font-semibold text-muted-foreground tabular-nums">
            {rightStart}
          </span>
          <SequenceLine
            sequence={right}
            start={rightStart}
            covered={rightCovered}
            tone="right"
          />
        </div>
      </div>,
    );
  }
  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <CardTitle>
              {alignment.left.accession} ↔ {alignment.right.accession}
            </CardTitle>
            <Button
              size="sm"
              variant="outline"
              disabled={exporting}
              onClick={() => void exportSvg()}
            >
              {exporting ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Download />
              )}
              Export SVG figure
            </Button>
          </div>
          <CardDescription>
            Full-length, BLAST-anchored display. Terminal and intervening
            residues outside BLAST HSPs remain visible; BLAST statistics below
            are unchanged. Underlining marks peptides detected for
            project-connected proteins.
          </CardDescription>
          <div className="flex flex-wrap gap-2 pt-2 text-xs">
            <Badge>{alignment.identity.toFixed(1)}% identity</Badge>
            <Badge variant="outline">
              {alignment.positiveSimilarity.toFixed(1)}% positive
            </Badge>
            <Badge variant="outline">
              {alignment.leftCoverage.toFixed(1)}% {labels[alignment.left.side]}{" "}
              coverage
            </Badge>
            <Badge variant="outline">
              {alignment.rightCoverage.toFixed(1)}%{" "}
              {labels[alignment.right.side]} coverage
            </Badge>
            <Badge variant="outline">
              E {alignment.eValue.toExponential(2)}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-lg border bg-muted/15 p-4 text-xs">
            <p className="font-semibold">{alignment.method.name}</p>
            <p className="mt-1 leading-5 text-muted-foreground">
              A dedicated BLASTP comparison is run for only these two FASTA
              records. BLAST HSP statistics describe the selected local
              alignment segments. HCP Crosswalk then fills terminal and
              intervening regions for the complete display without changing the
              underlying BLAST result.
            </p>
            <p className="mt-2">
              <span className="font-medium">Direction:</span>{" "}
              <span className="font-mono">
                {alignment.method.queryAccession}
              </span>{" "}
              query →{" "}
              <span className="font-mono">
                {alignment.method.subjectAccession}
              </span>{" "}
              subject
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {Object.entries(alignment.method.parameters).map(
                ([key, value]) => (
                  <Badge key={key} variant="outline" className="font-normal">
                    {parameterLabel(key)}: {String(value)}
                  </Badge>
                ),
              )}
            </div>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border p-4">
              <p className="text-xs font-semibold">BLAST HSP metrics</p>
              <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                Calculated only across the selected BLAST high-scoring segment
                chain.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="block font-semibold">
                    {alignment.identity.toFixed(1)}%
                  </span>
                  identity
                </div>
                <div>
                  <span className="block font-semibold">
                    {alignment.leftCoverage.toFixed(1)}%
                  </span>
                  {labels[alignment.left.side]} coverage
                </div>
                <div>
                  <span className="block font-semibold">
                    {alignment.rightCoverage.toFixed(1)}%
                  </span>
                  {labels[alignment.right.side]} coverage
                </div>
              </div>
            </div>
            <div className="rounded-lg border p-4">
              <p className="text-xs font-semibold">Complete-display metrics</p>
              <p className="mt-1 text-[11px] leading-4 text-muted-foreground">
                Recalculated across residue pairs in the complete displayed
                alignment; these values can differ substantially from BLAST.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <span className="block font-semibold">
                    {alignment.completeStatistics.identity.toFixed(1)}%
                  </span>
                  identity
                </div>
                <div>
                  <span className="block font-semibold">
                    {alignment.completeStatistics.leftCoverage.toFixed(1)}%
                  </span>
                  {labels[alignment.left.side]} coverage
                </div>
                <div>
                  <span className="block font-semibold">
                    {alignment.completeStatistics.rightCoverage.toFixed(1)}%
                  </span>
                  {labels[alignment.right.side]} coverage
                </div>
              </div>
            </div>
          </div>
          {alignment.qualityWarnings.map((warning) => (
            <Alert
              key={warning.code}
              className="border-amber-300/70 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/30"
            >
              <AlertTitle>{warning.title}</AlertTitle>
              <AlertDescription>
                {warning.message} This advisory does not reject the alignment or
                change reconciliation.
              </AlertDescription>
            </Alert>
          ))}
          {alignment.fullLength.warnings.map((warning) => (
            <Alert key={warning}>
              <AlertTitle>Display note</AlertTitle>
              <AlertDescription>{warning}</AlertDescription>
            </Alert>
          ))}
          <div className="overflow-x-auto rounded-lg border bg-muted/20 p-3">
            <div className="mb-3 grid min-w-max gap-2 border-b pb-3 text-xs sm:grid-cols-2">
              <div className="flex items-baseline gap-2 rounded-md bg-background px-3 py-2 ring-1 ring-foreground/10">
                <span className="font-semibold">
                  {labels[alignment.left.side]}
                </span>
                <span className="text-muted-foreground">FASTA accession</span>
                <code className="font-semibold text-foreground">
                  {alignment.left.accession}
                </code>
              </div>
              <div className="flex items-baseline gap-2 rounded-md bg-background px-3 py-2 ring-1 ring-foreground/10">
                <span className="font-semibold">
                  {labels[alignment.right.side]}
                </span>
                <span className="text-muted-foreground">FASTA accession</span>
                <code className="font-semibold text-foreground">
                  {alignment.right.accession}
                </code>
              </div>
            </div>
            <div className="mb-4 flex min-w-max flex-wrap gap-x-5 gap-y-1 border-b pb-3 text-[11px]">
              <span className="font-medium text-[#C62828] dark:text-[#EF5350]">
                ━ {labels[alignment.left.side]} detected peptide
              </span>
              <span className="font-medium text-[#1565C0] dark:text-[#64B5F6]">
                ━ {labels[alignment.right.side]} detected peptide
              </span>
              <span className="text-muted-foreground">
                Sequence rows use accession-only labels; starting residue
                coordinates appear immediately before each sequence.
              </span>
            </div>
            {chunks}
          </div>
        </CardContent>
      </Card>
      {afterAlignment}
      {showTheoreticalDigest && (
        <TheoreticalDigestPanel
          key={`${alignment.left.side}:${alignment.left.accession}:${alignment.right.side}:${alignment.right.accession}`}
          left={{
            accession: alignment.left.accession,
            sequence: leftFullSequence,
            label: labels[alignment.left.side],
            detectedPeptides: alignment.left.detectedPeptides,
          }}
          right={{
            accession: alignment.right.accession,
            sequence: rightFullSequence,
            label: labels[alignment.right.side],
            detectedPeptides: alignment.right.detectedPeptides,
          }}
        />
      )}
    </>
  );
}

export function FastaExplorer({
  comparisonId,
  initialLabels,
}: {
  comparisonId?: string;
  initialLabels?: { old: string; new: string };
}) {
  const [oldFile, setOldFile] = useState<WorkbookSelection>();
  const [newFile, setNewFile] = useState<WorkbookSelection>();
  const [session, setSession] = useState<FastaExplorerSession>();
  const [query, setQuery] = useState("");
  const [searchSide, setSearchSide] = useState<"old" | "new" | "both">("both");
  const [searchField, setSearchField] =
    useState<FastaExplorerSearchField>("all-text");
  const [results, setResults] = useState<FastaExplorerEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Selection[]>([]);
  const [copySelection, setCopySelection] = useState<Selection[]>([]);
  const [detail, setDetail] = useState<FastaExplorerDetail>();
  const [loading, setLoading] = useState(false);
  const [alignment, setAlignment] = useState<FastaExplorerAlignment>();
  const [labels, setLabels] = useState(
    initialLabels ?? { ...newComparisonDatabaseLabels },
  );
  const [labelEdited, setLabelEdited] = useState({
    old: Boolean(initialLabels),
    new: Boolean(initialLabels),
  });
  const [status, setStatus] = useState(
    "Search both FASTA headers or accessions.",
  );

  useEffect(
    () => () => {
      if (session) void window.hcpCrosswalk.closeFastaExplorer(session.id);
    },
    [session],
  );

  const choose = async (side: "old" | "new") => {
    const file = await window.hcpCrosswalk.selectInputFile("fasta");
    if (!file) return;
    if (side === "old") setOldFile(file);
    else setNewFile(file);
    if (!labelEdited[side]) {
      setLabels((current) => ({
        ...current,
        [side]: suggestDatabaseLabel(
          file.name,
          side === "old" ? "Database A" : "Database B",
        ),
      }));
    }
  };

  const load = async () => {
    if (!oldFile || !newFile) return;
    setLoading(true);
    try {
      if (session) await window.hcpCrosswalk.closeFastaExplorer(session.id);
      const loaded = await window.hcpCrosswalk.loadFastaExplorer(
        oldFile.path,
        newFile.path,
        comparisonId,
        {
          old: cleanDatabaseLabel(labels.old, "Database A"),
          new: cleanDatabaseLabel(labels.new, "Database B"),
        },
      );
      setSession(loaded);
      setResults([]);
      setTotal(0);
      setSelected([]);
      setCopySelection([]);
      setAlignment(undefined);
      setStatus(
        `${loaded.oldEntries.toLocaleString()} ${loaded.labels.old} and ${loaded.newEntries.toLocaleString()} ${loaded.labels.new} FASTA entries loaded.`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "FASTA files could not be loaded",
      );
    } finally {
      setLoading(false);
    }
  };

  const search = async (nextOffset = 0) => {
    if (!session) return;
    setLoading(true);
    try {
      const response = await window.hcpCrosswalk.searchFastaExplorer(
        session.id,
        {
          query,
          side: searchSide,
          field: searchField,
          offset: nextOffset,
          limit: 100,
        },
      );
      setResults(response.entries);
      setTotal(response.total);
      setOffset(response.offset);
      setStatus(
        `${response.total.toLocaleString()} matching entries · Boolean query · ${searchField} · ${searchSide === "both" ? "both databases" : session.labels[searchSide]}.`,
      );
      setCopySelection([]);
      setAlignment(undefined);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Search failed");
    } finally {
      setLoading(false);
    }
  };

  const toggleSelection = (entry: FastaExplorerEntry) => {
    setSelected((current) => {
      const exists = current.some(
        (item) =>
          item.side === entry.side && item.accession === entry.accession,
      );
      if (exists)
        return current.filter(
          (item) =>
            item.side !== entry.side || item.accession !== entry.accession,
        );
      return [...current.slice(-1), entry];
    });
  };

  const toggleCopySelection = (entry: FastaExplorerEntry) => {
    setCopySelection((current) => {
      const exists = current.some(
        (item) =>
          item.side === entry.side && item.accession === entry.accession,
      );
      return exists
        ? current.filter(
            (item) =>
              item.side !== entry.side || item.accession !== entry.accession,
          )
        : [...current, entry];
    });
  };

  const loadDetails = async (entry: Selection) => {
    if (!session) return;
    try {
      const [loaded] = await window.hcpCrosswalk.getFastaExplorerDetails(
        session.id,
        [entry],
      );
      setDetail(loaded);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Protein details could not be loaded",
      );
    }
  };

  const copyEntries = async (
    entries: Selection[],
    format: "accessions" | "names" | "fasta",
  ) => {
    if (!session || !entries.length) return;
    try {
      const details = await window.hcpCrosswalk.getFastaExplorerDetails(
        session.id,
        entries,
      );
      const value =
        format === "accessions"
          ? details.map((entry) => entry.accession).join("\n")
          : format === "names"
            ? details.map((entry) => entry.name || entry.identifier).join("\n")
            : details.map((entry) => entry.fasta).join("");
      await copyText(
        value,
        format === "fasta" ? "Selected FASTA entries" : `Selected ${format}`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Selected entries could not be copied",
      );
    }
  };

  const align = async () => {
    if (!session || selected.length !== 2) return;
    setLoading(true);
    try {
      setAlignment(
        await window.hcpCrosswalk.alignFastaExplorer(
          session.id,
          selected[0],
          selected[1],
        ),
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Alignment failed");
    } finally {
      setLoading(false);
    }
  };

  const similar = async (entry: FastaExplorerEntry) => {
    if (!session) return;
    const targetSide = entry.side === "old" ? "new" : "old";
    setLoading(true);
    try {
      const matches = await window.hcpCrosswalk.findFastaSimilar(
        session.id,
        entry,
        targetSide,
        25,
      );
      setResults(matches);
      setTotal(matches.length);
      setOffset(0);
      setStatus(
        `Top sequence matches for ${entry.accession} in the ${session.labels[targetSide]} FASTA.`,
      );
      setSelected([entry]);
      setAlignment(undefined);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Similarity search failed",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1500px] space-y-5 p-5 lg:p-8">
      <div>
        <div className="flex items-center gap-2">
          <Dna className="size-6 text-primary" />
          <h1 className="text-xl font-semibold">FASTA Explorer</h1>
        </div>
        <p className="mt-2 max-w-4xl text-sm text-muted-foreground">
          Search and compare two complete protein databases without creating
          LC-MS reconciliation pairs.{" "}
          {comparisonId
            ? "This session is connected read-only to the open project, so detected proteins and peptides are identified."
            : "This is standalone theoretical FASTA Compare mode; no LC-MS project is required."}
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <FastaFileCard
          label={`${labels.old} FASTA`}
          file={oldFile}
          onChoose={() => void choose("old")}
        />
        <FastaFileCard
          label={`${labels.new} FASTA`}
          file={newFile}
          onChoose={() => void choose("new")}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1.5 text-xs font-medium">
          Database A display name
          <Input
            aria-label="FASTA Explorer Database A display name"
            value={labels.old}
            maxLength={32}
            onChange={(event) => {
              setLabelEdited((current) => ({ ...current, old: true }));
              setLabels((current) => ({ ...current, old: event.target.value }));
            }}
          />
        </label>
        <label className="space-y-1.5 text-xs font-medium">
          Database B display name
          <Input
            aria-label="FASTA Explorer Database B display name"
            value={labels.new}
            maxLength={32}
            onChange={(event) => {
              setLabelEdited((current) => ({ ...current, new: true }));
              setLabels((current) => ({ ...current, new: event.target.value }));
            }}
          />
        </label>
      </div>
      <Button
        disabled={!oldFile || !newFile || loading}
        onClick={() => void load()}
      >
        {loading ? <LoaderCircle className="animate-spin" /> : <Dna />} Load
        FASTA files
      </Button>

      {session && (
        <>
          <Alert>
            <Dna />
            <AlertTitle>
              {session.projectConnected
                ? "Project-connected explorer"
                : "Standalone theoretical comparison"}
            </AlertTitle>
            <AlertDescription>
              {session.labels.old}: {session.oldFileName} (
              {session.oldEntries.toLocaleString()}) ↔ {session.labels.new}:{" "}
              {session.newFileName} ({session.newEntries.toLocaleString()}).
              Explorer actions never change reconciliation.
            </AlertDescription>
          </Alert>
          <Card>
            <CardHeader>
              <CardTitle>Structured FASTA search</CardTitle>
              <CardDescription>
                Use AND or OR (case-insensitive), quotes for an exact phrase, or
                one accession per line.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-xs font-medium">
                  Database
                  <Select
                    value={searchSide}
                    onValueChange={(value) =>
                      value && setSearchSide(value as typeof searchSide)
                    }
                  >
                    <SelectTrigger aria-label="Search database">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="both">Both databases</SelectItem>
                      <SelectItem value="old">{session.labels.old}</SelectItem>
                      <SelectItem value="new">{session.labels.new}</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1.5 text-xs font-medium">
                  Field
                  <Select
                    value={searchField}
                    onValueChange={(value) =>
                      value && setSearchField(value as FastaExplorerSearchField)
                    }
                  >
                    <SelectTrigger aria-label="Search field">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all-text">All text fields</SelectItem>
                      <SelectItem value="accession">Accession</SelectItem>
                      <SelectItem value="identifier">Identifier</SelectItem>
                      <SelectItem value="name">Protein name</SelectItem>
                      <SelectItem value="header">
                        Complete FASTA header
                      </SelectItem>
                      <SelectItem value="sequence">
                        Amino-acid sequence
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="flex-1 space-y-1.5 text-xs font-medium">
                  Search terms
                  <Textarea
                    aria-label="FASTA search terms"
                    rows={3}
                    placeholder={
                      searchField === "sequence"
                        ? "Enter an amino-acid sequence"
                        : 'G3IA12 or "transforming growth factor"'
                    }
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <Button disabled={loading} onClick={() => void search(0)}>
                  {loading ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <Search />
                  )}
                  Search{" "}
                  {searchSide === "both" ? "both" : session.labels[searchSide]}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Example: G3IA12 or &quot;transforming growth factor&quot;.
                Adjacent terms imply AND, and AND is evaluated before OR. Lines,
                commas, and semicolons act as OR for pasted accession lists.
              </p>
              {searchField === "sequence" && (
                <p className="text-xs text-muted-foreground">
                  Boolean syntax also works for sequences. Quotes group one
                  contiguous sequence; spaces inside sequences are ignored.
                  Wildcards are not yet supported.
                </p>
              )}
            </CardContent>
          </Card>

          {selected.length > 0 && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2 pt-5">
                <span className="mr-2 text-sm font-semibold">
                  Comparison tray
                </span>
                {selected.map((item) => (
                  <Badge
                    key={`${item.side}:${item.accession}`}
                    variant="outline"
                  >
                    {session.labels[item.side]} · {item.accession}
                    <button
                      className="ml-1"
                      aria-label={`Remove ${item.accession}`}
                      onClick={() =>
                        setSelected((current) =>
                          current.filter((entry) => entry !== item),
                        )
                      }
                    >
                      <X className="size-3" />
                    </button>
                  </Badge>
                ))}
                <Button
                  size="sm"
                  disabled={selected.length !== 2 || loading}
                  onClick={() => void align()}
                >
                  <GitCompareArrows /> Align selected proteins
                </Button>
                {selected.length === 2 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void copyEntries(selected, "fasta")}
                  >
                    <ClipboardCopy /> Copy both FASTA
                  </Button>
                )}
              </CardContent>
            </Card>
          )}

          {copySelection.length > 0 && !alignment && (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-2 pt-5">
                <span className="mr-2 text-sm font-semibold">
                  {copySelection.length} selected for copying
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void copyEntries(copySelection, "accessions")}
                >
                  <ClipboardCopy /> Copy accessions
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void copyEntries(copySelection, "names")}
                >
                  <ClipboardCopy /> Copy names
                </Button>
                <Button
                  size="sm"
                  onClick={() => void copyEntries(copySelection, "fasta")}
                >
                  <ClipboardCopy /> Copy FASTA entries
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setCopySelection([])}
                >
                  Clear
                </Button>
              </CardContent>
            </Card>
          )}

          {alignment ? (
            <AlignmentView alignment={alignment} labels={session.labels} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>FASTA search results</CardTitle>
                <CardDescription>{status}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {results.map((entry) => (
                  <EntryRow
                    key={`${entry.side}:${entry.accession}`}
                    entry={entry}
                    selected={selected.some(
                      (item) =>
                        item.side === entry.side &&
                        item.accession === entry.accession,
                    )}
                    onSelect={() => toggleSelection(entry)}
                    onSimilar={() => void similar(entry)}
                    busy={loading}
                    labels={session.labels}
                    copySelected={copySelection.some(
                      (item) =>
                        item.side === entry.side &&
                        item.accession === entry.accession,
                    )}
                    onToggleCopy={() => toggleCopySelection(entry)}
                    onDetails={() => void loadDetails(entry)}
                  />
                ))}
                {!results.length && (
                  <p className="p-6 text-sm text-muted-foreground">
                    Enter an accession or header keyword. An empty search lists
                    all entries, 100 at a time.
                  </p>
                )}
              </CardContent>
              {total > 100 && (
                <div className="flex items-center justify-between border-t p-3 text-xs text-muted-foreground">
                  <span>
                    {offset + 1}–{Math.min(offset + 100, total)} of{" "}
                    {total.toLocaleString()}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={offset === 0 || loading}
                      onClick={() => void search(Math.max(0, offset - 100))}
                    >
                      <ArrowLeft /> Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={offset + 100 >= total || loading}
                      onClick={() => void search(offset + 100)}
                    >
                      Next <ArrowRight />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}
        </>
      )}
      <FastaDetailDialog
        detail={detail}
        label={detail && session ? session.labels[detail.side] : "Database"}
        onClose={() => setDetail(undefined)}
      />
    </main>
  );
}
