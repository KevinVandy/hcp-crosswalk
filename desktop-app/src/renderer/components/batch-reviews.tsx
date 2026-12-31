import { useLayoutEffect, useState, type RefObject } from "react";
import { toast } from "sonner";
import {
  decisions,
  reviewMethod,
  pairDecisions,
  databaseDecisions,
  scopeKey,
  type Decision,
  type ReviewEvent,
  type ReviewScope,
  type ReviewChange,
} from "@shared/batch-review";
import type { BatchHit, BatchProject } from "@shared/batch";
import { BatchTable, type Column } from "./batch-table";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

export type ReviewGuard = { saving: boolean; dirty: boolean };
export type SaveReview = (change: ReviewChange) => Promise<void>;
export function auditTime(event: ReviewEvent) {
  return new Date(event.at).toLocaleString();
}
export function BatchReviewForm({
  scope,
  hit,
  guard,
  save,
  close,
  analyst,
  setAnalyst,
}: {
  scope: ReviewScope;
  hit?: BatchHit;
  guard: RefObject<ReviewGuard>;
  save: SaveReview;
  close: () => void;
  analyst: string;
  setAnalyst: (value: string) => void;
}) {
  const current = hit ? scope.pairs.get(hit.target.key) : scope.conclusion;
  const original = current?.decision ?? (hit ? "unreviewed" : "open");
  const originalPreferred = !!hit && scope.preferred === hit;
  const [decision, setDecision] = useState<Decision>(original);
  const [preferred, setPreferred] = useState(originalPreferred);
  const [note, setNote] = useState(current?.note ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const options = hit ? pairDecisions : databaseDecisions;
  const blocked = hit
    ? scope.conclusion?.decision === "none" &&
      ["pending", "accepted"].includes(decision)
    : decision === "none" && (scope.accepted.length > 0 || scope.flagged > 0);
  const dirty =
    decision !== original ||
    preferred !== originalPreferred ||
    note !== (current?.note ?? "");
  const disabled = decision === "unreviewed" || saving || blocked || !dirty;
  useLayoutEffect(() => {
    guard.current.dirty = dirty;
  }, [dirty, guard]);
  const history = scope.history.filter((e) => e.targetKey === hit?.target.key);
  function edit() {
    setError("");
  }
  async function submit(andClose: boolean) {
    if (disabled || guard.current.saving) return;
    guard.current.saving = true;
    setSaving(true);
    setError("");
    try {
      await save({
        row: scope.query.row,
        queryKey: scope.query.protein.key,
        database: scope.database,
        targetKey: hit?.target.key,
        decision,
        preferred,
        note,
        analyst,
      });
      guard.current.dirty = false;
      toast.success("Review saved");
      if (andClose) close();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      guard.current.saving = false;
      setSaving(false);
    }
  }
  return (
    <section
      id="batch-review"
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {hit ? "Analyst review" : "Database decision"} · {scope.database}
        </h3>
        <span className="text-xs">
          {current ? "Last saved " + auditTime(current) : "No saved review"}
          {current?.analyst && " by " + current.analyst}
        </span>
      </div>
      <div className="grid gap-3 md:grid-cols-[1fr_1fr_1.5fr]">
        <label className="space-y-1 text-xs font-medium">
          Decision
          <select
            className="block h-9 w-full rounded-lg border bg-background px-2 text-sm"
            value={decision}
            disabled={saving}
            onChange={(e) => {
              edit();
              const next = e.target.value as Decision;
              setDecision(next);
              if (next !== "accepted") setPreferred(false);
            }}
          >
            {hit && (
              <option value="unreviewed" disabled>
                Choose a decision
              </option>
            )}
            {Object.entries(options).map(([key, text]) => (
              <option key={key} value={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Analyst (optional)
          <Input
            value={analyst}
            placeholder="Name or initials"
            disabled={saving}
            onChange={(e) => {
              edit();
              setAnalyst(e.target.value);
            }}
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          Audit notes
          <Textarea
            placeholder="Record the rationale or follow-up"
            disabled={saving}
            value={note}
            onChange={(e) => {
              edit();
              setNote(e.target.value);
            }}
          />
        </label>
      </div>
      {hit && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={preferred}
            disabled={saving || decision !== "accepted"}
            onChange={(e) => {
              edit();
              setPreferred(e.target.checked);
            }}
          />
          Preferred match for {scope.database}
          {preferred && !originalPreferred && scope.preferred && (
            <span className="text-xs">
              Replaces {scope.preferred.target.accession} as preferred. Its
              acceptance stays in place.
            </span>
          )}
        </label>
      )}
      {blocked && (
        <p className="text-sm text-destructive">
          {hit
            ? "Reopen the database decision in Reconciliation before accepting or flagging this match."
            : "Change all accepted or explicitly flagged pairs before choosing no acceptable counterpart."}
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={disabled}
          onClick={() => void submit(false)}
          variant="outline"
        >
          {saving ? "Saving…" : "Save review"}
        </Button>
        <Button disabled={disabled} onClick={() => void submit(true)}>
          Save review and close
        </Button>
        <span className="text-xs text-muted-foreground">
          {scope.accepted.length} accepted ·{" "}
          {scope.preferred?.target.accession ?? "No preferred match"} ·{" "}
          {scope.status}
        </span>
      </div>
      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">
            Audit history ({history.length})
          </summary>
          <div className="max-h-60 overflow-auto select-text">
            {history
              .slice()
              .reverse()
              .map((e) => (
                <div className="space-y-1 border-t py-2 text-xs" key={e.number}>
                  <strong>
                    #{e.number} · {auditTime(e)} ·{" "}
                    {e.analyst || "Analyst unspecified"}
                  </strong>
                  <p>
                    {decisions[e.previous]} → {decisions[e.decision]} ·
                    Preferred {e.preferredBefore ?? "—"} →{" "}
                    {e.preferredAfter ?? "—"}
                  </p>
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {e.note || "No notes"}
                  </p>
                </div>
              ))}
          </div>
        </details>
      )}
    </section>
  );
}

export function AuditTable({ project }: { project: BatchProject }) {
  const columns: Column<ReviewEvent>[] = [
    { label: "Event", numeric: true, value: (e) => e.number },
    {
      label: "Saved (local)",
      value: (e) => e.at,
      render: (e) => auditTime(e),
      copyValue: (e) => auditTime(e),
    },
    { label: "Analyst", value: (e) => e.analyst },
    { label: "Entered via", value: (e) => reviewMethod(e) },
    { label: "Input ID", value: (e) => e.inputId },
    { label: "Query", value: (e) => e.query },
    { label: "Database", value: (e) => e.database },
    { label: "Candidate", value: (e) => e.target ?? "Database decision" },
    { label: "Previous decision", value: (e) => decisions[e.previous] },
    { label: "Saved decision", value: (e) => decisions[e.decision] },
    { label: "Audit notes", value: (e) => e.note },
    { label: "Previous notes", value: (e) => e.previousNote },
    { label: "Previous preferred", value: (e) => e.preferredBefore },
    { label: "Preferred after", value: (e) => e.preferredAfter },
    { label: "Initial assessment", value: (e) => e.assessment },
    { label: "BLAST rank", numeric: true, value: (e) => e.rank },
    {
      label: "Shared / query",
      value: (e) =>
        e.shared === undefined ? undefined : e.shared + " / " + e.queryTotal,
    },
    { label: "Target peptides", numeric: true, value: (e) => e.targetTotal },
    {
      label: "Digest at review",
      value: (e) =>
        e.settings.minimumLength +
        "–" +
        e.settings.maximumLength +
        " aa · " +
        e.settings.maximumMissedCleavages +
        " missed · K/R " +
        (e.settings.cleaveBeforeProline ? "including" : "except") +
        " before P · " +
        (e.settings.countOccurrences ? "copies" : "distinct"),
    },
    { label: "Saved (UTC)", value: (e) => e.at },
    { label: "Query source", value: (e) => e.source },
    { label: "Input row", value: (e) => e.row + 1, numeric: true },
    { label: "Version", value: (e) => e.version },
  ];
  return (
    <div className="space-y-3">
      <p>
        Newest saves first. Each row records the decision, notes, preferred
        match and digest settings at that time.
      </p>
      <BatchTable
        rows={(project.reviewHistory ?? []).slice().reverse()}
        columns={columns}
        rowKey={(e) => String(e.number)}
        orderLabel="Newest first"
      />
    </div>
  );
}

export function ReconciliationTable({
  project,
  scopes,
  review,
  inspect,
}: {
  project: BatchProject;
  scopes: ReviewScope[];
  review: (s: ReviewScope) => void;
  inspect: (s: ReviewScope, h: BatchHit) => void;
}) {
  const [filter, setFilter] = useState("All");
  const [database, setDatabase] = useState("");
  const columns: Column<ReviewScope>[] = [
    {
      label: "Input ID",
      value: (s) => project.preview.rows[s.query.row].input.id,
    },
    { label: "Query", value: (s) => s.query.protein.accession },
    { label: "Database", value: (s) => s.database },
    { label: "Reconciliation", value: (s) => s.status },
    {
      label: "BLAST rank 1",
      value: (s) => s.hits[0]?.target.accession ?? "No hit",
    },
    {
      label: "Preferred match",
      value: (s) => s.preferred?.target.accession,
      render: (s) =>
        s.preferred ? (
          <Button
            size="sm"
            variant="link"
            onClick={() => inspect(s, s.preferred!)}
          >
            {s.preferred.target.accession}
          </Button>
        ) : (
          "—"
        ),
    },
    {
      label: "Accepted matches",
      value: (s) => s.accepted.map((h) => h.target.accession).join(", "),
    },
    { label: "Pairs reviewed", value: (s) => s.pairs.size, numeric: true },
    { label: "Flagged", value: (s) => s.flagged, numeric: true },
    { label: "Candidates", value: (s) => s.hits.length, numeric: true },
    { label: "Database notes", value: (s) => s.conclusion?.note },
    { label: "Query source", value: (s) => s.query.protein.database },
    { label: "Protein name", value: (s) => s.query.protein.name },
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm">
        One row per query and database, including searches with no hits. A query
        is reconciled here when it has an accepted equivalent and no explicitly
        flagged matches, or you record no acceptable counterpart. Unreviewed
        alternatives remain available.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Database{" "}
          <select
            className="rounded-lg border bg-card p-2"
            value={database}
            onChange={(e) => setDatabase(e.target.value)}
          >
            <option value="">All databases</option>
            {project.preview.databases.map((d) => (
              <option key={d.label}>{d.label}</option>
            ))}
          </select>
        </label>
        {[
          "All",
          "Needs reconciliation",
          "Accepted",
          "No acceptable counterpart",
        ].map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? "default" : "outline"}
            onClick={() => setFilter(f)}
          >
            {f} (
            {
              scopes.filter(
                (s) =>
                  (!database || s.database === database) &&
                  (f === "All" || s.status === f),
              ).length
            }
            )
          </Button>
        ))}
      </div>
      <BatchTable
        columns={columns}
        rows={scopes.filter(
          (s) =>
            (filter === "All" || s.status === filter) &&
            (!database || s.database === database),
        )}
        rowKey={(s) => scopeKey(s.query, s.database)}
        tools={(s) => (
          <Button size="sm" variant="outline" onClick={() => review(s)}>
            Review
          </Button>
        )}
      />
    </div>
  );
}
