import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";

import { ClassificationBadge } from "@/components/classification-badge";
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
import type { ComparisonRow, ProteinGroup, ReviewStatus } from "@/lib/domain";

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function ProteinRecordCard({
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
      className={
        tone === "old"
          ? "rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3"
          : "rounded-xl border border-sky-500/25 bg-sky-500/5 p-3"
      }
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
          {label}
        </p>
        {protein && (
          <Badge variant="outline" className="text-[10px]">
            {protein.length.toLocaleString()} aa
          </Badge>
        )}
      </div>
      {protein ? (
        <>
          <p className="mt-2 break-words font-mono text-sm font-semibold">
            {protein.accessions.join(", ")}
          </p>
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
  onClose,
  onReview,
}: {
  row?: ComparisonRow;
  onClose: () => void;
  onReview: (id: string, status: ReviewStatus, note: string) => void;
}) {
  const [draftNote, setDraftNote] = useState("");
  const [draftStatus, setDraftStatus] = useState<ReviewStatus>("unreviewed");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraftNote(row?.reviewNote ?? "");
    setDraftStatus(row?.reviewStatus ?? "unreviewed");
    setSaving(false);
  }, [row?.id, row?.reviewNote, row?.reviewStatus]);

  const sides = row ? normalizeComparisonSides(row) : undefined;
  const sharedPeptides = row
    ? countSharedDetectedPeptides(sides?.oldProtein, sides?.newProtein)
    : 0;

  return (
    <Sheet open={Boolean(row)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-[min(96vw,1120px)]! sm:max-w-none!">
        {row && sides && (
          <>
            <SheetHeader className="border-b px-6 py-5 pr-14">
              <div className="flex flex-wrap items-center gap-2">
                <ClassificationBadge row={row} />
                <Badge variant="secondary">Old reference</Badge>
                <Badge variant="outline">New candidate</Badge>
              </div>
              <SheetTitle className="mt-2">Protein comparison</SheetTitle>
              <SheetDescription>
                Old and New records are shown independently even when their
                complete amino-acid sequences are identical.
              </SheetDescription>
              <div className="grid gap-3 pt-3 md:grid-cols-2">
                <ProteinRecordCard
                  label="Old database"
                  protein={sides.oldProtein}
                  tone="old"
                />
                <ProteinRecordCard
                  label="New database"
                  protein={sides.newProtein}
                  tone="new"
                />
              </div>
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
                      label: "Old coverage",
                      value:
                        sides.oldCoverage == null
                          ? "—"
                          : `${formatNumber(sides.oldCoverage, 1)}%`,
                      detail: "Old sequence represented",
                      tooltip:
                        "The percentage of the complete Old protein included in the stored pairwise alignment. This value is normalized from query or target coverage depending on which database originally supplied the comparison row.",
                    },
                    {
                      label: "New coverage",
                      value:
                        sides.newCoverage == null
                          ? "—"
                          : `${formatNumber(sides.newCoverage, 1)}%`,
                      detail: "New sequence represented",
                      tooltip:
                        "The percentage of the complete New protein included in the stored pairwise alignment. A large difference between Old and New coverage can indicate an extension, truncation, or fragment relationship.",
                    },
                    {
                      label: "Shared detected peptides",
                      value: formatNumber(sharedPeptides),
                      detail: `${sides.oldProtein?.peptideCount ?? 0} Old · ${sides.newProtein?.peptideCount ?? 0} New`,
                      tooltip:
                        "The number of unmodified peptide sequences with observed evidence in both the Old and New searches. This display-only intersection is distinct from the directional mapped-peptide score used by the existing assessment algorithm.",
                    },
                  ].map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-xl border bg-muted/30 p-3"
                    >
                      <p className="text-[11px] text-muted-foreground">
                        <HelpLabel tooltip={metric.tooltip}>
                          {metric.label}
                        </HelpLabel>
                      </p>
                      <p className="mt-1 text-lg font-semibold tabular-nums">
                        {metric.value}
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted-foreground">
                        {metric.detail}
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
                    <PeptideEvidenceTable row={row} />
                  </TabsContent>
                  <TabsContent value="metadata" className="space-y-4 pt-4">
                    <div className="grid gap-4 md:grid-cols-2">
                      <MetadataCard
                        label="Old database record"
                        protein={sides.oldProtein}
                      />
                      <MetadataCard
                        label="New database record"
                        protein={sides.newProtein}
                      />
                    </div>
                    <div className="rounded-xl border p-4 text-xs leading-5 text-muted-foreground">
                      The saved comparison was calculated with the{" "}
                      <span className="font-medium text-foreground">
                        {row.sourceSide === "old" ? "Old" : "New"} protein
                      </span>{" "}
                      as its original query. The Old/New labels above normalize
                      presentation only and do not alter the stored scores.
                    </div>
                  </TabsContent>
                </Tabs>

                <div className="border-t pt-6">
                  <div>
                    <p className="text-sm font-semibold">Review decision</p>
                    <p className="text-xs text-muted-foreground">
                      Analyst interpretation is stored separately from computed
                      evidence.
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(
                      [
                        "unreviewed",
                        "equivalent",
                        "different",
                        "needs-review",
                      ] as const
                    ).map((reviewStatus) => (
                      <Button
                        key={reviewStatus}
                        size="sm"
                        variant={
                          draftStatus === reviewStatus ? "default" : "outline"
                        }
                        onClick={() => setDraftStatus(reviewStatus)}
                      >
                        {reviewStatus.replace("-", " ")}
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
                  <Button
                    className="mt-3"
                    disabled={saving}
                    onClick={() => {
                      setSaving(true);
                      onReview(row.id, draftStatus, draftNote);
                      setSaving(false);
                    }}
                  >
                    {saving && <LoaderCircle className="animate-spin" />}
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
