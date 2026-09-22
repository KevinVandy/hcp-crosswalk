import { useEffect, useState } from "react";
import {
  Ban,
  Clipboard,
  Download,
  ExternalLink,
  LoaderCircle,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";

import { ClassificationBadge } from "@/components/classification-badge";
import {
  ExclusionDialog,
  type ExclusionDialogTarget,
} from "@/components/exclusion-dialog";
import { HelpLabel } from "@/components/help-tooltip";
import { PeptideEvidenceTable } from "@/components/peptide-evidence-table";
import { SequenceAlignment } from "@/components/sequence-alignment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  countSharedDetectedPeptides,
  normalizeComparisonSides,
} from "@/lib/comparison-view";
import type {
  ComparisonProject,
  ComparisonRow,
  ExclusionRequest,
  PairDisposition,
  PairAlignmentRescue,
  PeptideEvidence,
  ProteinGroup,
  ReviewStatus,
  WarningAcknowledgement,
} from "@/lib/domain";
import { pairDispositionLabels } from "@shared/reconciliation";

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function ProteinRecordCard({
  label,
  protein,
  tone,
  onExclude,
}: {
  label: string;
  protein?: ProteinGroup;
  tone: "old" | "new";
  onExclude?: () => void;
}) {
  return (
    <div
      className={
        tone === "old"
          ? "rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3"
          : "rounded-xl border border-sky-500/25 bg-sky-500/5 p-3"
      }
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold tracking-[0.12em] text-foreground/70 uppercase">
          {label}
        </p>
        {protein && (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-xs">
              {protein.length.toLocaleString()} aa
            </Badge>
            {onExclude && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                className="text-destructive"
                onClick={onExclude}
              >
                <Ban /> Exclude protein
              </Button>
            )}
          </div>
        )}
      </div>
      {protein ? (
        <>
          <div className="mt-2 flex items-start gap-2">
            <p className="select-text break-words font-mono text-sm font-semibold">
              {protein.accessions.join(", ")}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0"
              aria-label={`Copy ${label} accessions`}
              onClick={() => {
                void navigator.clipboard.writeText(
                  protein.accessions.join("\n"),
                );
                toast.success(`${label} accessions copied`);
              }}
            >
              <Clipboard />
            </Button>
          </div>
          {protein.sourceGrouping && (
            <p className="mt-1 text-xs font-medium text-foreground/75">
              {protein.sourceGrouping.sourceFormat === "proteinpilot"
                ? "ProteinPilot"
                : "Skyline"}{" "}
              source group · {protein.accessions.length.toLocaleString()} member
              {protein.accessions.length === 1 ? "" : "s"} · representative{" "}
              <span className="font-mono">
                {protein.sourceGrouping.representativeAccession}
              </span>
            </p>
          )}
          {protein.preferredNames.length > 0 && (
            <p className="mt-1 text-xs font-medium">
              {protein.preferredNames.join(", ")}
            </p>
          )}
          {protein.names.length > 0 && (
            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
              {protein.names.join(" · ")}
            </p>
          )}
          <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
            {protein.descriptions[0] || "No description supplied"}
          </p>
        </>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          No candidate in this database.
        </p>
      )}
    </div>
  );
}

function MetadataCard({
  label,
  protein,
}: {
  label: string;
  protein?: ProteinGroup;
}) {
  return (
    <div className="rounded-xl border p-4">
      <p className="text-xs font-semibold tracking-wider uppercase">{label}</p>
      {protein ? (
        <dl className="mt-3 space-y-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Accessions</dt>
            <dd className="mt-0.5 break-words font-mono">
              {protein.accessions.join(", ")}
            </dd>
          </div>
          {protein.sourceGrouping && (
            <div>
              <dt className="text-xs text-muted-foreground">Source grouping</dt>
              <dd className="mt-0.5">
                {protein.sourceGrouping.sourceFormat === "proteinpilot"
                  ? "ProteinPilot"
                  : "Skyline"}{" "}
                native group; representative accession{" "}
                <span className="font-mono">
                  {protein.sourceGrouping.representativeAccession}
                </span>
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-muted-foreground">Length</dt>
            <dd className="mt-0.5">{protein.length.toLocaleString()} aa</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Preferred names</dt>
            <dd className="mt-0.5">
              {protein.preferredNames.join(", ") || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Protein names</dt>
            <dd className="mt-0.5 break-words">
              {protein.names.join(" · ") || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Description</dt>
            <dd className="mt-0.5 break-words">
              {protein.descriptions.join(" · ") || "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Detected peptides</dt>
            <dd className="mt-0.5">{protein.peptideCount.toLocaleString()}</dd>
          </div>
        </dl>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          No protein record is available.
        </p>
      )}
    </div>
  );
}

export function ComparisonDetailSheet({
  row,
  allRows = [],
  warningAcknowledgements = [],
  onClose,
  onSelectPair,
  onReview,
  onReconcile,
  onExportPairFasta,
  onExclude,
  alignmentRescue,
  onAlignmentRescue,
  onPreferredAlignment,
  onExportAlignmentFigure,
  alignmentEngine,
  databaseLabels = { old: "Old", new: "New" },
}: {
  row?: ComparisonRow;
  allRows?: ComparisonRow[];
  warningAcknowledgements?: WarningAcknowledgement[];
  onClose: () => void;
  onSelectPair?: (id: string) => void;
  onReview: (id: string, status: ReviewStatus, note: string) => void;
  onReconcile?: (
    id: string,
    disposition: PairDisposition,
    note: string,
  ) => Promise<boolean | void>;
  onExportPairFasta?: (id: string) => void;
  onExclude?: (request: ExclusionRequest) => Promise<void>;
  alignmentRescue?: PairAlignmentRescue;
  onAlignmentRescue?: (pairId: string) => Promise<void>;
  onPreferredAlignment?: (pairId: string, resultId: string) => Promise<void>;
  onExportAlignmentFigure?: (
    contents: string,
    suggestedFileName: string,
  ) => Promise<boolean>;
  alignmentEngine?: ComparisonProject["engine"];
  databaseLabels?: { old: string; new: string };
}) {
  const [draftNote, setDraftNote] = useState("");
  const [draftDisposition, setDraftDisposition] = useState<PairDisposition>(
    "needs-reconciliation",
  );
  const [savingAction, setSavingAction] = useState<"save" | "save-close">();
  const [exclusionTarget, setExclusionTarget] =
    useState<ExclusionDialogTarget>();

  useEffect(() => {
    setDraftNote(row?.reviewNote ?? "");
    setDraftDisposition(
      row?.reconciliation?.current ??
        (row?.reviewStatus === "exact-match" ||
        row?.reviewStatus === "equivalent"
          ? "accepted-equivalent"
          : row?.reviewStatus === "unique"
            ? "rejected-distinct"
            : "needs-reconciliation"),
    );
    setSavingAction(undefined);
  }, [
    row?.id,
    row?.reconciliation?.current,
    row?.reviewNote,
    row?.reviewStatus,
  ]);

  const sides = row ? normalizeComparisonSides(row) : undefined;
  const candidateRows = row
    ? {
        old: allRows
          .filter(
            (candidate) =>
              sides?.oldProtein &&
              normalizeComparisonSides(candidate).oldProtein?.id ===
                sides.oldProtein.id,
          )
          .sort(
            (left, right) =>
              right.peptideMetrics.sharedDetectedCount -
                left.peptideMetrics.sharedDetectedCount ||
              Number(right.exact) - Number(left.exact) ||
              left.id.localeCompare(right.id),
          ),
        new: allRows
          .filter(
            (candidate) =>
              sides?.newProtein &&
              normalizeComparisonSides(candidate).newProtein?.id ===
                sides.newProtein.id,
          )
          .sort(
            (left, right) =>
              right.peptideMetrics.sharedDetectedCount -
                left.peptideMetrics.sharedDetectedCount ||
              Number(right.exact) - Number(left.exact) ||
              left.id.localeCompare(right.id),
          ),
      }
    : { old: [], new: [] };
  const pairWarningAcknowledgements = row
    ? warningAcknowledgements.filter(
        (acknowledgement) => acknowledgement.pairId === row.id,
      )
    : [];
  const sharedPeptides = row?.peptideMetrics.sharedDetectedCount ?? 0;
  const pairFasta =
    row && sides?.oldProtein && sides.newProtein
      ? `>old|${sides.oldProtein.accessions.join("|")}\n${sides.oldProtein.sequence}\n>new|${sides.newProtein.accessions.join("|")}\n${sides.newProtein.sequence}\n`
      : "";
  const blastCommand =
    "blastp -query old.fa -subject new.fa -task blastp -matrix BLOSUM62 -word_size 3 -gapopen 11 -gapextend 1 -seg yes -comp_based_stats 2 -evalue 10 -outfmt '6 qseqid sseqid qlen slen pident ppos length nident positive mismatch gaps gapopen qstart qend sstart send evalue bitscore qseq sseq'";

  const saveReview = async (closeAfterSave: boolean) => {
    if (!row || savingAction) return;
    setSavingAction(closeAfterSave ? "save-close" : "save");
    try {
      let saved = true;
      if (onReconcile) {
        saved =
          (await onReconcile(row.id, draftDisposition, draftNote)) !== false;
      } else {
        const status: ReviewStatus =
          draftDisposition === "accepted-equivalent"
            ? row.exact
              ? "exact-match"
              : "equivalent"
            : draftDisposition === "needs-reconciliation"
              ? "needs-review"
              : "unique";
        onReview(row.id, status, draftNote);
      }
      if (saved && closeAfterSave) onClose();
    } finally {
      setSavingAction(undefined);
    }
  };

  return (
    <>
      <Sheet open={Boolean(row)} onOpenChange={(open) => !open && onClose()}>
        <SheetContent className="w-[min(96vw,1120px)]! sm:max-w-none!">
          {row && sides && (
            <>
              <SheetHeader className="border-b px-6 py-5 pr-14">
                <div className="flex flex-wrap items-center gap-2">
                  <ClassificationBadge row={row} />
                  <Badge variant="secondary">
                    {databaseLabels.old} reference
                  </Badge>
                  <Badge variant="outline">
                    {databaseLabels.new} candidate
                  </Badge>
                </div>
                <SheetTitle className="mt-2">Protein comparison</SheetTitle>
                <SheetDescription>
                  {databaseLabels.old} and {databaseLabels.new} records are
                  shown independently even when their complete amino-acid
                  sequences are identical.
                </SheetDescription>
                <div className="grid gap-3 pt-3 md:grid-cols-2">
                  <ProteinRecordCard
                    label={`${databaseLabels.old} database`}
                    protein={sides.oldProtein}
                    tone="old"
                    onExclude={
                      sides.oldProtein && onExclude
                        ? () =>
                            setExclusionTarget({
                              targetType: "protein-group",
                              side: "old",
                              proteinId: sides.oldProtein!.id,
                              reason: "incorrect-identification",
                              note: "",
                              label: `${databaseLabels.old} protein group ${sides.oldProtein!.accessions.join(", ")}`,
                            })
                        : undefined
                    }
                  />
                  <ProteinRecordCard
                    label={`${databaseLabels.new} database`}
                    protein={sides.newProtein}
                    tone="new"
                    onExclude={
                      sides.newProtein && onExclude
                        ? () =>
                            setExclusionTarget({
                              targetType: "protein-group",
                              side: "new",
                              proteinId: sides.newProtein!.id,
                              reason: "incorrect-identification",
                              note: "",
                              label: `${databaseLabels.new} protein group ${sides.newProtein!.accessions.join(", ")}`,
                            })
                        : undefined
                    }
                  />
                </div>
                {sides.oldProtein && sides.newProtein && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(pairFasta);
                        toast.success("Pair FASTA copied");
                      }}
                    >
                      <Clipboard />
                      Copy pair FASTA
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onExportPairFasta?.(row.id)}
                      disabled={!onExportPairFasta}
                    >
                      <Download />
                      Export FASTA
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard.writeText(blastCommand);
                        toast.success("Reproducible BLAST command copied");
                      }}
                    >
                      <Terminal />
                      Copy BLAST command
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        if (
                          window.confirm(
                            "COBALT is an external NCBI website. HCP Crosswalk will open it but will not upload any sequence; you must decide what data to paste there. Continue?",
                          )
                        ) {
                          window.open(
                            "https://www.ncbi.nlm.nih.gov/tools/cobalt/",
                            "_blank",
                            "noopener,noreferrer",
                          );
                        }
                      }}
                    >
                      <ExternalLink />
                      Open NCBI COBALT
                    </Button>
                  </div>
                )}
              </SheetHeader>

              <ScrollArea className="min-h-0 flex-1 px-6">
                <div className="space-y-6 py-6">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      {
                        label: "Identity",
                        value: row.metrics
                          ? `${formatNumber(row.metrics.identity, 1)}%`
                          : "—",
                        detail: "Within aligned positions",
                        tooltip:
                          "The percentage of aligned amino-acid positions that are identical between the Old and New sequences. Identity describes agreement inside the alignment; the two coverage values show how much of each full protein was included.",
                      },
                      {
                        label: `${databaseLabels.old} coverage`,
                        value:
                          sides.oldCoverage == null
                            ? "—"
                            : `${formatNumber(sides.oldCoverage, 1)}%`,
                        detail: "Old sequence represented",
                        tooltip: `The percentage of the complete ${databaseLabels.old} protein covered by the selected non-overlapping BLAST HSP chain. Alternate HSPs remain auditable but are not double-counted in this value.`,
                      },
                      {
                        label: `${databaseLabels.new} coverage`,
                        value:
                          sides.newCoverage == null
                            ? "—"
                            : `${formatNumber(sides.newCoverage, 1)}%`,
                        detail: "New sequence represented",
                        tooltip: `The percentage of the complete ${databaseLabels.new} protein included in the stored pairwise alignment. A large difference between ${databaseLabels.old} and ${databaseLabels.new} coverage can indicate an extension, truncation, or fragment relationship.`,
                      },
                      {
                        label: "Shared detected peptides",
                        value: formatNumber(sharedPeptides),
                        detail: `${sides.oldProtein?.peptideCount ?? 0} Old · ${sides.newProtein?.peptideCount ?? 0} New`,
                        tooltip: `The number of unmodified peptide sequences with observed evidence in both the ${databaseLabels.old} and ${databaseLabels.new} searches. This experimental intersection is the primary peptide relationship signal in version 2 and is distinct from in-silico sequence mapping.`,
                      },
                    ].map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-xl border bg-muted/30 p-3"
                      >
                        <p className="text-xs font-medium text-foreground/70">
                          <HelpLabel tooltip={metric.tooltip}>
                            {metric.label}
                          </HelpLabel>
                        </p>
                        <p className="mt-1 text-lg font-semibold tabular-nums">
                          {metric.value}
                        </p>
                        <p className="mt-0.5 text-xs text-foreground/70">
                          {metric.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-xl border bg-muted/20 p-4">
                    <p className="text-sm font-semibold">Evidence rationale</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {row.exact
                        ? "The complete Old and New amino-acid sequences are identical."
                        : row.classification === "likely-equivalent"
                          ? `Sequence gates pass and ${row.peptideMetrics.gateSharedCount} shared detected peptides meet the ${formatNumber(row.peptideMetrics.gateSharedPercent, 1)}% containment gate.`
                          : row.classification === "related"
                            ? `${row.peptideMetrics.gateSharedCount} peptide${row.peptideMetrics.gateSharedCount === 1 ? "" : "s"} were detected in both searches, but the full Likely equivalent gates do not all pass.`
                            : row.classification === "sequence-related"
                              ? "No peptide was detected in both searches, but the BLAST sequence gates or directional in-silico peptide mapping gates indicate a sequence relationship."
                              : "No shared detected peptide or configured sequence support gate currently establishes a relationship."}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Badge variant={row.sequencePass ? "default" : "outline"}>
                        Sequence {row.sequencePass ? "passes" : "does not pass"}
                      </Badge>
                      <Badge
                        variant={row.sharedPeptidePass ? "default" : "outline"}
                      >
                        Shared-peptide gate{" "}
                        {row.sharedPeptidePass ? "passes" : "does not pass"}
                      </Badge>
                      <Badge variant={row.mappablePass ? "default" : "outline"}>
                        Mapping {row.mappablePass ? "passes" : "does not pass"}
                      </Badge>
                      <Badge variant="secondary">
                        {row.metrics?.hsps.length ?? 0} retained HSP
                        {(row.metrics?.hsps.length ?? 0) === 1 ? "" : "s"}
                      </Badge>
                      {row.candidateBasis.map((basis) => (
                        <Badge key={basis} variant="outline">
                          {basis === "shared-peptide"
                            ? "Shared-peptide candidate"
                            : basis === "blast-old-to-new"
                              ? "Old → New BLAST candidate"
                              : "New → Old BLAST candidate"}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {(sides.oldProtein || sides.newProtein) && (
                    <div className="rounded-xl border p-4">
                      <p className="text-sm font-semibold">
                        All candidate mappings for these proteins
                      </p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        These lists ignore the active results-table filter, so a
                        one-shared-peptide pair can be checked immediately for
                        stronger alternatives. Open another pair without closing
                        this panel.
                      </p>
                      <div className="mt-4 grid gap-4 md:grid-cols-2">
                        {(
                          [
                            {
                              key: "old",
                              label: `Pairs involving this ${databaseLabels.old} protein`,
                              rows: candidateRows.old,
                            },
                            {
                              key: "new",
                              label: `Pairs involving this ${databaseLabels.new} protein`,
                              rows: candidateRows.new,
                            },
                          ] as const
                        ).map((group) => (
                          <div
                            key={group.key}
                            className="rounded-lg bg-muted/30 p-3"
                          >
                            <p className="text-xs font-semibold">
                              {group.label} ·{" "}
                              {group.rows.length.toLocaleString()}
                            </p>
                            <div className="mt-2 space-y-2">
                              {group.rows.map((candidate) => {
                                const candidateSides =
                                  normalizeComparisonSides(candidate);
                                const counterpart =
                                  group.key === "old"
                                    ? candidateSides.newProtein
                                    : candidateSides.oldProtein;
                                return (
                                  <div
                                    key={candidate.id}
                                    className="flex items-center justify-between gap-3 rounded-md border bg-background p-2"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="select-text break-all font-mono text-xs font-medium">
                                          {counterpart?.accessions.join(", ") ??
                                            "No counterpart"}
                                        </span>
                                        {candidate.id === row.id && (
                                          <Badge variant="outline">
                                            Current
                                          </Badge>
                                        )}
                                      </div>
                                      <p className="mt-1 text-xs text-foreground/70">
                                        {candidate.peptideMetrics.sharedDetectedCount.toLocaleString()}{" "}
                                        shared peptide
                                        {candidate.peptideMetrics
                                          .sharedDetectedCount === 1
                                          ? ""
                                          : "s"}
                                        {candidate.exact
                                          ? " · Exact sequence"
                                          : ""}
                                        {candidate.reconciliation
                                          ? ` · ${pairDispositionLabels[candidate.reconciliation.current]}`
                                          : ""}
                                      </p>
                                    </div>
                                    <div className="flex shrink-0 gap-1">
                                      {counterpart && (
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="icon-xs"
                                          aria-label={`Copy ${counterpart.accessions.join(", ")}`}
                                          onClick={() => {
                                            void navigator.clipboard.writeText(
                                              counterpart.accessions.join("\n"),
                                            );
                                            toast.success("Accessions copied");
                                          }}
                                        >
                                          <Clipboard />
                                        </Button>
                                      )}
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        disabled={candidate.id === row.id}
                                        onClick={() =>
                                          onSelectPair?.(candidate.id)
                                        }
                                      >
                                        Open pair
                                      </Button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <Tabs defaultValue="alignment">
                    <TabsList>
                      <TabsTrigger value="alignment">
                        Sequence alignment
                      </TabsTrigger>
                      <TabsTrigger value="peptides">
                        Peptide evidence
                      </TabsTrigger>
                      <TabsTrigger value="metadata">Metadata</TabsTrigger>
                    </TabsList>
                    <TabsContent value="alignment" className="pt-4">
                      <SequenceAlignment
                        row={row}
                        databaseLabels={databaseLabels}
                        standardEngine={alignmentEngine}
                        onExportFigure={onExportAlignmentFigure}
                        rescue={alignmentRescue}
                        onRunRescue={
                          onAlignmentRescue
                            ? () => onAlignmentRescue(row.id)
                            : undefined
                        }
                        onSavePreferred={
                          onPreferredAlignment
                            ? (resultId) =>
                                onPreferredAlignment(row.id, resultId)
                            : undefined
                        }
                      />
                    </TabsContent>
                    <TabsContent value="peptides" className="pt-4">
                      <PeptideEvidenceTable
                        row={row}
                        databaseLabels={databaseLabels}
                        onExcludeEvidence={
                          onExclude
                            ? (
                                side: "old" | "new",
                                protein: ProteinGroup,
                                peptide: PeptideEvidence,
                              ) =>
                                setExclusionTarget({
                                  targetType: "peptide-evidence",
                                  side,
                                  proteinId: protein.id,
                                  peptideKey: peptide.key,
                                  reason: "incorrect-identification",
                                  note: "",
                                  label: `${side === "old" ? "Old" : "New"} peptide ${peptide.sequence} for ${protein.accessions.join(", ")}`,
                                })
                            : undefined
                        }
                      />
                    </TabsContent>
                    <TabsContent value="metadata" className="space-y-4 pt-4">
                      <div className="grid gap-4 md:grid-cols-2">
                        <MetadataCard
                          label={`${databaseLabels.old} database record`}
                          protein={sides.oldProtein}
                        />
                        <MetadataCard
                          label={`${databaseLabels.new} database record`}
                          protein={sides.newProtein}
                        />
                      </div>
                      <div className="rounded-xl border p-4 text-xs leading-5 text-muted-foreground">
                        Candidate discovery retained this pair from{" "}
                        <span className="font-medium text-foreground">
                          {row.exact
                            ? "an exact full-sequence match"
                            : row.candidateBasis
                                .map((basis) =>
                                  basis === "shared-peptide"
                                    ? "shared detected peptides"
                                    : basis === "blast-old-to-new"
                                      ? "the Old-to-New BLAST search"
                                      : "the New-to-Old BLAST search",
                                )
                                .join(", ") || "an unmatched database record"}
                        </span>
                        . Aggregate sequence metrics use the{" "}
                        {row.metrics?.metricDirection ?? "unavailable"} HSP set
                        and never use sensitivity gates to change BLAST itself.
                      </div>
                    </TabsContent>
                  </Tabs>

                  <div className="border-t pt-6">
                    <div>
                      <p className="text-sm font-semibold">Review decision</p>
                      <p className="text-xs text-muted-foreground">
                        Exact sequences are equivalent by definition. Two or
                        more shared detected peptides are provisionally
                        equivalent; one shared peptide requires analyst
                        reconciliation. Every saved analyst decision is retained
                        in the audit history.
                      </p>
                    </div>
                    {row.reconciliation && (
                      <div className="mt-3 flex flex-wrap gap-2 text-xs">
                        {row.reconciliation.requiresReconfirmation && (
                          <Badge className="border-amber-700/30 bg-amber-500/15 text-amber-900 dark:text-amber-100">
                            Evidence changed — reconfirmation required
                          </Badge>
                        )}
                        <Badge variant="outline">
                          Initial:{" "}
                          {pairDispositionLabels[row.reconciliation.initial]}
                        </Badge>
                        <Badge variant="secondary">
                          Current:{" "}
                          {pairDispositionLabels[row.reconciliation.current]}
                        </Badge>
                        <Badge
                          variant={
                            row.reconciliation.confirmed ? "default" : "outline"
                          }
                        >
                          {row.reconciliation.confirmed
                            ? row.reconciliation.origin === "analyst"
                              ? "Analyst confirmed"
                              : "Exact by definition"
                            : "Provisional"}
                        </Badge>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(
                        [
                          "accepted-equivalent",
                          "rejected-distinct",
                          "rejected-old-matched-elsewhere",
                          "rejected-new-matched-elsewhere",
                          "rejected-both-matched-elsewhere",
                          "needs-reconciliation",
                        ] as const
                      ).map((disposition) => (
                        <Button
                          key={disposition}
                          size="sm"
                          variant={
                            draftDisposition === disposition
                              ? "default"
                              : "outline"
                          }
                          onClick={() => setDraftDisposition(disposition)}
                        >
                          {pairDispositionLabels[disposition]}
                        </Button>
                      ))}
                    </div>
                    <Label className="mt-4">
                      <HelpLabel tooltip="Record why the analyst chose this review decision and any needed follow-up or risk assessment. These notes support later audits but do not change the computed comparison.">
                        Review notes
                      </HelpLabel>
                    </Label>
                    <Textarea
                      className="mt-2"
                      value={draftNote}
                      onChange={(event) => setDraftNote(event.target.value)}
                      placeholder="Add rationale, follow-up, or risk-assessment notes…"
                      rows={4}
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        disabled={Boolean(savingAction)}
                        onClick={() => void saveReview(false)}
                      >
                        {savingAction === "save" && (
                          <LoaderCircle className="animate-spin" />
                        )}
                        Save review
                      </Button>
                      <Button
                        disabled={Boolean(savingAction)}
                        onClick={() => void saveReview(true)}
                      >
                        {savingAction === "save-close" && (
                          <LoaderCircle className="animate-spin" />
                        )}
                        Save review and close
                      </Button>
                    </div>
                    {row.reconciliation?.history.length ? (
                      <div className="mt-5 rounded-xl border bg-muted/20 p-4">
                        <p className="text-sm font-semibold">Audit history</p>
                        <div className="mt-3 space-y-3">
                          {[...row.reconciliation.history]
                            .reverse()
                            .map((event) => (
                              <div key={event.id} className="text-xs leading-5">
                                <p className="font-medium">
                                  {pairDispositionLabels[event.previous]} →{" "}
                                  {pairDispositionLabels[event.next]}
                                </p>
                                <p className="text-muted-foreground">
                                  {new Date(event.timestamp).toLocaleString()} ·{" "}
                                  {event.origin === "analyst"
                                    ? "Analyst"
                                    : event.origin}
                                </p>
                                {event.note && (
                                  <p className="mt-1 whitespace-pre-wrap">
                                    {event.note}
                                  </p>
                                )}
                              </div>
                            ))}
                        </div>
                      </div>
                    ) : null}
                    {pairWarningAcknowledgements.length > 0 && (
                      <div className="mt-5 rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-4">
                        <p className="text-sm font-semibold">
                          Warning acknowledgement audit
                        </p>
                        <div className="mt-3 space-y-3">
                          {[...pairWarningAcknowledgements]
                            .reverse()
                            .map((acknowledgement) => (
                              <div
                                key={acknowledgement.id}
                                className="text-xs leading-5"
                              >
                                <p className="font-medium">
                                  Exact-match evidence warning acknowledged
                                </p>
                                <p className="text-muted-foreground">
                                  {new Date(
                                    acknowledgement.timestamp,
                                  ).toLocaleString()}
                                </p>
                                <p className="mt-1 whitespace-pre-wrap">
                                  {acknowledgement.note}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </ScrollArea>
            </>
          )}
        </SheetContent>
      </Sheet>
      {onExclude && (
        <ExclusionDialog
          target={exclusionTarget}
          onClose={() => setExclusionTarget(undefined)}
          onSave={onExclude}
        />
      )}
    </>
  );
}
