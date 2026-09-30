import { useEffect, useMemo, useState } from "react";
import {
  ClipboardCopy,
  Dna,
  FolderOpen,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { AlignmentView } from "@/components/fasta-explorer";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  FastaExplorerAlignment,
  UniqueInvestigationGroup,
  UniqueInvestigationHit,
  UniqueProteinInvestigationProgress,
  UniqueProteinInvestigationResult,
  UniqueReferenceHit,
  UniqueReferenceQueryOrigin,
  UniqueReferenceSearchResult,
  WorkbookSelection,
} from "@shared/ipc";
import type { DatabaseSide } from "@shared/domain";
import {
  cleanDatabaseLabel,
  suggestDatabaseLabel,
} from "@shared/database-labels";

function statusLabel(hit: UniqueInvestigationHit) {
  if (hit.targetStatus === "included-detected") return "Detected and included";
  if (hit.targetStatus === "excluded-or-below-minimum")
    return "Detected, but excluded/below minimum";
  return "Not detected";
}

function statusVariant(hit: UniqueInvestigationHit) {
  return hit.targetStatus === "included-detected" ? "default" : "outline";
}

function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

function tsvCell(value: string | number) {
  return String(value)
    .replace(/[\t\r\n]+/g, " ")
    .trim();
}

async function copyRowsForExcel(
  headings: string[],
  rows: Array<Array<string | number>>,
  successMessage: string,
) {
  await navigator.clipboard.writeText(
    [headings, ...rows]
      .map((row) => row.map((value) => tsvCell(value)).join("\t"))
      .join("\n"),
  );
  toast.success(successMessage);
}

function FileChoice({
  label,
  description,
  file,
  onChoose,
  disabled,
}: {
  label: string;
  description: string;
  file?: WorkbookSelection;
  onChoose: () => void;
  disabled: boolean;
}) {
  return (
    <div className="rounded-lg border p-4">
      <p className="text-sm font-semibold">{label}</p>
      <p className="mt-1 text-xs text-muted-foreground">{description}</p>
      <p className="mt-3 min-h-5 break-all font-mono text-xs">
        {file?.name ?? "No FASTA selected"}
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-3"
        disabled={disabled}
        onClick={onChoose}
      >
        <FolderOpen /> Choose FASTA
      </Button>
    </div>
  );
}

export function UniqueProteinInvestigationDialog({
  open,
  onOpenChange,
  comparisonId,
  sourceSide,
  labels,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  comparisonId: string;
  sourceSide: DatabaseSide;
  labels: { old: string; new: string };
}) {
  const targetSide: DatabaseSide = sourceSide === "old" ? "new" : "old";
  const sourceLabel = labels[sourceSide];
  const targetLabel = labels[targetSide];
  const [sourceFile, setSourceFile] = useState<WorkbookSelection>();
  const [targetFile, setTargetFile] = useState<WorkbookSelection>();
  const [running, setRunning] = useState(false);
  const [progress, setProgress] =
    useState<UniqueProteinInvestigationProgress>();
  const [result, setResult] = useState<UniqueProteinInvestigationResult>();
  const [query, setQuery] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string>();
  const [alignment, setAlignment] = useState<FastaExplorerAlignment>();
  const [aligning, setAligning] = useState(false);
  const [useMaximumWidth, setUseMaximumWidth] = useState(true);

  useEffect(
    () => window.hcpCrosswalk.onUniqueProteinInvestigationProgress(setProgress),
    [],
  );

  const selectedGroup = result?.groups.find(
    (group) => group.proteinId === selectedGroupId,
  );
  const visibleGroups = useMemo(() => {
    if (!result) return [];
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return result.groups;
    return result.groups.filter((group) =>
      [
        group.representativeAccession,
        ...group.groupedAccessions,
        group.proteinName,
        group.bestHit?.targetAccession ?? "",
        group.bestHit?.targetName ?? "",
      ].some((value) => value.toLocaleLowerCase().includes(normalized)),
    );
  }, [query, result]);

  const choose = async (side: "source" | "target") => {
    const file = await window.hcpCrosswalk.selectInputFile("fasta");
    if (!file) return;
    if (side === "source") setSourceFile(file);
    else setTargetFile(file);
  };

  const closeResult = async () => {
    if (result)
      await window.hcpCrosswalk.closeUniqueProteinInvestigation(result.id);
    setResult(undefined);
    setSelectedGroupId(undefined);
    setAlignment(undefined);
  };

  const run = async () => {
    if (!sourceFile || !targetFile) return;
    if (result) await closeResult();
    setRunning(true);
    setProgress({
      stage: "validating",
      message: "Starting unique-protein investigation…",
    });
    try {
      const generated = await window.hcpCrosswalk.runUniqueProteinInvestigation(
        comparisonId,
        sourceSide,
        sourceFile.path,
        targetFile.path,
      );
      setResult(generated);
      setSelectedGroupId(generated.groups[0]?.proteinId);
      toast.success(
        `${generated.uniqueGroupCount.toLocaleString()} ${sourceLabel} unique protein groups investigated`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unique-protein investigation failed",
      );
    } finally {
      setRunning(false);
      setProgress(undefined);
    }
  };

  const cancel = async () => {
    await window.hcpCrosswalk.cancelUniqueProteinInvestigation();
  };

  const inspect = async (hit: UniqueInvestigationHit) => {
    if (!result) return;
    setAligning(true);
    setAlignment(undefined);
    try {
      setAlignment(
        await window.hcpCrosswalk.alignUniqueProteinInvestigation(
          result.id,
          hit.queryAccession,
          hit.targetAccession,
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Alignment could not be generated",
      );
    } finally {
      setAligning(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      void cancel();
      void closeResult();
    }
    onOpenChange(next);
  };

  const copySummary = async () => {
    await copyRowsForExcel(
      [
        "Row",
        `${sourceLabel} Representative`,
        `${sourceLabel} Protein Name`,
        "Members",
        `Best ${targetLabel} Accession`,
        `${targetLabel} Search Status`,
        "Batch-screening Identity (%)",
        `Batch-screening ${sourceLabel} Coverage (%)`,
        `Batch-screening ${targetLabel} Coverage (%)`,
        "Conserved Detected Peptides",
        "Mapped Detected Peptides",
        "Interpretation",
      ],
      visibleGroups.map((group, index) => {
        const hit = group.bestHit;
        return [
          index + 1,
          group.representativeAccession,
          group.proteinName || "No description",
          group.members.length,
          hit?.targetAccession ?? "No match",
          hit ? statusLabel(hit) : "No match",
          hit?.identity.toFixed(1) ?? "",
          hit?.queryCoverage.toFixed(1) ?? "",
          hit?.targetCoverage.toFixed(1) ?? "",
          hit?.conservedDetectedPeptides ?? "",
          hit?.mappedDetectedPeptides ?? "",
          hit?.interpretation ?? `No ${targetLabel} match returned at E ≤ 10.`,
        ];
      }),
      `${visibleGroups.length.toLocaleString()} investigation summary rows copied for Excel`,
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="h-[94vh] resize-x grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0"
        style={{
          width: useMaximumWidth ? "98vw" : "88vw",
          maxWidth: useMaximumWidth ? "2400px" : "1700px",
          minWidth: "min(760px, calc(100vw - 2rem))",
        }}
      >
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <div className="flex items-center justify-between gap-4">
            <DialogTitle>
              {sourceLabel}-unique protein database investigation
            </DialogTitle>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mr-2 shrink-0"
              onClick={() => setUseMaximumWidth((current) => !current)}
            >
              {useMaximumWidth ? <Minimize2 /> : <Maximize2 />}
              {useMaximumWidth ? "Standard width" : "Use maximum width"}
            </Button>
          </div>
          <DialogDescription>
            Batch-search every current {sourceLabel} unique protein group
            against every sequence in the complete {targetLabel} FASTA. This
            read-only investigation never changes reconciliation.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-5 overflow-auto p-5">
          {!result && (
            <>
              <Alert>
                <Dna />
                <AlertTitle>Select the original project FASTA files</AlertTitle>
                <AlertDescription>
                  HCP Crosswalk verifies both files against the SHA-256 hashes
                  saved during normalization. The {sourceLabel} FASTA supplies
                  every member sequence in each unique group; the {targetLabel}{" "}
                  FASTA supplies detected and undetected search targets.
                </AlertDescription>
              </Alert>
              <div className="grid gap-4 md:grid-cols-2">
                <FileChoice
                  label={`${sourceLabel} FASTA — query source`}
                  description={`Choose the clean ${sourceLabel} FASTA used to create this project.`}
                  file={sourceFile}
                  disabled={running}
                  onChoose={() => void choose("source")}
                />
                <FileChoice
                  label={`${targetLabel} FASTA — complete target database`}
                  description={`Choose the clean ${targetLabel} FASTA used to create this project.`}
                  file={targetFile}
                  disabled={running}
                  onChoose={() => void choose("target")}
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="button"
                  disabled={!sourceFile || !targetFile || running}
                  onClick={() => void run()}
                >
                  {running ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <Search />
                  )}
                  Run batch BLAST investigation
                </Button>
                {running && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void cancel()}
                  >
                    <X /> Cancel
                  </Button>
                )}
                {progress && (
                  <span className="text-sm text-muted-foreground">
                    {progress.message}
                  </span>
                )}
              </div>
            </>
          )}

          {result && (
            <>
              <Alert>
                <Dna />
                <AlertTitle>
                  {result.uniqueGroupCount.toLocaleString()} {sourceLabel}{" "}
                  unique groups searched against{" "}
                  {result.targetEntryCount.toLocaleString()} {targetLabel} FASTA
                  entries
                </AlertTitle>
                <AlertDescription>
                  {result.queriedMemberCount.toLocaleString()} group-member
                  sequences queried. Best-hit interpretations are advisory and
                  do not change unique status or reconciliation decisions.
                </AlertDescription>
              </Alert>
              <Alert>
                <Dna />
                <AlertTitle>
                  Why table and inspected alignment metrics can differ
                </AlertTitle>
                <AlertDescription>
                  Identity and coverage in the tables are from the fast batch
                  database screen using standard BLASTP and its strongest HSP.
                  Inspecting a match reruns only that pair with Sensitive BLAST
                  and may select a different non-overlapping HSP chain. The
                  inspected alignment therefore has its own identity and
                  directional coverage values. Both analyses are read-only and
                  neither changes reconciliation.
                </AlertDescription>
              </Alert>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full max-w-xl">
                  <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label="Search unique-protein investigation results"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={`Search ${sourceLabel} group or best ${targetLabel} match`}
                    className="pl-8"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!visibleGroups.length}
                    onClick={() => void copySummary()}
                  >
                    <ClipboardCopy /> Copy visible table for Excel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void closeResult()}
                  >
                    Run another investigation
                  </Button>
                </div>
              </div>
              <div className="max-h-[45vh] overflow-auto rounded-lg border [scrollbar-gutter:stable]">
                <table className="w-[1950px] table-fixed caption-bottom text-sm">
                  <TableHeader className="sticky top-0 z-10 bg-popover">
                    <TableRow>
                      <TableHead className="w-14">#</TableHead>
                      <TableHead className="w-44">
                        {sourceLabel} representative
                      </TableHead>
                      <TableHead className="w-64">
                        {sourceLabel} protein name
                      </TableHead>
                      <TableHead className="w-24 text-right">Members</TableHead>
                      <TableHead className="w-48">
                        Best {targetLabel} accession
                      </TableHead>
                      <TableHead className="w-56">
                        {targetLabel} search status
                      </TableHead>
                      <TableHead className="w-24 text-right">
                        Batch identity
                      </TableHead>
                      <TableHead className="w-28 text-right">
                        Batch {sourceLabel} coverage
                      </TableHead>
                      <TableHead className="w-28 text-right">
                        Batch {targetLabel} coverage
                      </TableHead>
                      <TableHead className="w-40 whitespace-normal text-right leading-tight">
                        Peptides conserved
                      </TableHead>
                      <TableHead className="w-80">Interpretation</TableHead>
                      <TableHead className="w-32">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleGroups.map((group, index) => {
                      const hit = group.bestHit;
                      return (
                        <TableRow key={group.proteinId}>
                          <TableCell className="text-muted-foreground tabular-nums">
                            {index + 1}
                          </TableCell>
                          <TableCell className="whitespace-normal break-all font-mono font-semibold">
                            {group.representativeAccession}
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            {group.proteinName || "No description"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {group.members.length}
                          </TableCell>
                          <TableCell className="whitespace-normal break-all font-mono">
                            {hit?.targetAccession ?? "No match"}
                          </TableCell>
                          <TableCell>
                            {hit ? (
                              <Badge variant={statusVariant(hit)}>
                                {statusLabel(hit)}
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {hit ? formatPercent(hit.identity) : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {hit ? formatPercent(hit.queryCoverage) : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {hit ? formatPercent(hit.targetCoverage) : "—"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {hit
                              ? `${hit.conservedDetectedPeptides}/${hit.mappedDetectedPeptides}`
                              : "—"}
                          </TableCell>
                          <TableCell className="whitespace-normal text-xs">
                            {hit?.interpretation ??
                              `No ${targetLabel} match returned at E ≤ 10.`}
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSelectedGroupId(group.proteinId);
                                setAlignment(undefined);
                              }}
                            >
                              View matches
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </table>
              </div>

              {selectedGroup && (
                <GroupMatches
                  group={selectedGroup}
                  sourceLabel={sourceLabel}
                  targetLabel={targetLabel}
                  aligning={aligning}
                  onInspect={(hit) => void inspect(hit)}
                />
              )}
              {alignment && (
                <AlignmentView
                  alignment={alignment}
                  labels={labels}
                  afterAlignment={
                    <ReferenceInvestigationPanel
                      key={`${alignment.left.accession}:${alignment.right.accession}`}
                      investigationId={result.id}
                      alignment={alignment}
                      labels={labels}
                    />
                  }
                />
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReferenceInvestigationPanel({
  investigationId,
  alignment,
  labels,
}: {
  investigationId: string;
  alignment: FastaExplorerAlignment;
  labels: { old: string; new: string };
}) {
  const [referenceFile, setReferenceFile] = useState<WorkbookSelection>();
  const [referenceLabel, setReferenceLabel] = useState("Reference Proteome");
  const [selected, setSelected] = useState<
    Record<UniqueReferenceQueryOrigin, boolean>
  >({ source: true, target: true });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<UniqueReferenceSearchResult>();
  const [referenceAlignment, setReferenceAlignment] =
    useState<FastaExplorerAlignment>();
  const [aligningKey, setAligningKey] = useState<string>();

  const chooseReference = async () => {
    const file = await window.hcpCrosswalk.selectInputFile("fasta");
    if (!file) return;
    setReferenceFile(file);
    setReferenceLabel(suggestDatabaseLabel(file.name, "Reference Proteome"));
    setResult(undefined);
    setReferenceAlignment(undefined);
  };

  const runReferenceSearch = async () => {
    if (!referenceFile) return;
    const queries = [
      ...(selected.source
        ? [
            {
              origin: "source" as const,
              accession: alignment.left.accession,
            },
          ]
        : []),
      ...(selected.target
        ? [
            {
              origin: "target" as const,
              accession: alignment.right.accession,
            },
          ]
        : []),
    ];
    if (!queries.length) return;
    setRunning(true);
    setReferenceAlignment(undefined);
    try {
      const generated = await window.hcpCrosswalk.searchUniqueProteinReference(
        investigationId,
        referenceFile.path,
        queries,
      );
      setResult(generated);
      toast.success(
        `${generated.queries.length} project protein${generated.queries.length === 1 ? "" : "s"} searched against the reference FASTA`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Reference FASTA search failed",
      );
    } finally {
      setRunning(false);
    }
  };

  const inspectReference = async (hit: UniqueReferenceHit) => {
    if (!result) return;
    const key = `${hit.queryOrigin}:${hit.queryAccession}:${hit.referenceAccession}`;
    setAligningKey(key);
    setReferenceAlignment(undefined);
    try {
      setReferenceAlignment(
        await window.hcpCrosswalk.alignUniqueProteinReference(
          investigationId,
          result.id,
          hit.queryOrigin,
          hit.queryAccession,
          hit.referenceAccession,
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Reference alignment could not be generated",
      );
    } finally {
      setAligningKey(undefined);
    }
  };

  const hasSelection = selected.source || selected.target;
  const effectiveReferenceLabel = cleanDatabaseLabel(
    referenceLabel,
    "Reference Proteome",
  );
  const referenceLabels = referenceAlignment
    ? {
        ...labels,
        [referenceAlignment.right.side]: effectiveReferenceLabel,
      }
    : labels;

  return (
    <section className="space-y-4 rounded-lg border-2 border-primary/20 bg-primary/[0.02] p-4">
      <div>
        <h3 className="text-base font-semibold">
          Search the inspected proteins against a reference FASTA
        </h3>
        <p className="mt-1 text-sm leading-5 text-muted-foreground">
          Optionally compare either or both displayed project proteins with a
          separate reference proteome such as mouse RefSeq. This temporary,
          read-only analysis does not change reconciliation, unique status, or
          the saved project.
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(18rem,1fr)_minmax(24rem,1.4fr)_auto] xl:items-end">
        <div>
          <label
            htmlFor="reference-proteome-nickname"
            className="text-sm font-semibold"
          >
            Reference proteome nickname
          </label>
          <Input
            id="reference-proteome-nickname"
            value={referenceLabel}
            maxLength={32}
            disabled={running}
            className="mt-2"
            placeholder="e.g., Mouse RefSeq"
            onChange={(event) => setReferenceLabel(event.target.value)}
          />
          <p className="mt-2 min-h-5 break-all font-mono text-xs text-muted-foreground">
            {referenceFile?.name ?? "No reference FASTA selected"}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-2"
            disabled={running}
            onClick={() => void chooseReference()}
          >
            <FolderOpen /> Choose reference FASTA
          </Button>
        </div>
        <fieldset className="space-y-2 rounded-md border p-3">
          <legend className="px-1 text-xs font-semibold">
            Project proteins to search
          </legend>
          {(
            [
              ["source", alignment.left, labels[alignment.left.side]],
              ["target", alignment.right, labels[alignment.right.side]],
            ] as const
          ).map(([origin, entry, label]) => (
            <label
              key={origin}
              className="flex cursor-pointer items-start gap-2 text-sm"
            >
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-primary"
                checked={selected[origin]}
                disabled={running}
                onChange={(event) =>
                  setSelected((current) => ({
                    ...current,
                    [origin]: event.target.checked,
                  }))
                }
              />
              <span>
                <span className="font-mono font-semibold">
                  {entry.accession}
                </span>{" "}
                <span className="text-muted-foreground">({label})</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={!referenceFile || !hasSelection || running}
            onClick={() => void runReferenceSearch()}
          >
            {running ? <LoaderCircle className="animate-spin" /> : <Search />}
            BLAST selected protein
            {selected.source && selected.target ? "s" : ""}
          </Button>
          {running && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void window.hcpCrosswalk.cancelUniqueProteinInvestigation()
              }
            >
              <X /> Cancel
            </Button>
          )}
        </div>
      </div>

      {result && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Searched against {result.referenceEntryCount.toLocaleString()}{" "}
            entries in {effectiveReferenceLabel} (
            <span className="font-mono">{result.referenceFileName}</span>); the
            five highest-bit-score matches are retained for each query.
          </p>
          {result.queries.map((query) => (
            <div
              key={`${query.origin}:${query.accession}`}
              className="space-y-2"
            >
              <h4 className="font-semibold">
                {effectiveReferenceLabel} matches for {query.accession}
                {query.name ? ` — ${query.name}` : ""}
              </h4>
              <div className="overflow-auto rounded-md border">
                <table className="w-[1180px] table-fixed caption-bottom text-sm">
                  <TableHeader className="bg-popover">
                    <TableRow>
                      <TableHead className="w-44">
                        {effectiveReferenceLabel} accession
                      </TableHead>
                      <TableHead className="w-80">Protein name</TableHead>
                      <TableHead className="w-24 text-right">
                        Batch identity
                      </TableHead>
                      <TableHead className="w-28 whitespace-normal text-right leading-tight">
                        Batch query coverage
                      </TableHead>
                      <TableHead className="w-32 whitespace-normal text-right leading-tight">
                        Batch {effectiveReferenceLabel} coverage
                      </TableHead>
                      <TableHead className="w-28 text-right">E-value</TableHead>
                      <TableHead className="w-32">Alignment</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {query.hits.map((hit) => {
                      const key = `${hit.queryOrigin}:${hit.queryAccession}:${hit.referenceAccession}`;
                      return (
                        <TableRow key={key}>
                          <TableCell className="break-all font-mono font-semibold">
                            {hit.referenceAccession}
                          </TableCell>
                          <TableCell className="whitespace-normal">
                            {hit.referenceName ||
                              hit.referenceDescription ||
                              "No description"}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatPercent(hit.identity)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatPercent(hit.queryCoverage)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatPercent(hit.referenceCoverage)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs">
                            {hit.eValue.toExponential(2)}
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={Boolean(aligningKey)}
                              onClick={() => void inspectReference(hit)}
                            >
                              {aligningKey === key ? (
                                <LoaderCircle className="animate-spin" />
                              ) : (
                                <Dna />
                              )}
                              Inspect
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {!query.hits.length && (
                      <TableRow>
                        <TableCell
                          colSpan={7}
                          className="text-muted-foreground"
                        >
                          No reference match returned at E ≤ 10.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {referenceAlignment && (
        <AlignmentView
          alignment={referenceAlignment}
          labels={referenceLabels}
          showTheoreticalDigest={false}
        />
      )}
    </section>
  );
}

function GroupMatches({
  group,
  sourceLabel,
  targetLabel,
  aligning,
  onInspect,
}: {
  group: UniqueInvestigationGroup;
  sourceLabel: string;
  targetLabel: string;
  aligning: boolean;
  onInspect: (hit: UniqueInvestigationHit) => void;
}) {
  const matchRows = group.members.flatMap((member) =>
    member.hits.map((hit) => ({ member, hit })),
  );
  const copyMatches = async () => {
    await copyRowsForExcel(
      [
        `${sourceLabel} Member`,
        `${targetLabel} Match`,
        `${targetLabel} Protein Name`,
        `${targetLabel} Search Status`,
        "Batch-screening Identity (%)",
        `Batch-screening ${sourceLabel} Coverage (%)`,
        `Batch-screening ${targetLabel} Coverage (%)`,
        "Conserved Detected Peptides",
        "Mapped Detected Peptides",
        "E-value",
        "Bit Score",
        "Interpretation",
      ],
      matchRows.map(({ member, hit }) => [
        member.accession,
        hit.targetAccession,
        hit.targetName || hit.targetDescription || "No description",
        statusLabel(hit),
        hit.identity.toFixed(1),
        hit.queryCoverage.toFixed(1),
        hit.targetCoverage.toFixed(1),
        hit.conservedDetectedPeptides,
        hit.mappedDetectedPeptides,
        hit.eValue,
        hit.bitScore,
        hit.interpretation,
      ]),
      `${matchRows.length.toLocaleString()} top-match rows copied for Excel`,
    );
  };
  return (
    <section className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">
            Top {targetLabel} matches for {group.representativeAccession}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            The group contains {group.groupedAccessions.length.toLocaleString()}{" "}
            accession(s), and {group.members.length.toLocaleString()} member
            sequence(s) were searched. Detected-peptide counts are mapped
            separately to each {sourceLabel} member.
          </p>
          {group.missingSourceAccessions.length > 0 && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
              {group.missingSourceAccessions.length.toLocaleString()} grouped
              accession(s) were not found in the selected {sourceLabel} FASTA.
            </p>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!matchRows.length}
          onClick={() => void copyMatches()}
        >
          <ClipboardCopy /> Copy matches for Excel
        </Button>
      </div>
      <div className="max-h-[38vh] overflow-auto rounded-md border">
        <table className="w-[1440px] table-fixed caption-bottom text-sm">
          <TableHeader className="sticky top-0 z-10 bg-popover">
            <TableRow>
              <TableHead className="w-40">{sourceLabel} member</TableHead>
              <TableHead className="w-40">{targetLabel} match</TableHead>
              <TableHead className="w-72">{targetLabel} protein name</TableHead>
              <TableHead className="w-52">
                {targetLabel} search status
              </TableHead>
              <TableHead className="w-24 whitespace-normal text-right leading-tight">
                Batch identity
              </TableHead>
              <TableHead className="w-28 whitespace-normal text-right leading-tight">
                Batch {sourceLabel} coverage
              </TableHead>
              <TableHead className="w-28 whitespace-normal text-right leading-tight">
                Batch {targetLabel} coverage
              </TableHead>
              <TableHead className="w-36 whitespace-normal text-right leading-tight">
                Conserved peptides
              </TableHead>
              <TableHead className="w-32">Alignment</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.members.flatMap((member) =>
              member.hits.length
                ? member.hits.map((hit) => (
                    <TableRow
                      key={`${member.accession}:${hit.targetAccession}`}
                    >
                      <TableCell className="break-all font-mono font-semibold">
                        {member.accession}
                      </TableCell>
                      <TableCell className="break-all font-mono">
                        {hit.targetAccession}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {hit.targetName ||
                          hit.targetDescription ||
                          "No description"}
                      </TableCell>
                      <TableCell>{statusLabel(hit)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPercent(hit.identity)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPercent(hit.queryCoverage)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatPercent(hit.targetCoverage)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {hit.conservedDetectedPeptides}/
                        {hit.mappedDetectedPeptides}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={aligning}
                          onClick={() => onInspect(hit)}
                        >
                          {aligning ? (
                            <LoaderCircle className="animate-spin" />
                          ) : (
                            <Dna />
                          )}
                          Inspect
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                : [
                    <TableRow key={`${member.accession}:none`}>
                      <TableCell className="font-mono font-semibold">
                        {member.accession}
                      </TableCell>
                      <TableCell colSpan={8} className="text-muted-foreground">
                        No {targetLabel} match returned at E ≤ 10.
                      </TableCell>
                    </TableRow>,
                  ],
            )}
          </TableBody>
        </table>
      </div>
    </section>
  );
}
