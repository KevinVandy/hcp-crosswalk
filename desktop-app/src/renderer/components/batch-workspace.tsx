import { useEffect, useState, useRef } from "react";
import { toast } from "sonner";
import { FileUp, LoaderCircle } from "lucide-react";
import { suggestDatabaseLabel } from "@shared/database-labels";
import { similarDefaults } from "@shared/fasta-results";
import type { WorkbookSelection } from "@shared/ipc";
import type {
  BatchPreview,
  BatchProject,
  BatchRequest,
  Resolution,
} from "@shared/batch";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { DigestControls } from "./fasta-results-table";
import { BatchTable } from "./batch-table";
import { BatchResults } from "./batch-results";

function ReviewInputs({
  preview,
  select,
}: {
  preview: BatchPreview;
  select: (row: number, keys: string[]) => void;
}) {
  const [only, setOnly] = useState(false);
  const [opened, setOpened] = useState<number>();
  const row = opened === undefined ? undefined : preview.rows[opened];
  const missing = preview.rows.filter((r) => !r.selected.length);
  const set = (r: Resolution, keys: string[]) => select(r.input.row, keys);
  return (
    <div className="space-y-3">
      <h2 className="text-lg font-semibold">Review input sequences</h2>
      <p>
        {preview.rows.length} rows · {preview.rows.length - missing.length}{" "}
        ready · {missing.length} not selected ·{" "}
        {preview.rows.reduce((n, r) => n + r.selected.length, 0)} query proteins
      </p>
      {preview.warnings.length > 0 && (
        <details className="rounded-lg border p-2">
          <summary>FASTA warnings ({preview.warnings.length})</summary>
          {preview.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
        </details>
      )}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={only}
          onChange={(e) => setOnly(e.target.checked)}
        />{" "}
        Show only unselected rows
      </label>
      {row && (
        <section className="space-y-2 rounded-lg border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="mr-auto">
              Input {row.input.id} ·{" "}
              {row.input.accession || row.input.name || row.input.gene} ·{" "}
              {row.selected.length} selected
            </strong>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                set(
                  row,
                  row.candidates.map((c) => c.key),
                )
              }
            >
              Select all
            </Button>
            <Button size="sm" variant="outline" onClick={() => set(row, [])}>
              Clear
            </Button>
            <Button size="sm" onClick={() => setOpened(undefined)}>
              Done
            </Button>
          </div>
          <div className="max-h-64 overflow-auto">
            {row.candidates.map((c) => (
              <label
                key={c.key}
                className="flex items-start gap-3 border-t py-2"
              >
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={row.selected.includes(c.key)}
                  onChange={(e) =>
                    set(
                      row,
                      e.target.checked
                        ? [...row.selected, c.key]
                        : row.selected.filter((k) => k !== c.key),
                    )
                  }
                />
                <span>
                  <b>
                    {c.database} · {c.accession} · {c.length} aa
                  </b>
                  <span className="block text-xs select-text">{c.header}</span>
                </span>
              </label>
            ))}
          </div>
        </section>
      )}
      <BatchTable
        rows={only ? missing : preview.rows}
        rowKey={(r) => String(r.input.row)}
        columns={[
          { label: "Input ID", value: (r) => r.input.id },
          { label: "Accession", value: (r) => r.input.accession },
          {
            label: "Input name",
            value: (r) => r.input.name,
            hidden: !preview.rows.some((r) => r.input.name),
          },
          { label: "Resolution", value: (r) => r.reason },
          {
            label: "Options",
            numeric: true,
            value: (r) => r.candidates.length,
          },
          {
            label: "Selected queries",
            value: (r) =>
              r.candidates
                .filter((c) => r.selected.includes(c.key))
                .map((c) => c.database + " · " + c.accession)
                .join(", ") || "Not selected",
          },
          {
            label: "Protein name",
            value: (r) =>
              r.candidates.find((c) => r.selected.includes(c.key))?.name,
          },
        ]}
        tools={(r) =>
          r.candidates.length ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOpened(r.input.row)}
            >
              Choose
            </Button>
          ) : (
            <span className="text-muted-foreground">No sequence</span>
          )
        }
      />
    </div>
  );
}
export function BatchWorkspace({
  id,
  onSaved,
}: {
  id?: string;
  onSaved: (id: string) => void;
}) {
  const [files, setFiles] = useState<(WorkbookSelection | undefined)[]>([]);
  const [labels, setLabels] = useState(["Database A", "Database B"]);
  const [title, setTitle] = useState("");
  const [limit, setLimit] = useState("25");
  const [settings, setSettings] = useState(similarDefaults);
  const [preview, setPreview] = useState<BatchPreview>();
  const [ack, setAck] = useState(false);
  const [project, setProject] = useState<BatchProject>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const live = useRef(true);
  const running = useRef(false);
  async function run(request: Exclude<BatchRequest, { action: "review" }>) {
    running.current = true;
    setBusy("Preparing comparison…");
    setError("");
    try {
      const result = await window.hcpCrosswalk.batch(request);
      if (!live.current) return;
      if ("queries" in result) {
        setProject(result);
        if (request.action === "run") onSaved(result.id);
      } else {
        setPreview(result);
        setAck(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      running.current = false;
      setBusy("");
    }
  }
  useEffect(() => {
    live.current = true;
    const stop = window.hcpCrosswalk.onBatchProgress(setBusy);
    const timer = setTimeout(() => {
      if (id) void run({ action: "load", id });
    }, 0);
    return () => {
      live.current = false;
      if (running.current) void window.hcpCrosswalk.cancelBatch();
      clearTimeout(timer);
      stop();
    };
  }, []);
  const choose = async (index: number) => {
    const file = await window.hcpCrosswalk.selectInputFile(
      index === 0 ? "protein-list" : "fasta",
    );
    if (!file) return;
    const next = [...files];
    next[index] = file;
    setFiles(next);
    if (index === 0 && !title) setTitle(file.name.replace(/\.csv$/i, ""));
    if (index > 0)
      setLabels(
        labels.map((v, i) =>
          i === index - 1 ? suggestDatabaseLabel(file.name, v) : v,
        ),
      );
  };
  const setup = {
    csv: files[0]?.path ?? "",
    sources: labels.flatMap((label, i) =>
      files[i + 1] ? [{ label, path: files[i + 1]!.path }] : [],
    ),
  };
  const unselected =
    preview?.rows.filter((r) => !r.selected.length).length ?? 0;
  return (
    <div className="mx-auto min-w-0 space-y-4 p-4 text-sm lg:p-6">
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive p-3 text-destructive"
        >
          {error}
        </p>
      )}
      {busy && (
        <div
          className="sticky top-0 z-20 flex items-center gap-3 rounded-lg border bg-card p-4 shadow-sm"
          role="status"
        >
          <LoaderCircle className="size-4 animate-spin" />
          <span className="mr-auto">{busy}</span>
          {!project && (
            <Button
              variant="outline"
              onClick={() => void window.hcpCrosswalk.cancelBatch()}
            >
              Cancel
            </Button>
          )}
        </div>
      )}
      {project ? (
        <div inert={!!busy}>
          <BatchResults
            project={project}
            exportReport={async () => {
              if (running.current) return;
              running.current = true;
              setError("");
              setBusy("Exporting saved theoretical comparison…");
              try {
                const result = await window.hcpCrosswalk.exportBatchReport(
                  project.id,
                  project.title,
                  project.reviewHistory?.length ?? 0,
                );
                if (!result.canceled)
                  toast.success("Theoretical report saved", {
                    description: result.path,
                  });
              } catch (e) {
                const message = e instanceof Error ? e.message : String(e);
                setError(message);
                toast.error("Could not export the report", {
                  description: message,
                });
              } finally {
                running.current = false;
                setBusy("");
              }
            }}
            saveReview={async (change) => {
              const event = await window.hcpCrosswalk.saveBatchReview({
                action: "review",
                id: project.id,
                revision: project.reviewHistory?.length ?? 0,
                change,
              });
              setProject({
                ...project,
                reviewHistory: [...(project.reviewHistory ?? []), event],
              });
            }}
            update={(settings) =>
              void run({ action: "digest", id: project.id, settings })
            }
          />
        </div>
      ) : (
        !id && (
          <fieldset
            disabled={!!busy}
            className="mx-auto min-w-0 max-w-6xl space-y-5"
          >
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                New theoretical comparison
              </h1>
              <p className="mt-2 text-muted-foreground">
                Search a list of proteins against one or two complete FASTA
                databases. No LC-MS input is required.
              </p>
            </div>
            {!preview ? (
              <section className="space-y-5 rounded-xl border bg-card p-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-2 font-semibold">
                    Project name
                    <Input
                      placeholder="Use the CSV filename"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>
                  <label className="space-y-2 font-semibold">
                    Maximum hits per query per database (1–100)
                    <Input
                      type="number"
                      min={1}
                      max={100}
                      value={limit}
                      onChange={(e) => setLimit(e.target.value)}
                    />
                  </label>
                </div>
                <div className="grid gap-3 lg:grid-cols-3">
                  {[
                    "Protein list CSV",
                    "Database A FASTA",
                    "Database B FASTA (optional)",
                  ].map((name, i) => (
                    <div
                      key={name}
                      className="min-w-0 space-y-3 rounded-xl border bg-muted/20 p-3"
                    >
                      <button
                        type="button"
                        className="w-full cursor-pointer space-y-2 text-left hover:text-primary"
                        onClick={() => void choose(i)}
                      >
                        <strong className="flex items-center gap-2">
                          <FileUp className="size-4" />
                          {name}
                        </strong>
                        <span className="block text-xs [overflow-wrap:anywhere]">
                          {files[i]?.name ?? "Choose file…"}
                        </span>
                      </button>
                      {i > 0 && (
                        <label className="block text-xs">
                          Database {i === 1 ? "A" : "B"} nickname
                          <Input
                            className="mt-1"
                            maxLength={32}
                            value={labels[i - 1]}
                            onChange={(e) =>
                              setLabels(
                                labels.map((v, j) =>
                                  j === i - 1 ? e.target.value : v,
                                ),
                              )
                            }
                          />
                        </label>
                      )}
                      {i === 2 && files[2] && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setFiles(files.slice(0, 2))}
                        >
                          Remove B
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="space-y-1 text-sm leading-6">
                  <b>CSV columns</b>
                  <p>
                    Use Protein Accession or Protein Name. Optional columns
                    include Input ID, Gene Name, Source Database, Category,
                    Notes and Protein Sequence.
                  </p>
                  <p className="text-muted-foreground">
                    An explicit sequence takes priority. Accession searches are
                    exact. Name searches find phrases and let you choose one or
                    more records. Use A, B or a database nickname to specify a
                    source.
                  </p>
                </div>
                <DigestControls settings={settings} change={setSettings} />
                <Button
                  disabled={
                    !files[0] ||
                    !files[1] ||
                    !Number.isInteger(+limit) ||
                    +limit < 1 ||
                    +limit > 100
                  }
                  onClick={() => void run({ action: "preview", setup })}
                >
                  Review input sequences
                </Button>
              </section>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="outline"
                    onClick={() => setPreview(undefined)}
                  >
                    Edit setup
                  </Button>
                  {preview.databases.map((db) => (
                    <span key={db.label}>
                      {db.label} · {db.count.toLocaleString()} entries
                    </span>
                  ))}
                </div>
                <ReviewInputs
                  preview={preview}
                  select={(row, selected) => {
                    setPreview({
                      ...preview,
                      rows: preview.rows.map((r, i) =>
                        i === row ? { ...r, selected } : r,
                      ),
                    });
                    setAck(false);
                  }}
                />
                {unselected > 0 && (
                  <label className="flex items-center gap-2 rounded-lg border bg-card p-3">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    Keep {unselected} unselected input rows in the project
                    without searching them.
                  </label>
                )}
                <Button
                  disabled={
                    unselected === preview.rows.length || (!!unselected && !ack)
                  }
                  onClick={() =>
                    void run({
                      action: "run",
                      setup,
                      hashes: [
                        preview.csvHash,
                        ...preview.databases.map((d) => d.hash),
                      ],
                      selections: preview.rows.map((r) => r.selected),
                      limit: +limit,
                      settings,
                      title,
                    })
                  }
                >
                  Run batch BLAST
                </Button>
              </>
            )}
          </fieldset>
        )
      )}
    </div>
  );
}
