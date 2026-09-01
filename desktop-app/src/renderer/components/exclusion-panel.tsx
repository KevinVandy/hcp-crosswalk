import { useState } from "react";
import { Ban, RotateCcw } from "lucide-react";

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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ExclusionRecord } from "@/lib/domain";
import { exclusionReasonLabels } from "@shared/exclusions";

export function ExclusionPanel({
  records,
  onRestore,
}: {
  records: ExclusionRecord[];
  onRestore?: (exclusionId: string, note: string) => Promise<void>;
}) {
  const [restoreId, setRestoreId] = useState<string>();
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  if (!records.length) return null;
  const active = records.filter((record) => record.active);

  return (
    <>
      <Card className="mt-4 border-amber-500/30">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Ban className="size-4 text-amber-700 dark:text-amber-300" />
                Analysis exclusions
              </CardTitle>
              <CardDescription>
                {active.length.toLocaleString()} active ·{" "}
                {records.length.toLocaleString()} audit record
                {records.length === 1 ? "" : "s"}. Original imported evidence
                remains intact.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {[...records].reverse().map((record) => (
            <div
              key={record.id}
              className="flex flex-col gap-2 rounded-lg border bg-muted/15 p-3 md:flex-row md:items-start md:justify-between"
            >
              <div className="min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={record.active ? "default" : "outline"}>
                    {record.active ? "Excluded" : "Restored"}
                  </Badge>
                  <span className="font-semibold">
                    {record.side === "old" ? "Old" : "New"}{" "}
                    {record.targetType === "protein-group"
                      ? "protein group"
                      : "peptide evidence"}
                  </span>
                  <span className="font-mono text-xs">
                    {record.peptideSequence ??
                      record.proteinAccessions.join(", ")}
                  </span>
                </div>
                <p className="mt-1 text-xs text-foreground/75">
                  {exclusionReasonLabels[record.reason]} ·{" "}
                  {new Date(record.createdAt).toLocaleString()}
                  {record.proteinRemoved
                    ? " · protein removed from effective analysis"
                    : record.resultingPeptideCount != null
                      ? ` · ${record.resultingPeptideCount} retained peptides`
                      : ""}
                </p>
                <p className="mt-1 text-xs">{record.note}</p>
                {!record.active && record.restoredAt && (
                  <p className="mt-1 text-xs text-foreground/75">
                    Restored {new Date(record.restoredAt).toLocaleString()}:{" "}
                    {record.restorationNote}
                  </p>
                )}
              </div>
              {record.active && onRestore && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setRestoreId(record.id);
                    setNote("");
                  }}
                >
                  <RotateCcw /> Restore
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(restoreId)}
        onOpenChange={(open) => !open && setRestoreId(undefined)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore excluded evidence?</DialogTitle>
            <DialogDescription>
              The analysis will be recalculated. Affected analyst decisions will
              require reconfirmation because their evidence changed.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="restoration-note">Required audit note</Label>
            <Textarea
              id="restoration-note"
              className="mt-2"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Explain why this evidence is being restored."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestoreId(undefined)}>
              Cancel
            </Button>
            <Button
              disabled={!note.trim() || saving}
              onClick={async () => {
                if (!restoreId || !onRestore) return;
                setSaving(true);
                try {
                  await onRestore(restoreId, note);
                  setRestoreId(undefined);
                  setNote("");
                } catch {
                  /* The parent displays the specific error. */
                } finally {
                  setSaving(false);
                }
              }}
            >
              <RotateCcw /> Restore and recalculate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
