import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Dna,
  FileUp,
  GitCompareArrows,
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
import type {
  FastaExplorerAlignment,
  FastaExplorerEntry,
  FastaExplorerSession,
  WorkbookSelection,
} from "@shared/ipc";
import {
  cleanDatabaseLabel,
  suggestDatabaseLabel,
} from "@shared/database-labels";

type Selection = Pick<
  FastaExplorerEntry,
  "side" | "accession" | "name" | "detected"
>;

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
}: {
  entry: FastaExplorerEntry;
  selected: boolean;
  onSelect: () => void;
  onSimilar: () => void;
  busy: boolean;
  labels: { old: string; new: string };
}) {
  return (
    <div className="grid grid-cols-[minmax(7rem,0.7fr)_minmax(12rem,2fr)_auto] items-start gap-3 border-b px-3 py-2.5 text-xs last:border-b-0">
      <div>
        <p className="font-mono font-semibold">{entry.accession}</p>
        <p className="mt-1 text-muted-foreground">
          {entry.length.toLocaleString()} aa
        </p>
      </div>
      <div className="min-w-0">
        <p className="font-medium">{entry.name || entry.identifier}</p>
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
}: {
  sequence: string;
  start: number;
  covered: Set<number>;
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
                ? "bg-amber-300/35 font-semibold underline decoration-2 underline-offset-2"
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

function AlignmentView({
  alignment,
  labels,
}: {
  alignment: FastaExplorerAlignment;
  labels: { old: string; new: string };
}) {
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
  const chunks = [];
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
        <div className="grid grid-cols-[8rem_auto] gap-2">
          <span className="truncate text-muted-foreground">
            {labels[alignment.left.side]} {leftStart}
          </span>
          <SequenceLine
            sequence={left}
            start={leftStart}
            covered={leftCovered}
          />
        </div>
        <div className="grid grid-cols-[8rem_auto] gap-2">
          <span />
          <span className="whitespace-pre text-foreground/70">{marks}</span>
        </div>
        <div className="grid grid-cols-[8rem_auto] gap-2">
          <span className="truncate text-muted-foreground">
            {labels[alignment.right.side]} {rightStart}
          </span>
          <SequenceLine
            sequence={right}
            start={rightStart}
            covered={rightCovered}
          />
        </div>
      </div>,
    );
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {alignment.left.accession} ↔ {alignment.right.accession}
        </CardTitle>
        <CardDescription>
          Full-length, BLAST-anchored display. Terminal and intervening residues
          outside BLAST HSPs remain visible; BLAST statistics below are
          unchanged. Underlining marks peptides detected for project-connected
          proteins.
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
            {alignment.rightCoverage.toFixed(1)}% {labels[alignment.right.side]}{" "}
            coverage
          </Badge>
          <Badge variant="outline">E {alignment.eValue.toExponential(2)}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {alignment.fullLength.warnings.map((warning) => (
          <Alert key={warning}>
            <AlertTitle>Display note</AlertTitle>
            <AlertDescription>{warning}</AlertDescription>
          </Alert>
        ))}
        <div className="overflow-x-auto rounded-lg border bg-muted/20 p-3">
          {chunks}
        </div>
      </CardContent>
    </Card>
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
  const [results, setResults] = useState<FastaExplorerEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Selection[]>([]);
  const [loading, setLoading] = useState(false);
  const [alignment, setAlignment] = useState<FastaExplorerAlignment>();
  const [labels, setLabels] = useState(
    initialLabels ?? { old: "Old", new: "New" },
  );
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
    setLabels((current) => ({
      ...current,
      [side]: suggestDatabaseLabel(file.name, side === "old" ? "Old" : "New"),
    }));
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
          old: cleanDatabaseLabel(labels.old, "Old"),
          new: cleanDatabaseLabel(labels.new, "New"),
        },
      );
      setSession(loaded);
      setResults([]);
      setTotal(0);
      setSelected([]);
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
        query,
        "both",
        nextOffset,
        100,
      );
      setResults(response.entries);
      setTotal(response.total);
      setOffset(response.offset);
      setStatus(
        `${response.total.toLocaleString()} matching entries across both FASTA files.`,
      );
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
          First database nickname
          <Input
            aria-label="First database nickname"
            value={labels.old}
            maxLength={32}
            onChange={(event) =>
              setLabels((current) => ({ ...current, old: event.target.value }))
            }
          />
        </label>
        <label className="space-y-1.5 text-xs font-medium">
          Second database nickname
          <Input
            aria-label="Second database nickname"
            value={labels.new}
            maxLength={32}
            onChange={(event) =>
              setLabels((current) => ({ ...current, new: event.target.value }))
            }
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
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label="Search FASTA accessions and headers"
              placeholder="Accession, protein name, or header keyword"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void search(0);
              }}
            />
            <Button disabled={loading} onClick={() => void search(0)}>
              {loading ? <LoaderCircle className="animate-spin" /> : <Search />}{" "}
              Search both
            </Button>
          </div>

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
    </main>
  );
}
