import { useEffect, useState } from "react";
import { Ban } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ExclusionReason, ExclusionRequest } from "@/lib/domain";
import {
  exclusionReasonLabels,
  peptideExclusionReasons,
  proteinExclusionReasons,
} from "@shared/exclusions";

export type ExclusionDialogTarget = ExclusionRequest & { label: string };

export function ExclusionDialog({
  target,
  onClose,
  onSave,
}: {
  target?: ExclusionDialogTarget;
  onClose: () => void;
  onSave: (request: ExclusionRequest) => Promise<void>;
}) {
  const [reason, setReason] = useState<ExclusionReason>(
    "incorrect-identification",
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const reasons =
    target?.targetType === "protein-group"
      ? proteinExclusionReasons
      : peptideExclusionReasons;

  useEffect(() => {
    if (!target) return;
    setReason(target.reason);
    setNote("");
    setSaving(false);
  }, [target]);

  return (
    <Dialog open={Boolean(target)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Exclude from analysis</DialogTitle>
          <DialogDescription>
            {target?.label}. The original imported evidence will remain
            available in the audit trail and can be restored later.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label>Reason</Label>
            <Select
              value={reason}
              onValueChange={(value) => setReason(value as ExclusionReason)}
            >
              <SelectTrigger className="mt-2 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {reasons.map((entry) => (
                  <SelectItem key={entry} value={entry}>
                    {exclusionReasonLabels[entry]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="exclusion-note">Required audit note</Label>
            <Textarea
              id="exclusion-note"
              className="mt-2 min-h-24"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Document why this evidence should not contribute to the analysis."
            />
          </div>
          {target?.targetType === "peptide-evidence" && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5">
              Peptide counts and pair evidence will be recalculated. If this
              protein falls below the configured minimum peptide count, the
              complete protein group will be removed from the effective
              analysis.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={!note.trim() || saving || !target}
            onClick={async () => {
              if (!target) return;
              setSaving(true);
              try {
                await onSave({ ...target, reason, note });
                onClose();
              } catch {
                // The parent displays the specific error and keeps this dialog open.
              } finally {
                setSaving(false);
              }
            }}
          >
            <Ban /> Exclude and recalculate
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
