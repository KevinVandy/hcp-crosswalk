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
}: {
  entry: FastaExplorerEntry;
  selected: boolean;
  onSelect: () => void;
  onSimilar: () => void;
  busy: boolean;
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
          <Badge variant="outline">
            {entry.side === "old" ? "Old" : "New"}
          </Badge>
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

function peptidePositions(aligned: string, start: number, peptides: string[]) {
  const ungapped = aligned.replaceAll("-", "");
  const covered = new Set<number>();
  for (const peptide of peptides) {
    let found = ungapped.indexOf(peptide);
    while (found >= 0) {
      for (let index = found; index < found + peptide.length; index += 1)
        covered.add(index + start);
      found = ungapped.indexOf(peptide, found + 1);
    }
  }
  return covered;
}

function SequenceLine({
  sequence,
  start,
  peptides,
}: {
  sequence: string;
  start: number;
  peptides: string[];
}) {
  const covered = useMemo(
    () => peptidePositions(sequence, start, peptides),
    [sequence, start, peptides],
  );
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

function AlignmentView({ alignment }: { alignment: FastaExplorerAlignment }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {alignment.left.accession} ↔ {alignment.right.accession}
        </CardTitle>
        <CardDescription>
          Read-only theoretical alignment. Underlining marks peptides detected
          for project-connected proteins.
        </CardDescription>
        <div className="flex flex-wrap gap-2 pt-2 text-xs">
          <Badge>{alignment.identity.toFixed(1)}% identity</Badge>
          <Badge variant="outline">
            {alignment.positiveSimilarity.toFixed(1)}% positive
          </Badge>
          <Badge variant="outline">
            {alignment.leftCoverage.toFixed(1)}% left coverage
          </Badge>
          <Badge variant="outline">
            {alignment.rightCoverage.toFixed(1)}% right coverage
          </Badge>
          <Badge variant="outline">E {alignment.eValue.toExponential(2)}</Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {alignment.hsps.map((hsp, hspIndex) => {
          const width = 72;
          const chunks = [];
          for (
            let offset = 0;
            offset < hsp.leftAligned.length;
            offset += width
          ) {
            const left = hsp.leftAligned.slice(offset, offset + width);
            const right = hsp.rightAligned.slice(offset, offset + width);
            const leftBefore = hsp.leftAligned
              .slice(0, offset)
              .replaceAll("-", "").length;
            const rightBefore = hsp.rightAligned
              .slice(0, offset)
              .replaceAll("-", "").length;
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
                <div className="grid grid-cols-[5rem_auto] gap-2">
                  <span className="text-muted-foreground">
                    Left {hsp.leftStart + leftBefore}
                  </span>
                  <SequenceLine
                    sequence={left}
                    start={hsp.leftStart + leftBefore}
                    peptides={alignment.left.detectedPeptides}
                  />
                </div>
                <div className="grid grid-cols-[5rem_auto] gap-2">
                  <span />
                  <span className="whitespace-pre text-foreground/70">
                    {marks}
                  </span>
                </div>
                <div className="grid grid-cols-[5rem_auto] gap-2">
                  <span className="text-muted-foreground">
                    Right {hsp.rightStart + rightBefore}
                  </span>
                  <SequenceLine
                    sequence={right}
                    start={hsp.rightStart + rightBefore}
                    peptides={alignment.right.detectedPeptides}
                  />
                </div>
              </div>,
            );
          }
          return (
            <div
              key={hspIndex}
              className="overflow-x-auto rounded-lg border bg-muted/20 p-3"
            >
              {chunks}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

export function FastaExplorer({ comparisonId }: { comparisonId?: string }) {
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
      );
      setSession(loaded);
      setResults([]);
      setTotal(0);
      setSelected([]);
      setAlignment(undefined);
      setStatus(
        `${loaded.oldEntries.toLocaleString()} Old and ${loaded.newEntries.toLocaleString()} New FASTA entries loaded.`,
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
        `Top sequence matches for ${entry.accession} in the ${targetSide === "old" ? "Old" : "New"} FASTA.`,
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
          label="Old FASTA"
          file={oldFile}
          onChoose={() => void choose("old")}
        />
        <FastaFileCard
          label="New FASTA"
          file={newFile}
          onChoose={() => void choose("new")}
        />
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
              {session.oldFileName} ({session.oldEntries.toLocaleString()}) ↔{" "}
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
                    {item.side === "old" ? "Old" : "New"} · {item.accession}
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
            <AlignmentView alignment={alignment} />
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
