import { Badge } from "@/components/ui/badge";
import { assessmentLabels } from "@/lib/comparison-view";
import { cn } from "@/lib/utils";
import type { ComparisonRow } from "@/lib/domain";

const classificationStyles = {
  exact:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  "likely-equivalent":
    "border-cyan-200 bg-cyan-50 text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-300",
  related:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  "sequence-related":
    "border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300",
  unique:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
} as const;

export function ClassificationBadge({
  row,
  className,
}: {
  row: ComparisonRow;
  className?: string;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "font-medium",
        classificationStyles[row.classification],
        className,
      )}
    >
      {assessmentLabels[row.classification]}
    </Badge>
  );
}
