import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ClipboardCopy,
  Dna,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  compareTheoreticalTrypsinDigests,
  theoreticalDigestTsv,
  type TheoreticalDigestRow,
  type TheoreticalDigestStatus,
  type TrypticDigestSettings,
} from "@shared/theoretical-digest";

type DigestProtein = {
  accession: string;
  sequence: string;
  label: string;
  detectedPeptides?: string[];
};

type SortKey =
  | "status"
  | "sequence"
  | "length"
  | "mass"
  | "left-position"
  | "right-position";

function positionText(positions: Array<{ start: number; end: number }>) {
  return positions.map(({ start, end }) => `${start}-${end}`).join("; ");
}

function statusText(
  status: TheoreticalDigestStatus,
  leftLabel: string,
  rightLabel: string,
) {
  if (status === "shared") return "Shared";
  return status === "left-only" ? `${leftLabel} only` : `${rightLabel} only`;
}

function statusOrder(status: TheoreticalDigestStatus) {
  return status === "shared" ? 0 : status === "left-only" ? 1 : 2;
}

function firstPosition(positions: Array<{ start: number; end: number }>) {
  return positions[0]?.start ?? Number.POSITIVE_INFINITY;
}

function normalizedDetectedPeptides(peptides: string[] | undefined) {
  return new Set(
    (peptides ?? [])
      .map((peptide) => peptide.replace(/[^A-Za-z]/g, "").toUpperCase())
      .filter(Boolean),
  );
}

function SummaryCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/10 p-3">
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-semibold">{value.toLocaleString()}</p>
      {detail && (
        <p className="mt-1 text-[10px] text-muted-foreground">{detail}</p>
      )}
    </div>
  );
}

export function TheoreticalDigestPanel({
  left,
  right,
}: {
  left: DigestProtein;
  right: DigestProtein;
}) {
  const [generated, setGenerated] = useState(false);
  const [minimumText, setMinimumText] = useState("6");
  const [maximumText, setMaximumText] = useState("30");
  const [cleaveBeforeProline, setCleaveBeforeProline] = useState(false);
  const [statusFilter, setStatusFilter] = useState<
    "all" | TheoreticalDigestStatus
  >("all");
  const [sequenceFilter, setSequenceFilter] = useState("");
  const [sort, setSort] = useState<{
    key: SortKey;
    direction: "ascending" | "descending";
  }>({ key: "status", direction: "ascending" });

  const minimumLength = Number(minimumText);
  const maximumLength = Number(maximumText);
  const settingsValid =
    Number.isInteger(minimumLength) &&
    Number.isInteger(maximumLength) &&
    minimumLength >= 1 &&
    maximumLength >= minimumLength;
  const settings: TrypticDigestSettings = {
    minimumLength: settingsValid ? minimumLength : 6,
    maximumLength: settingsValid ? maximumLength : 30,
    cleaveBeforeProline,
  };
  const comparison = useMemo(
    () =>
      generated && settingsValid
        ? compareTheoreticalTrypsinDigests(
            left.sequence,
            right.sequence,
            settings,
          )
        : undefined,
    [
      generated,
      left.sequence,
      right.sequence,
      settingsValid,
      minimumLength,
      maximumLength,
      cleaveBeforeProline,
    ],
  );
  const leftDetected = useMemo(
    () => normalizedDetectedPeptides(left.detectedPeptides),
    [left.detectedPeptides],
  );
  const rightDetected = useMemo(
    () => normalizedDetectedPeptides(right.detectedPeptides),
    [right.detectedPeptides],
  );
  const visibleRows = useMemo(() => {
    const normalizedSearch = sequenceFilter.trim().toUpperCase();
    const rows = (comparison?.rows ?? []).filter(
      (row) =>
        (statusFilter === "all" || row.status === statusFilter) &&
        (!normalizedSearch || row.sequence.includes(normalizedSearch)),
    );
    const value = (row: TheoreticalDigestRow, key: SortKey) => {
      if (key === "status") return statusOrder(row.status);
      if (key === "sequence") return row.sequence;
      if (key === "length") return row.length;
      if (key === "mass")
        return row.monoisotopicMass ?? Number.POSITIVE_INFINITY;
      if (key === "left-position") return firstPosition(row.leftPositions);
      return firstPosition(row.rightPositions);
    };
    return [...rows].sort((leftRow, rightRow) => {
      const leftValue = value(leftRow, sort.key);
      const rightValue = value(rightRow, sort.key);
      const compared =
        typeof leftValue === "string" && typeof rightValue === "string"
          ? leftValue.localeCompare(rightValue)
          : Number(leftValue) - Number(rightValue);
      const tieBreak = leftRow.sequence.localeCompare(rightRow.sequence);
      return (compared || tieBreak) * (sort.direction === "ascending" ? 1 : -1);
    });
  }, [comparison?.rows, sequenceFilter, sort, statusFilter]);

  const changeSort = (key: SortKey) => {
    setSort((current) =>
      current.key === key
        ? {
            key,
            direction:
              current.direction === "ascending" ? "descending" : "ascending",
          }
        : { key, direction: "ascending" },
    );
  };
  const sortIcon = (key: SortKey) =>
    sort.key !== key ? (
      <ArrowUpDown className="size-3.5 text-muted-foreground/70" />
    ) : sort.direction === "ascending" ? (
      <ArrowUp className="size-3.5" />
    ) : (
      <ArrowDown className="size-3.5" />
    );
  const SortHeading = ({
    label,
    column,
  }: {
    label: string;
    column: SortKey;
  }) => (
    <Button
      size="sm"
      variant="ghost"
      className="h-8 px-1.5"
      aria-label={`Sort ${label} ${sort.key === column && sort.direction === "ascending" ? "descending" : "ascending"}`}
      onClick={() => changeSort(column)}
    >
      {label} {sortIcon(column)}
    </Button>
  );
  const copyVisible = async () => {
    if (!comparison) return;
    await navigator.clipboard.writeText(
      theoreticalDigestTsv({
        rows: visibleRows,
        leftAccession: left.accession,
        rightAccession: right.accession,
        leftLabel: left.label,
        rightLabel: right.label,
        settings,
        leftDetectedPeptides: [...leftDetected],
        rightDetectedPeptides: [...rightDetected],
      }),
    );
    toast.success(
      `${visibleRows.length.toLocaleString()} theoretical peptide rows copied for Excel`,
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Dna className="size-5" /> Theoretical tryptic digest
        </CardTitle>
        <CardDescription>
          Compare zero-missed-cleavage tryptic peptides from the two aligned
          proteins. This read-only calculation does not affect alignment or
          reconciliation.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-4 rounded-lg border bg-muted/10 p-4 md:grid-cols-[10rem_10rem_1fr_auto] md:items-end">
          <label className="space-y-1.5 text-xs font-medium">
            Minimum length
            <Input
              aria-label="Minimum theoretical peptide length"
              type="number"
              min={1}
              step={1}
              value={minimumText}
              onChange={(event) => setMinimumText(event.target.value)}
            />
          </label>
          <label className="space-y-1.5 text-xs font-medium">
            Maximum length
            <Input
              aria-label="Maximum theoretical peptide length"
              type="number"
              min={1}
              step={1}
              value={maximumText}
              onChange={(event) => setMaximumText(event.target.value)}
            />
          </label>
          <label className="flex min-h-9 items-center gap-2 text-xs font-medium">
            <Checkbox
              aria-label="Allow cleavage after K or R when followed by proline"
              checked={cleaveBeforeProline}
              onCheckedChange={(checked) =>
                setCleaveBeforeProline(checked === true)
              }
            />
            Allow cleavage after K/R when followed by P
          </label>
          {!generated && (
            <Button
              disabled={!settingsValid}
              onClick={() => setGenerated(true)}
            >
              Generate digest
            </Button>
          )}
        </div>
        {!settingsValid && (
          <p className="text-xs font-medium text-destructive">
            Enter whole-number length limits with a minimum of at least 1 and a
            maximum greater than or equal to the minimum.
          </p>
        )}
        {generated && settingsValid && comparison && (
          <>
            <div className="rounded-lg border px-4 py-3 text-xs text-muted-foreground">
              Cleavage rule: after K/R
              {cleaveBeforeProline
                ? ", including before P"
                : ", except before P"}
              . Zero missed cleavages; no modifications. Length range:{" "}
              {minimumLength}–{maximumLength} aa. Counts below are distinct
              peptide sequences.
              {leftDetected.size || rightDetected.size
                ? " Detected columns mark exact unmodified sequence matches to the LC-MS peptide evidence for each protein."
                : " No project-connected detected-peptide evidence is available for these sequences."}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <SummaryCard
                label={`${left.accession} peptides`}
                value={comparison.counts.leftDistinct}
                detail={`${comparison.counts.leftOccurrences.toLocaleString()} occurrences`}
              />
              <SummaryCard
                label={`${right.accession} peptides`}
                value={comparison.counts.rightDistinct}
                detail={`${comparison.counts.rightOccurrences.toLocaleString()} occurrences`}
              />
              <SummaryCard
                label="Shared peptides"
                value={comparison.counts.sharedDistinct}
              />
              <SummaryCard
                label={`${left.accession} only`}
                value={comparison.counts.leftOnlyDistinct}
              />
              <SummaryCard
                label={`${right.accession} only`}
                value={comparison.counts.rightOnlyDistinct}
              />
            </div>
            <div className="flex flex-col gap-3 rounded-lg border p-3 md:flex-row md:items-end">
              <label className="space-y-1.5 text-xs font-medium">
                Peptide status
                <Select
                  value={statusFilter}
                  onValueChange={(value) =>
                    value && setStatusFilter(value as typeof statusFilter)
                  }
                >
                  <SelectTrigger
                    className="w-56"
                    aria-label="Theoretical peptide status filter"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All peptides</SelectItem>
                    <SelectItem value="shared">Shared</SelectItem>
                    <SelectItem value="left-only">
                      {left.accession} only
                    </SelectItem>
                    <SelectItem value="right-only">
                      {right.accession} only
                    </SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="flex-1 space-y-1.5 text-xs font-medium">
                Sequence filter
                <Input
                  aria-label="Theoretical peptide sequence filter"
                  placeholder="Search peptide sequence"
                  value={sequenceFilter}
                  onChange={(event) => setSequenceFilter(event.target.value)}
                />
              </label>
              <Button
                variant="outline"
                disabled={!visibleRows.length}
                onClick={() => void copyVisible()}
              >
                <ClipboardCopy /> Copy visible table for Excel
              </Button>
            </div>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <SortHeading label="Status" column="status" />
                    </TableHead>
                    <TableHead>
                      <SortHeading label="Peptide sequence" column="sequence" />
                    </TableHead>
                    <TableHead>
                      <SortHeading label="Length" column="length" />
                    </TableHead>
                    <TableHead>
                      <SortHeading
                        label="Monoisotopic neutral mass (Da)"
                        column="mass"
                      />
                    </TableHead>
                    <TableHead>
                      <SortHeading
                        label={`${left.accession} position(s)`}
                        column="left-position"
                      />
                    </TableHead>
                    <TableHead>
                      <SortHeading
                        label={`${right.accession} position(s)`}
                        column="right-position"
                      />
                    </TableHead>
                    <TableHead className="whitespace-normal">
                      Detected in {left.accession}
                    </TableHead>
                    <TableHead className="whitespace-normal">
                      Detected in {right.accession}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.map((row) => (
                    <TableRow key={row.sequence}>
                      <TableCell>
                        <Badge
                          variant={
                            row.status === "shared" ? "default" : "outline"
                          }
                        >
                          {statusText(row.status, left.label, right.label)}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono font-semibold">
                        {row.sequence}
                      </TableCell>
                      <TableCell>{row.length}</TableCell>
                      <TableCell className="font-mono">
                        {row.monoisotopicMass != null ? (
                          row.monoisotopicMass.toFixed(5)
                        ) : (
                          <span
                            title={`Unsupported residue(s): ${row.unsupportedResidues.join(", ")}`}
                          >
                            Unavailable
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono">
                        {positionText(row.leftPositions) || "—"}
                      </TableCell>
                      <TableCell className="font-mono">
                        {positionText(row.rightPositions) || "—"}
                      </TableCell>
                      <TableCell>
                        {leftDetected.has(row.sequence) ? (
                          <Badge variant="default">Detected</Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell>
                        {rightDetected.has(row.sequence) ? (
                          <Badge variant="default">Detected</Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {!visibleRows.length && (
                    <TableRow>
                      <TableCell
                        colSpan={8}
                        className="py-8 text-center text-muted-foreground"
                      >
                        No theoretical peptides match the active filters.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <p className="text-xs text-muted-foreground">
              Showing {visibleRows.length.toLocaleString()} of{" "}
              {comparison.rows.length.toLocaleString()} distinct peptide
              sequences. Table filters do not change the five digest summary
              counts.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
