import { useState, useMemo, useRef } from "react";
import { toast } from "sonner";
import {
  decisions,
  pairDecisions,
  indexReviews,
  scopeKey,
  type ReviewScope,
} from "@shared/batch-review";
import {
  AuditTable,
  BatchReviewForm,
  ReconciliationTable,
  type SaveReview,
} from "./batch-reviews";
import {
  matchType,
  type BatchProject,
  type BatchQuery,
  type BatchHit,
  type ProteinInfo,
} from "@shared/batch";
import { type SimilarSettings } from "@shared/fasta-results";
import { BatchTable, type Column } from "./batch-table";
import { BatchInspection, metadata } from "./batch-inspection";
import { DigestControls } from "./fasta-results-table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { Button } from "./ui/button";

type Pair = { query: BatchQuery; hit: BatchHit };
const queryKey = (q: BatchQuery) => q.row + "-" + q.protein.key;
const pairKey = (p: Pair) => queryKey(p.query) + "-" + p.hit.target.key;
const pct = (n: number, d: number) =>
  d ? ((100 * n) / d).toFixed(1) : undefined;
function annotationColumns<T>(
  prefix: string,
  protein: (r: T) => ProteinInfo,
): Column<T>[] {
  return metadata.map(([name, get]) => ({
    label: prefix + name,
    value: (r) => get(protein(r)),
    hidden: true,
    numeric: name === "Length (aa)",
  }));
}
export function BatchResults({
  project,
  exportReport,
  update,
  saveReview,
}: {
  project: BatchProject;
  exportReport: () => Promise<void>;
  update: (settings: SimilarSettings) => void;
  saveReview: SaveReview;
}) {
  const [view, setView] = useState<"results" | "reconciliation" | "audit">(
    "results",
  );
  const [analyst, setAnalyst] = useState("");
  const [reviewKey, setReviewKey] = useState<string>();
  const [pairFilter, setPairFilter] = useState("all");
  const [zeroOnly, setZeroOnly] = useState(false);
  const [savingPair, setSavingPair] = useState<string>();
  const guard = useRef({ saving: false, dirty: false });
  const indexed = useMemo(() => indexReviews(project), [project]);
  const scopes = [...indexed.values()];
  const unresolved = scopes.filter(
    (s) => s.status === "Needs reconciliation",
  ).length;
  const scope = (q: BatchQuery, label: string) =>
    indexed.get(scopeKey(q, label))!;
  const review = reviewKey ? indexed.get(reviewKey) : undefined;
  const forPair = (p: Pair) => scope(p.query, p.hit.target.database);
  const saved = (p: Pair) => forPair(p).pairs.get(p.hit.target.key);
  const isPreferred = (p: Pair) => forPair(p).preferred === p.hit;
  function canLeave() {
    if (guard.current.saving) return false;
    if (
      guard.current.dirty &&
      !window.confirm("Discard unsaved review changes?")
    )
      return false;
    guard.current.dirty = false;
    return true;
  }
  function openReview(s: ReviewScope) {
    if (!canLeave()) return;
    setInspection(undefined);
    setReviewKey(scopeKey(s.query, s.database));
  }
  const [settings, setSettings] = useState(project.settings);
  const [all, setAll] = useState(false);
  const [hideSelf, setHideSelf] = useState(false);
  const [focus, setFocus] = useState<string>();
  const [expand, setExpand] = useState(false);
  const [inspection, setInspection] = useState<Pair>();
  const [last, setLast] = useState<Pair>();
  const [peptides, setPeptides] = useState(false);
  const { preview, queries } = project;
  const labels = preview.databases.map((d) => d.label);
  const input = (q: BatchQuery) => preview.rows[q.row].input;
  const hits = (q: BatchQuery) =>
    q.hits.filter((h) => !hideSelf || q.protein.key !== h.target.key);
  const best = (q: BatchQuery, db: string) =>
    scope(q, db).hits.find((h) => !hideSelf || q.protein.key !== h.target.key);
  const pairs = queries.flatMap((query) =>
    hits(query).map((hit) => ({ query, hit })),
  );
  const selectedQuery = queries.find((q) => queryKey(q) === focus);
  const choices = (
    selectedQuery
      ? pairs.filter(
          (p) =>
            p.query === selectedQuery &&
            (expand ||
              hits(p.query)
                .filter((h) => h.target.database === p.hit.target.database)
                .indexOf(p.hit) < 5),
        )
      : pairs
  ).filter(
    (p) =>
      (!zeroOnly || p.hit.shared === 0) &&
      (pairFilter === "all" ||
        (pairFilter === "preferred"
          ? isPreferred(p)
          : (saved(p)?.decision ?? "unreviewed") === pairFilter)),
  );
  async function quickReview(p: Pair, decision: keyof typeof pairDecisions) {
    if (guard.current.saving || saved(p)?.decision === decision) return;
    if (
      isPreferred(p) &&
      decision !== "accepted" &&
      !window.confirm(
        "Changing this decision will clear the preferred match for " +
          p.hit.target.database +
          ". Continue?",
      )
    )
      return;
    guard.current.saving = true;
    setSavingPair(pairKey(p));
    try {
      await saveReview({
        entryMethod: "table",
        row: p.query.row,
        queryKey: p.query.protein.key,
        database: p.hit.target.database,
        targetKey: p.hit.target.key,
        decision,
        preferred: decision === "accepted" && isPreferred(p),
        note: saved(p)?.note ?? "",
        analyst,
      });
      setLast(p);
      toast.success(
        p.hit.target.accession + " · " + decisions[decision] + " saved",
        { id: "quick-save" },
      );
    } catch (e) {
      toast.error("Review could not be saved", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      guard.current.saving = false;
      setSavingPair(undefined);
    }
  }
  function decisionMenu(p: Pair) {
    const closed = forPair(p).conclusion?.decision === "none";
    return (
      <select
        className="min-w-48 rounded-md border bg-card px-2 py-1.5 text-sm"
        aria-label={`Review decision for ${p.query.protein.accession} to ${p.hit.target.database} ${p.hit.target.accession}, input ${p.query.row + 1}`}
        title={
          closed
            ? "Reopen the database decision before accepting or flagging a match."
            : "Saves immediately. Use Inspect to edit notes or preferred status."
        }
        value={saved(p)?.decision ?? "unreviewed"}
        disabled={!!savingPair}
        onChange={(e) =>
          void quickReview(p, e.target.value as keyof typeof pairDecisions)
        }
      >
        <option disabled value="unreviewed">
          Unreviewed
        </option>
        {Object.entries(pairDecisions).map(([key, text]) => (
          <option
            key={key}
            value={key}
            disabled={closed && (key === "accepted" || key === "pending")}
          >
            {text}
          </option>
        ))}
      </select>
    );
  }
  function inspect(p: Pair, peptide = false) {
    if (!canLeave()) return;
    setReviewKey(undefined);
    setInspection(p);
    setPeptides(peptide);
    setLast(p);
  }
  function shared(query: BatchQuery, hit?: BatchHit) {
    if (!hit) return "—";
    return (
      <button
        className="cursor-pointer font-semibold text-primary underline underline-offset-2"
        onClick={() => inspect({ query, hit }, true)}
      >
        {hit.shared}/{hit.queryTotal}{" "}
        {hit.queryTotal ? "(" + pct(hit.shared, hit.queryTotal) + "%)" : ""}
      </button>
    );
  }
  function ratio(hit?: BatchHit) {
    return hit
      ? hit.shared +
          " / " +
          hit.queryTotal +
          (hit.queryTotal ? " (" + pct(hit.shared, hit.queryTotal) + "%)" : "")
      : undefined;
  }
  const overview: Column<BatchQuery>[] = [
    { label: "Input ID", value: (q) => input(q).id },
    { label: "Query", value: (q) => q.protein.accession },
    { label: "Query name", value: (q) => q.protein.name, hidden: true },
    ...labels.flatMap((label): Column<BatchQuery>[] => {
      const get = (q: BatchQuery) => best(q, label);
      return [
        {
          label: label + " · reconciliation",
          value: (q) => scope(q, label).status,
          render: (q) => (
            <button
              className="cursor-pointer text-left font-medium text-primary underline"
              onClick={() => openReview(scope(q, label))}
            >
              {scope(q, label).status}
            </button>
          ),
        },
        {
          label: label + " · preferred",
          value: (q) => scope(q, label).preferred?.target.accession,
          render: (q) => {
            const hit = scope(q, label).preferred;
            return hit ? (
              <button
                className="cursor-pointer text-primary underline"
                onClick={() => inspect({ query: q, hit })}
              >
                {hit.target.accession}
              </button>
            ) : (
              "—"
            );
          },
        },
        {
          label: label + " · accepted",
          value: (q) =>
            scope(q, label)
              .accepted.map((h) => h.target.accession)
              .join(", "),
          hidden: true,
        },
        {
          label: label + (hideSelf ? " · best visible" : " · BLAST best"),
          value: (q) => get(q)?.target.accession ?? "No hit",
          render: (q) => {
            const h = get(q);
            return h ? (
              <button
                className="cursor-pointer font-semibold text-primary underline"
                onClick={() => inspect({ query: q, hit: h })}
              >
                {h.target.accession}
              </button>
            ) : (
              "No hit"
            );
          },
        },
        {
          label: label + " · identity %",
          value: (q) => get(q)?.hsps[0].identity.toFixed(1),
          numeric: true,
        },
        {
          label: label + " · query %",
          value: (q) => get(q)?.queryCoverage.toFixed(1),
          numeric: true,
        },
        {
          label: label + " · target %",
          value: (q) => get(q)?.targetCoverage.toFixed(1),
          numeric: true,
          hidden: true,
        },
        {
          label: label + " · shared / query",
          copyValue: (q) => ratio(get(q)),
          value: (q) => get(q)?.shared,
          numeric: true,
          render: (q) => shared(q, get(q)),
        },
        {
          label: label + " · query peptides",
          value: (q) => get(q)?.queryTotal,
          hidden: true,
          numeric: true,
        },
        {
          label: label + " · assessment",
          value: (q) => {
            const h = get(q);
            return h ? matchType(q.protein, h) : "No hit";
          },
          hidden: true,
        },
        {
          label: label + " · identical sequences",
          value: (q) =>
            hits(q).filter(
              (h) =>
                h.target.database === label &&
                h.target.sequence === q.protein.sequence,
            ).length,
          numeric: true,
          hidden: true,
        },
      ];
    }),
    ...annotationColumns<BatchQuery>("Query · ", (q) => q.protein),
  ];
  const columns: Column<Pair>[] = [
    { label: "Input ID", value: (p) => input(p.query).id },
    { label: "Query", value: (p) => p.query.protein.accession },
    { label: "Database", value: (p) => p.hit.target.database },
    { label: "BLAST rank", value: (p) => p.hit.rank, numeric: true },
    { label: "Candidate", value: (p) => p.hit.target.accession },
    {
      label: "Shared / query",
      copyValue: (p) => ratio(p.hit),
      value: (p) => p.hit.shared,
      numeric: true,
      render: (p) => shared(p.query, p.hit),
    },
    {
      label: "Review decision",
      value: (p) => decisions[saved(p)?.decision ?? "unreviewed"],
      render: decisionMenu,
    },
    { label: "Preferred", value: (p) => (isPreferred(p) ? "Yes" : "No") },
    { label: "Audit notes", value: (p) => saved(p)?.note, hidden: true },
    { label: "Analyst", value: (p) => saved(p)?.analyst, hidden: true },
    { label: "Last saved (UTC)", value: (p) => saved(p)?.at, hidden: true },
    { label: "Protein name", value: (p) => p.hit.target.name },
    {
      label: "Identity %",
      value: (p) => p.hit.hsps[0].identity.toFixed(1),
      numeric: true,
    },
    {
      label: "Query coverage %",
      value: (p) => p.hit.queryCoverage.toFixed(1),
      numeric: true,
    },
    {
      label: "Target coverage %",
      value: (p) => p.hit.targetCoverage.toFixed(1),
      numeric: true,
    },
    {
      label: "Assessment",
      value: (p) => matchType(p.query.protein, p.hit),
      render: (p) => (
        <span
          className={
            p.query.protein.sequence === p.hit.target.sequence
              ? "font-semibold text-primary"
              : ""
          }
        >
          {matchType(p.query.protein, p.hit)}
        </span>
      ),
    },
    { label: "Query peptides", value: (p) => p.hit.queryTotal, numeric: true },
    {
      label: "Target peptides",
      value: (p) => p.hit.targetTotal,
      numeric: true,
    },
    {
      label: "Query only",
      value: (p) => p.hit.queryTotal - p.hit.shared,
      numeric: true,
      hidden: true,
    },
    {
      label: "Target only",
      value: (p) => p.hit.targetTotal - p.hit.shared,
      numeric: true,
      hidden: true,
    },
    {
      label: "Query peptide conservation %",
      value: (p) => pct(p.hit.shared, p.hit.queryTotal),
      numeric: true,
    },
    {
      label: "Target peptide conservation %",
      value: (p) => pct(p.hit.shared, p.hit.targetTotal),
      numeric: true,
      hidden: true,
    },
    { label: "Bit score", value: (p) => p.hit.hsps[0].bitScore, numeric: true },
    { label: "E-value", value: (p) => p.hit.hsps[0].eValue, numeric: true },
    {
      label: "Length difference (aa)",
      value: (p) => Math.abs(p.hit.target.length - p.query.protein.length),
      numeric: true,
      hidden: true,
    },
    ...annotationColumns<Pair>("Query · ", (p) => p.query.protein),
    ...annotationColumns<Pair>("Target · ", (p) => p.hit.target),
    ...[
      "accession",
      "name",
      "gene",
      "taxonomy",
      "organism",
      "version",
      "existence",
    ].map((key): Column<Pair> => {
      const k = key as keyof ProteinInfo;
      return {
        label: "Same " + key,
        hidden: true,
        value: (p) =>
          !p.query.protein[k] || !p.hit.target[k]
            ? undefined
            : p.query.protein[k] === p.hit.target[k]
              ? "Yes"
              : "No",
      };
    }),
  ];
  const excluded = preview.rows.filter((r) => !r.selected.length);
  const digest = project.settings;
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{project.title}</h1>
        <Button
          disabled={!!savingPair}
          title="All saved results, including hidden and filtered rows"
          onClick={() => void exportReport()}
        >
          Export Excel report
        </Button>
        <span className="text-xs text-muted-foreground">
          Created {new Date(project.created).toLocaleString()} · Saved locally
        </span>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border bg-card p-4">
          <strong className="text-lg">{queries.length} queries</strong>
          <p>
            {preview.rows.length} input rows · {excluded.length} not searched
          </p>
          <p>
            {queries.reduce((n, q) => n + q.hits.length, 0).toLocaleString()}{" "}
            retained pairs
          </p>
        </div>
        {labels.map((db) => {
          const matches = queries.filter((q) =>
            q.hits.some((h) => h.target.database === db),
          );
          const identical = matches.filter((q) =>
            q.hits.some(
              (h) =>
                h.target.database === db &&
                h.target.sequence === q.protein.sequence,
            ),
          );
          return (
            <div key={db} className="rounded-xl border bg-card p-4">
              <strong>{db}</strong>
              <p className="text-base font-semibold">
                {identical.length} queries with identical sequences
              </p>
              <p>
                {matches.length} with hits · {queries.length - matches.length}{" "}
                without hits
              </p>
              <p className="mt-2 border-t pt-2 text-xs font-medium">
                {
                  queries.filter(
                    (q) => scope(q, db).status !== "Needs reconciliation",
                  ).length
                }{" "}
                of {queries.length} reconciled ·{" "}
                {queries.filter((q) => scope(q, db).preferred).length} preferred
              </p>
            </div>
          );
        })}
      </div>
      <details className="rounded-lg border bg-card p-3">
        <summary className="cursor-pointer font-medium">
          Input list and search details · {excluded.length} not searched
        </summary>
        <div className="my-3 space-y-2 text-xs select-text [overflow-wrap:anywhere]">
          <p>
            {preview.csv} · SHA-256 {preview.csvHash}
          </p>
          {preview.databases.map((d) => (
            <p key={d.label}>
              {d.label} · {d.file} · {d.count.toLocaleString()} entries ·
              SHA-256 {d.hash}
            </p>
          ))}
          <p>
            HCP Crosswalk {project.appVersion} · {project.blastVersion} · blastp
            · E-value 10 · up to {project.limit} targets per query per database.
            Identity, bit score and E-value use the first HSP. Query coverage
            uses qcovs. Target coverage counts each residue once across all
            HSPs.
          </p>
          {preview.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </div>
        <BatchTable
          rows={preview.rows}
          rowKey={(r) => String(r.input.row)}
          columns={[
            { label: "Input ID", value: (r) => r.input.id },
            { label: "Accession", value: (r) => r.input.accession },
            { label: "Protein name", value: (r) => r.input.name },
            { label: "Resolution", value: (r) => r.reason },
            {
              label: "Searched",
              value: (r) =>
                r.candidates
                  .filter((c) => r.selected.includes(c.key))
                  .map((c) => c.database + " · " + c.accession)
                  .join(", ") || "No",
            },
            ...Object.keys(preview.rows[0].input.original).map(
              (key): Column<(typeof preview.rows)[number]> => ({
                label: "CSV · " + key,
                hidden: true,
                value: (r) => r.input.original[key],
              }),
            ),
          ]}
        />
      </details>
      <details className="rounded-lg border bg-card p-3">
        <summary className="cursor-pointer font-medium">
          Theoretical peptides · {digest.minimumLength}–{digest.maximumLength}{" "}
          aa · {digest.maximumMissedCleavages} missed cleavages · K/R{" "}
          {digest.cleaveBeforeProline ? "including" : "except"} before P ·{" "}
          {digest.countOccurrences ? "matched copies" : "distinct sequences"}
        </summary>
        <DigestControls settings={settings} change={setSettings} />
        <Button
          disabled={!!savingPair}
          onClick={() => {
            setLast(undefined);
            update(settings);
          }}
        >
          Apply and save digest settings
        </Button>{" "}
        <span className="text-xs">
          Uses saved sequences without rerunning BLAST.
        </span>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={view === "results" && !all ? "default" : "outline"}
          onClick={() => {
            setView("results");
            setFocus(undefined);
            setAll(false);
          }}
        >
          Query overview
        </Button>
        <Button
          variant={view === "results" && all && !focus ? "default" : "outline"}
          onClick={() => {
            setView("results");
            setPairFilter("all");
            setFocus(undefined);
            setAll(true);
          }}
        >
          All candidate pairs
        </Button>
        <Button
          variant={view === "reconciliation" ? "default" : "outline"}
          onClick={() => setView("reconciliation")}
        >
          Reconciliation · {unresolved} pending
        </Button>
        <Button
          variant={view === "audit" ? "default" : "outline"}
          onClick={() => setView("audit")}
        >
          Audit history ({project.reviewHistory?.length ?? 0})
        </Button>
        {view === "results" && (
          <label className="ml-auto flex items-center gap-2">
            <input
              type="checkbox"
              checked={hideSelf}
              onChange={(e) => setHideSelf(e.target.checked)}
            />{" "}
            Hide self-matches
          </label>
        )}
      </div>
      {view === "reconciliation" && (
        <ReconciliationTable
          project={project}
          scopes={scopes}
          review={openReview}
          inspect={(s, hit) => inspect({ query: s.query, hit })}
        />
      )}
      {view === "audit" && <AuditTable project={project} />}
      <div hidden={view !== "results"} className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Counts above include all retained matches. Select an accession in the
          overview to inspect its alignment or a shared count to see theoretical
          peptides. No experimental detections are used.
        </p>
        {all && (
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={zeroOnly}
                onChange={(e) => setZeroOnly(e.target.checked)}
              />
              Zero shared only
            </label>
            <label className="flex items-center gap-2">
              Analyst (optional)
              <input
                className="w-40 rounded-md border bg-card px-2 py-1"
                value={analyst}
                onChange={(e) => setAnalyst(e.target.value)}
                placeholder="Name or initials"
              />
            </label>
            <label className="flex items-center gap-2">
              Review filter
              <select
                className="rounded-lg border bg-card p-2"
                value={pairFilter}
                onChange={(e) => setPairFilter(e.target.value)}
              >
                <option value="all">All decisions</option>
                {(
                  [
                    "unreviewed",
                    "pending",
                    "accepted",
                    "distinct",
                    "rejected",
                  ] as const
                ).map((k) => (
                  <option key={k} value={k}>
                    {decisions[k]}
                  </option>
                ))}
                <option value="preferred">Preferred matches</option>
              </select>
            </label>
            <span className="text-xs" role="status">
              {savingPair
                ? "Saving review…"
                : "Decision changes save immediately and keep existing notes. Use Inspect for notes and preferred matches."}
            </span>
          </div>
        )}
        {selectedQuery && (
          <div className="flex flex-wrap items-center gap-3">
            <strong>
              {selectedQuery.protein.accession} · {selectedQuery.protein.name}
            </strong>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setExpand(!expand)}
            >
              {expand ? "Top five per database" : "Show all retained matches"}
            </Button>
          </div>
        )}
        <div hidden={all}>
          <BatchTable
            columns={overview}
            rows={queries}
            rowKey={queryKey}
            selected={last && queryKey(last.query)}
            tools={(q) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setFocus(queryKey(q));
                  setZeroOnly(false);
                  setPairFilter("all");
                  setExpand(false);
                  setAll(true);
                }}
              >
                Matches ({hits(q).length})
              </Button>
            )}
          />
        </div>
        {all && (
          <BatchTable
            key={focus ?? "all"}
            columns={columns}
            rows={choices}
            rowKey={pairKey}
            selected={last && pairKey(last)}
            tools={(p) => (
              <Button size="sm" variant="outline" onClick={() => inspect(p)}>
                Inspect
              </Button>
            )}
            orderLabel="Restore BLAST ranking"
          />
        )}
      </div>
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && canLeave()) setReviewKey(undefined);
        }}
      >
        {review && (
          <DialogContent className="max-h-[94vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-5xl">
            <DialogHeader>
              <DialogTitle>
                {review.query.protein.accession} → {review.database}
              </DialogTitle>
              <DialogDescription>
                Review all retained candidates for this query and database,
                including self-matches. Use the database decision to record or
                reopen a conclusion of no acceptable counterpart.
              </DialogDescription>
            </DialogHeader>
            <BatchReviewForm
              key={reviewKey}
              scope={review}
              guard={guard}
              save={saveReview}
              close={() => setReviewKey(undefined)}
              analyst={analyst}
              setAnalyst={setAnalyst}
            />
            {review.hits.length ? (
              <BatchTable<BatchHit>
                rows={review.hits}
                rowKey={(h) => h.target.key}
                tools={(h) => (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => inspect({ query: review.query, hit: h })}
                  >
                    Inspect
                  </Button>
                )}
                columns={[
                  { label: "Rank", value: (h) => h.rank, numeric: true },
                  { label: "Candidate", value: (h) => h.target.accession },
                  {
                    label: "Decision",
                    value: (h) =>
                      decisions[
                        review.pairs.get(h.target.key)?.decision ?? "unreviewed"
                      ],
                  },
                  {
                    label: "Preferred",
                    value: (h) => (review.preferred === h ? "Yes" : "No"),
                  },
                  { label: "Protein name", value: (h) => h.target.name },
                  {
                    label: "Identity %",
                    value: (h) => h.hsps[0].identity.toFixed(1),
                    numeric: true,
                  },
                  {
                    label: "Query %",
                    value: (h) => h.queryCoverage.toFixed(1),
                    numeric: true,
                  },
                  {
                    label: "Target %",
                    value: (h) => h.targetCoverage.toFixed(1),
                    numeric: true,
                  },
                  { label: "Shared / query", value: (h) => ratio(h) },
                  {
                    label: "Notes",
                    value: (h) => review.pairs.get(h.target.key)?.note,
                  },
                ]}
              />
            ) : (
              <p>
                No BLAST hits were retained. This alone does not establish
                absence.
              </p>
            )}
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={!!inspection}
        onOpenChange={(open) => {
          if (!open && canLeave()) setInspection(undefined);
        }}
      >
        {inspection && (
          <DialogContent className="max-h-[94vh] w-[96vw] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-[96vw]">
            <DialogHeader>
              <DialogTitle>
                {inspection.query.protein.accession} →{" "}
                {inspection.hit.target.accession}
              </DialogTitle>
              <DialogDescription>
                {matchType(inspection.query.protein, inspection.hit)} · Original
                database search
              </DialogDescription>
              <label>
                Candidate{" "}
                <select
                  className="max-w-full rounded-lg border bg-card p-2"
                  value={inspection.hit.target.key}
                  onChange={(e) => {
                    const hit = inspection.query.hits.find(
                      (h) => h.target.key === e.target.value,
                    );
                    if (hit)
                      inspect({ query: inspection.query, hit }, peptides);
                  }}
                >
                  {inspection.query.hits
                    .filter(
                      (h) =>
                        view === "reconciliation" ||
                        !hideSelf ||
                        h === inspection.hit ||
                        h.target.key !== inspection.query.protein.key,
                    )
                    .map((h) => (
                      <option key={h.target.key} value={h.target.key}>
                        {h.target.database} · #{h.rank} · {h.target.accession} ·{" "}
                        {h.target.name}
                      </option>
                    ))}
                </select>
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <strong>
                  {decisions[saved(inspection)?.decision ?? "unreviewed"]}
                  {isPreferred(inspection) ? " · Preferred" : ""}
                </strong>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    document
                      .getElementById("batch-review")
                      ?.scrollIntoView({ block: "start" })
                  }
                >
                  Jump to review
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openReview(forPair(inspection))}
                >
                  Database decision
                </Button>
              </div>
            </DialogHeader>
            <BatchInspection
              key={pairKey(inspection)}
              query={inspection.query.protein}
              hit={inspection.hit}
              limit={project.limit}
              settings={project.settings}
              peptidesFirst={peptides}
            />
            <BatchReviewForm
              key={"review-" + pairKey(inspection)}
              scope={forPair(inspection)}
              hit={inspection.hit}
              guard={guard}
              save={saveReview}
              close={() => setInspection(undefined)}
              analyst={analyst}
              setAnalyst={setAnalyst}
            />
            <Button
              variant="outline"
              onClick={() => {
                if (canLeave()) setInspection(undefined);
              }}
            >
              Close inspection
            </Button>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
