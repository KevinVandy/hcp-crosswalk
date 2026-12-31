import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ClipboardCopy,
  Eye,
  GitCompareArrows,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  FastaExplorerDetail,
  FastaExplorerEntry,
  FastaExplorerSession,
} from "@shared/ipc";
import {
  applyResultView,
  similarDefaults,
  similarRows,
  type NumericField,
  type ResultField,
  type ResultRow,
  type ResultView,
  type SimilarSettings,
} from "@shared/fasta-results";

type EntryKey = Pick<FastaExplorerEntry, "side" | "accession">;
type Labels = FastaExplorerSession["labels"];
type Props = {
  resultId: number;
  entries: FastaExplorerEntry[];
  similarity?: { query: FastaExplorerDetail; sequences: string[] };
  labels: Labels;
  view: ResultView;
  onView: (view: ResultView) => void;
  busy: boolean;
  total: number;
  offset: number;
  onPage: (offset: number) => void;
  selected: EntryKey[];
  copySelection: EntryKey[];
  onSelect: (entry: FastaExplorerEntry) => void;
  onToggleCopy: (entry: FastaExplorerEntry) => void;
  onSimilar: (entry: FastaExplorerEntry) => void;
  onDetails: (entry: FastaExplorerEntry) => void;
  copyText: (text: string, label: string) => Promise<void>;
};

const headings: Record<ResultField, string> = {
  accession: "Accession",
  length: "Length (aa)",
  name: "Protein name",
  database: "Database",
  identity: "Identity (%)",
  queryCoverage: "Query coverage (%)",
  count: "Shared theoretical peptides",
};
const general: ResultField[] = ["accession", "length", "name", "database"];
const numeric: NumericField[] = [
  "length",
  "identity",
  "queryCoverage",
  "count",
];

export function DigestControls({
  settings,
  change,
}: {
  settings: SimilarSettings;
  change: (settings: SimilarSettings) => void;
}) {
  const [min, setMin] = useState(String(settings.minimumLength));
  const [max, setMax] = useState(String(settings.maximumLength));
  const validRange = (a: string, b: string) =>
    Number.isSafeInteger(+a) && +a >= 1 && Number.isSafeInteger(+b) && +b >= +a;
  const update = (a: string, b: string) => {
    setMin(a);
    setMax(b);
    if (validRange(a, b))
      change({ ...settings, minimumLength: +a, maximumLength: +b });
  };
  return (
    <fieldset className="mx-4 mb-3 rounded-lg border bg-muted/20 px-3 py-2 text-xs">
      <legend className="px-1 text-sm font-semibold">
        Theoretical tryptic peptides
      </legend>
      <div className="flex flex-wrap items-end gap-3">
        <label>
          Minimum aa
          <Input
            className="mt-1 w-20"
            type="number"
            min={1}
            value={min}
            onChange={(e) => update(e.target.value, max)}
          />
        </label>
        <label>
          Maximum aa
          <Input
            className="mt-1 w-20"
            type="number"
            min={1}
            value={max}
            onChange={(e) => update(min, e.target.value)}
          />
        </label>
        <label>
          Missed cleavages
          <select
            className="mt-1 block h-8 w-full rounded-lg border bg-background px-2"
            value={settings.maximumMissedCleavages}
            onChange={(e) =>
              change({
                ...settings,
                maximumMissedCleavages: Number(e.target.value),
              })
            }
          >
            {[0, 1, 2].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          Count exact matches by
          <select
            className="mt-1 block h-8 rounded-lg border bg-background px-2"
            value={settings.countOccurrences ? "copies" : "distinct"}
            onChange={(e) =>
              change({
                ...settings,
                countOccurrences: e.target.value === "copies",
              })
            }
          >
            <option value="distinct">Distinct sequences</option>
            <option value="copies">Matched occurrences</option>
          </select>
        </label>
        <label className="flex h-8 items-center gap-2">
          <Checkbox
            checked={settings.cleaveBeforeProline}
            onCheckedChange={(checked) =>
              change({ ...settings, cleaveBeforeProline: checked })
            }
          />{" "}
          Also cleave K/R before P
        </label>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setMin(String(similarDefaults.minimumLength));
            setMax(String(similarDefaults.maximumLength));
            change(similarDefaults);
          }}
        >
          Reset digest
        </Button>
      </div>
      {!validRange(min, max) && (
        <p role="alert" className="mt-2 text-destructive">
          Enter whole lengths with 1 ≤ minimum ≤ maximum. Showing{" "}
          {settings.minimumLength}–{settings.maximumLength} aa.
        </p>
      )}
      <p className="mt-2">
        Full FASTA sequences · After K/R{" "}
        {settings.cleaveBeforeProline ? "including" : "except"} before P ·
        Independent of experimental detection.{" "}
        {settings.countOccurrences &&
          "Repeated sequences count up to the smaller number of copies in either protein."}{" "}
        Select a count to see positions.
      </p>
    </fieldset>
  );
}

function Filters({
  labels,
  view,
  onView,
  busy,
  similar,
}: Pick<Props, "labels" | "view" | "onView" | "busy"> & { similar: boolean }) {
  const [draft, setDraft] = useState(view.filters ?? {});
  const ranges = similar ? numeric : numeric.slice(0, 1);
  const invalid = ranges.some((field) => {
    const min = draft[`${field}Min`],
      max = draft[`${field}Max`];
    return min && max && Number(min) > Number(max);
  });
  return (
    <form
      className="mx-4 mb-3 space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!invalid && !busy) onView({ ...view, filters: draft });
      }}
    >
      <div className="grid grid-cols-2 gap-2 text-xs font-medium lg:grid-cols-4">
        {(["accession", "name"] as const).map((field) => (
          <label key={field}>
            {headings[field]}
            <Input
              aria-label={`Filter ${headings[field]}`}
              className="mt-1"
              placeholder="Contains…"
              value={draft[field] ?? ""}
              onChange={(e) => setDraft({ ...draft, [field]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Database
          <select
            aria-label="Filter database"
            className="mt-1 block h-8 w-full rounded-lg border bg-background px-2 text-sm"
            value={draft.database ?? ""}
            onChange={(e) => setDraft({ ...draft, database: e.target.value })}
          >
            <option value="">All databases</option>
            <option value="old">{labels.old}</option>
            <option value="new">{labels.new}</option>
          </select>
        </label>
        {ranges.map((field) => (
          <fieldset key={field} className="min-w-0">
            <legend>{headings[field]}</legend>
            <div className="mt-1 flex gap-1">
              {(["Min", "Max"] as const).map((bound) => {
                const key = `${field}${bound}` as const;
                const percent =
                  field === "identity" || field === "queryCoverage";
                return (
                  <Input
                    key={key}
                    aria-label={`${bound} ${headings[field]}`}
                    type="number"
                    min={0}
                    max={percent ? 100 : undefined}
                    step={percent ? "any" : 1}
                    placeholder={bound}
                    value={draft[key] ?? ""}
                    onChange={(e) =>
                      setDraft({ ...draft, [key]: e.target.value })
                    }
                  />
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy || invalid} size="sm">
          Apply filters
        </Button>
        <Button
          type="button"
          disabled={busy}
          size="sm"
          variant="outline"
          onClick={() => {
            setDraft({});
            onView({ sort: view.sort });
          }}
        >
          Reset filters
        </Button>
        <Button
          type="button"
          disabled={busy || !view.sort}
          size="sm"
          variant="ghost"
          onClick={() => onView({ filters: view.filters })}
        >
          {similar ? "Restore BLAST ranking" : "Restore original order"}
        </Button>
        {invalid && (
          <span role="alert" className="text-xs text-destructive">
            Minimum cannot exceed maximum.
          </span>
        )}
      </div>
    </form>
  );
}

const positions = (values: { start: number; end: number }[]) =>
  values.map((p) => `${p.start}–${p.end}`).join(", ");

export function FastaResultsTable({
  resultId,
  entries,
  similarity,
  labels,
  view,
  onView,
  busy,
  total,
  offset,
  onPage,
  selected,
  copySelection,
  onSelect,
  onToggleCopy,
  onSimilar,
  onDetails,
  copyText,
}: Props) {
  const [settings, setSettings] = useState(similarDefaults);
  const [inspected, setInspected] = useState<ResultRow>();
  const rows = useMemo<ResultRow[]>(
    () =>
      similarity
        ? similarRows(
            similarity.query.sequence,
            entries,
            similarity.sequences,
            settings,
          )
        : entries,
    [entries, similarity, settings],
  );
  const shown = useMemo(
    () => (similarity ? applyResultView(rows, labels, view) : rows),
    [rows, labels, similarity, view],
  );
  const columns: ResultField[] = similarity
    ? [...general, "identity", "queryCoverage", "count"]
    : general;
  const query = similarity?.query;
  const contains = (list: EntryKey[], row: ResultRow) =>
    list.some(
      (item) => item.side === row.side && item.accession === row.accession,
    );
  const copyButton = (text: string, label: string, row: ResultRow) => (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={`Copy ${label.toLowerCase()} ${row.accession}`}
      onClick={() => void copyText(text, label)}
    >
      <ClipboardCopy />
    </Button>
  );
  return (
    <>
      {similarity && (
        <DigestControls settings={settings} change={setSettings} />
      )}
      <Filters
        key={resultId}
        labels={labels}
        view={view}
        onView={onView}
        busy={busy}
        similar={!!similarity}
      />
      <div className="mx-4 mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span role="status">
          {similarity
            ? `${shown.length} of ${total} BLAST matches · Query ${labels[similarity.query.side]} · ${similarity.query.accession}`
            : total
              ? `${offset + 1}–${offset + shown.length} of ${total.toLocaleString()} entries`
              : "0 entries"}
        </span>
        {total > 100 && (
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !offset}
              onClick={() => onPage(offset - 100)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || offset + 100 >= total}
              onClick={() => onPage(offset + 100)}
            >
              Next
            </Button>
          </div>
        )}
      </div>
      <div
        key={resultId + ":" + offset}
        className="max-w-full overflow-hidden rounded-b-xl border-t [&_[data-slot=table-container]]:max-h-[65vh]"
      >
        <Table
          aria-label="FASTA results"
          className="text-[0.8125rem] tabular-nums"
        >
          <TableHeader className="sticky top-0 z-10 bg-muted">
            <TableRow>
              <TableHead className="pl-3">
                <span className="sr-only">Copy selection</span>
              </TableHead>
              {similarity && <TableHead>Rank</TableHead>}
              {columns.map((field) => {
                const active = view.sort?.field === field;
                const Icon = !active
                  ? ArrowUpDown
                  : view.sort?.descending
                    ? ArrowDown
                    : ArrowUp;
                return (
                  <TableHead
                    key={field}
                    aria-sort={
                      active
                        ? view.sort?.descending
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                    className="whitespace-normal"
                  >
                    <button
                      className="flex items-center gap-1 py-2 text-left leading-tight hover:text-primary"
                      disabled={busy}
                      onClick={() =>
                        onView({
                          ...view,
                          sort: {
                            field,
                            descending: active
                              ? !view.sort?.descending
                              : numeric.some((n) => n === field),
                          },
                        })
                      }
                    >
                      {field === "count" && settings.countOccurrences
                        ? "Shared theoretical occurrences"
                        : headings[field]}
                      <Icon className="size-3.5 shrink-0" />
                    </button>
                  </TableHead>
                );
              })}
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => {
              const chosen = contains(selected, row);
              const name = row.name || row.identifier;
              return (
                <TableRow
                  key={row.side + ":" + row.accession}
                  className={chosen ? "bg-primary/5" : ""}
                >
                  <TableCell className="pl-3">
                    <Checkbox
                      checked={contains(copySelection, row)}
                      onCheckedChange={() => onToggleCopy(row)}
                      aria-label={`Select ${row.accession} for copying`}
                    />
                  </TableCell>
                  {similarity && <TableCell>{row.rank}</TableCell>}
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <code className="select-text font-semibold">
                        {row.accession}
                      </code>
                      {copyButton(row.accession, "Accession", row)}
                    </div>
                  </TableCell>
                  <TableCell>{row.length.toLocaleString()}</TableCell>
                  <TableCell className="min-w-48 max-w-md whitespace-normal">
                    <div className="flex items-start gap-1">
                      <span className="select-text font-medium wrap-anywhere">
                        {name}
                      </span>
                      {copyButton(name, "Protein name", row)}
                    </div>
                    {row.description !== name && (
                      <p className="line-clamp-2 text-xs text-muted-foreground select-text">
                        {row.description}
                      </p>
                    )}
                    {row.detected && (
                      <Badge className="mt-1 bg-emerald-700 text-white">
                        Detected · {row.detectedPeptides.length} peptides
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="max-w-36 whitespace-normal wrap-anywhere">
                    {labels[row.side]}
                  </TableCell>
                  {similarity && (
                    <>
                      <TableCell>
                        {row.similarity?.identity.toFixed(1)}%
                      </TableCell>
                      <TableCell>
                        {row.similarity?.queryCoverage.toFixed(1)}%
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="link"
                          className="font-semibold underline"
                          aria-label={`${row.count} shared theoretical ${settings.countOccurrences ? "occurrences" : "peptides"} for ${row.accession}`}
                          onClick={() => setInspected(row)}
                        >
                          {row.count}
                        </Button>
                      </TableCell>
                    </>
                  )}
                  <TableCell>
                    <div className="flex flex-col gap-1 xl:flex-row">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onDetails(row)}
                      >
                        <Eye /> Details
                      </Button>
                      <Button
                        size="sm"
                        variant={chosen ? "default" : "outline"}
                        onClick={() => onSelect(row)}
                      >
                        {chosen ? <Check /> : <GitCompareArrows />}
                        {chosen ? "Selected" : "Compare"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => onSimilar(row)}
                      >
                        Similar
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {!shown.length && (
          <p className="p-5 text-sm">
            {similarity && !total
              ? "No BLAST matches returned."
              : "No entries match. Reset filters or change the search."}
          </p>
        )}
      </div>
      {inspected && query && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setInspected(undefined);
          }}
        >
          <DialogContent className="max-h-[85vh] overflow-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Shared theoretical tryptic peptides</DialogTitle>
              <DialogDescription>
                {inspected.shared?.length} distinct exact sequences ·{" "}
                {settings.minimumLength}–{settings.maximumLength} aa · Up to{" "}
                {settings.maximumMissedCleavages} missed cleavages · After K/R{" "}
                {settings.cleaveBeforeProline ? "including" : "except"} before
                P. Positions are 1-based and inclusive. Experimental detection
                is independent.
              </DialogDescription>
            </DialogHeader>
            {inspected.count ? (
              <Table className="select-text">
                <TableHeader>
                  <TableRow>
                    <TableHead>Peptide sequence</TableHead>
                    <TableHead className="whitespace-normal">
                      Query · {labels[query.side]} · {query.accession}
                    </TableHead>
                    <TableHead className="whitespace-normal">
                      Hit · {labels[inspected.side]} · {inspected.accession}
                    </TableHead>
                    {settings.countOccurrences && (
                      <TableHead>Matched copies</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {inspected.shared?.map((row) => (
                    <TableRow key={row.sequence}>
                      <TableCell className="font-mono">
                        {row.sequence}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {positions(row.leftPositions)}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {positions(row.rightPositions)}
                      </TableCell>
                      {settings.countOccurrences && (
                        <TableCell>
                          {Math.min(
                            row.leftPositions.length,
                            row.rightPositions.length,
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p>
                No shared theoretical peptides for {query.accession} and{" "}
                {inspected.accession} with these settings.
              </p>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
