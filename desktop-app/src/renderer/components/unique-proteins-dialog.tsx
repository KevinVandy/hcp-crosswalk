import { useMemo, useState } from "react";
import { Search } from "lucide-react";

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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { projectDatabaseLabels } from "@shared/database-labels";
import type {
  ComparisonProject,
  ComparisonRow,
  DatabaseSide,
  ProteinGroup,
  ReconciliationProjection,
} from "@/lib/domain";

type UniqueProteinRow = {
  side: DatabaseSide;
  protein: ProteinGroup;
  candidateRows: ComparisonRow[];
  zeroSharedCount: number;
  confirmedDistinctCount: number;
};

function firstGroupedAccession(value: string) {
  return value.split(/\s*(?:;|\/)\s*/, 1)[0]?.trim() || value;
}

export function representativeAccession(protein: ProteinGroup) {
  const storedRepresentative =
    protein.sourceGrouping?.representativeAccession ??
    protein.accessions[0] ??
    protein.id;
  const individualMember = protein.accessions.find(
    (accession) => accession === storedRepresentative,
  );
  return firstGroupedAccession(
    individualMember ?? protein.accessions[0] ?? storedRepresentative,
  );
}

function detectedPeptideCount(protein: ProteinGroup) {
  return protein.uniquePeptideCount ?? protein.peptideCount;
}

function top3Sum(protein: ProteinGroup) {
  return (
    protein.top3Sum ??
    [...protein.peptides]
      .sort((left, right) => right.totalArea - left.totalArea)
      .slice(0, 3)
      .reduce((sum, peptide) => sum + peptide.totalArea, 0)
  );
}

function formatAbundance(value: number) {
  return value === 0 ? "0" : value.toExponential(3);
}

function uniqueReason(row: UniqueProteinRow) {
  const total = row.candidateRows.length;
  if (total === 0) return "No retained candidate pair";
  if (row.zeroSharedCount === total) {
    return `All ${total.toLocaleString()} candidate pair${total === 1 ? " has" : "s have"} 0 shared detected peptides`;
  }
  const parts = [
    `${total.toLocaleString()} candidate pair${total === 1 ? " is" : "s are"} currently distinct`,
  ];
  if (row.confirmedDistinctCount) {
    parts.push(
      `${row.confirmedDistinctCount.toLocaleString()} analyst-confirmed`,
    );
  }
  if (row.zeroSharedCount) {
    parts.push(`${row.zeroSharedCount.toLocaleString()} zero-shared`);
  }
  return parts.join(" · ");
}

export function deriveUniqueProteinRows(
  project: ComparisonProject,
  reconciliation: ReconciliationProjection,
  effectiveProteins: { old: ProteinGroup[]; new: ProteinGroup[] },
) {
  const activeRows = project.rows.filter((row) => row.active !== false);
  const proteins = new Map(
    [...effectiveProteins.old, ...effectiveProteins.new].map((protein) => [
      `${protein.side}:${protein.id}`,
      protein,
    ]),
  );

  return reconciliation.proteins
    .filter((outcome) => outcome.outcome === "unique")
    .flatMap((outcome): UniqueProteinRow[] => {
      const protein = proteins.get(`${outcome.side}:${outcome.proteinId}`);
      if (!protein) return [];
      const candidateRows = activeRows.filter((candidate) =>
        outcome.side === "old"
          ? candidate.oldProtein?.id === outcome.proteinId &&
            Boolean(candidate.newProtein)
          : candidate.newProtein?.id === outcome.proteinId &&
            Boolean(candidate.oldProtein),
      );
      return [
        {
          side: outcome.side,
          protein,
          candidateRows,
          zeroSharedCount: candidateRows.filter(
            (candidate) => candidate.peptideMetrics.sharedDetectedCount === 0,
          ).length,
          confirmedDistinctCount: candidateRows.filter(
            (candidate) =>
              candidate.reconciliation?.confirmed &&
              candidate.reconciliation.current !== "accepted-equivalent" &&
              candidate.reconciliation.current !== "needs-reconciliation",
          ).length,
        },
      ];
    })
    .sort((left, right) =>
      representativeAccession(left.protein).localeCompare(
        representativeAccession(right.protein),
        undefined,
        { numeric: true },
      ),
    );
}

export function UniqueProteinsDialog({
  open,
  onOpenChange,
  project,
  reconciliation,
  effectiveProteins,
  onShowCandidatePairs,
  onInvestigate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ComparisonProject;
  reconciliation: ReconciliationProjection;
  effectiveProteins: { old: ProteinGroup[]; new: ProteinGroup[] };
  onShowCandidatePairs: (accession: string) => void;
  onInvestigate?: (side: DatabaseSide) => void;
}) {
  const [side, setSide] = useState<DatabaseSide>("old");
  const [query, setQuery] = useState("");
  const databaseLabels = projectDatabaseLabels(project);
  const rows = useMemo(
    () => deriveUniqueProteinRows(project, reconciliation, effectiveProteins),
    [effectiveProteins, project, reconciliation],
  );
  const counts = {
    old: rows.filter((row) => row.side === "old").length,
    new: rows.filter((row) => row.side === "new").length,
  };
  const normalizedQuery = query.trim().toLowerCase();
  const visibleRows = rows.filter((row) => {
    if (row.side !== side) return false;
    if (!normalizedQuery) return true;
    const protein = row.protein;
    return [
      ...protein.accessions,
      ...protein.names,
      ...protein.preferredNames,
      ...protein.descriptions,
    ].some((value) => value.toLowerCase().includes(normalizedQuery));
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[min(90vh,900px)] w-[96vw]! max-w-[1500px]! grid-rows-[auto_auto_auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-0">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle>Current unique protein groups</DialogTitle>
          <DialogDescription>
            Protein groups with no accepted equivalent and no candidate pair
            still needing reconciliation. This is current LC-MS crosswalk
            uniqueness, not a claim of biological uniqueness.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 px-5 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            value={side}
            onValueChange={(value) => value && setSide(value as DatabaseSide)}
          >
            <TabsList>
              <TabsTrigger value="old">
                {databaseLabels.old}
                <Badge variant="secondary">{counts.old.toLocaleString()}</Badge>
              </TabsTrigger>
              <TabsTrigger value="new">
                {databaseLabels.new}
                <Badge variant="secondary">{counts.new.toLocaleString()}</Badge>
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="relative w-full sm:w-96">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search accessions or protein names"
              aria-label="Search current unique proteins"
              className="pl-8"
            />
          </div>
        </div>

        <p className="px-5 text-xs text-muted-foreground">
          Showing {visibleRows.length.toLocaleString()} of{" "}
          {counts[side].toLocaleString()} {databaseLabels[side]} unique protein
          groups.
        </p>

        <div
          className="min-h-0 overflow-auto border-y [scrollbar-gutter:stable]"
          data-testid="unique-proteins-scroll-region"
        >
          <table className="w-[1480px] table-fixed caption-bottom text-sm">
            <TableHeader className="sticky top-0 z-10 bg-popover">
              <TableRow>
                <TableHead className="w-16">#</TableHead>
                <TableHead className="w-52">Representative accession</TableHead>
                <TableHead className="w-72">All grouped accessions</TableHead>
                <TableHead className="w-80">
                  Protein name / description
                </TableHead>
                <TableHead className="w-24 text-right">Peptides</TableHead>
                <TableHead className="w-24 text-right">Proteotypic</TableHead>
                <TableHead className="w-32 text-right">Top3 Sum</TableHead>
                <TableHead className="w-32 text-right">Total Area</TableHead>
                <TableHead className="w-80">
                  Basis for current outcome
                </TableHead>
                <TableHead className="w-40">Candidate pairs</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleRows.length ? (
                visibleRows.map((row, index) => {
                  const protein = row.protein;
                  const accession = representativeAccession(protein);
                  const description =
                    protein.preferredNames[0] ??
                    protein.names[0] ??
                    protein.descriptions[0] ??
                    "No description";
                  return (
                    <TableRow key={`${row.side}:${protein.id}`}>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {index + 1}
                      </TableCell>
                      <TableCell className="select-text whitespace-normal break-all font-mono font-semibold">
                        {accession}
                      </TableCell>
                      <TableCell className="select-text whitespace-normal break-all font-mono text-xs">
                        {protein.accessions.join("; ")}
                      </TableCell>
                      <TableCell className="max-w-md whitespace-normal">
                        {description}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {detectedPeptideCount(protein).toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {protein.peptides
                          .filter((peptide) => peptide.proteotypic)
                          .length.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {formatAbundance(top3Sum(protein))}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs tabular-nums">
                        {formatAbundance(protein.totalArea)}
                      </TableCell>
                      <TableCell className="max-w-sm whitespace-normal text-xs text-foreground/80">
                        {uniqueReason(row)}
                      </TableCell>
                      <TableCell>
                        {row.candidateRows.length ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              onShowCandidatePairs(accession);
                              onOpenChange(false);
                            }}
                          >
                            Show {row.candidateRows.length.toLocaleString()}{" "}
                            pair
                            {row.candidateRows.length === 1 ? "" : "s"}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            None retained
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={10}
                    className="h-32 text-center text-muted-foreground"
                  >
                    No unique protein groups match this search.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4 text-xs text-muted-foreground">
          <span>
            This live view uses the same current outcomes as the Excel
            Reconciled Proteins worksheet.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onInvestigate && counts[side] > 0 && (
              <Button type="button" onClick={() => onInvestigate(side)}>
                Investigate {databaseLabels[side]} against complete{" "}
                {databaseLabels[side === "old" ? "new" : "old"]} FASTA
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
