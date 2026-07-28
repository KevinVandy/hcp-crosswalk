import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Clock3,
  Cpu,
  Database,
  FileDown,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  Import,
  LoaderCircle,
  Menu,
  Plus,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { HelpLabel } from "@/components/help-tooltip";
import { DesktopUpdateButton } from "@/components/desktop-update-button";
import { ModeToggle } from "@/components/mode-toggle";
import { ProteinDashboard } from "@/components/protein-dashboard";
import { TruncatedText } from "@/components/truncated-text";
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
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { balancedSettings } from "@shared/domain";
import type {
  AnalysisSettings,
  ComparisonProject,
  StoredComparisonSummary,
} from "@shared/domain";
import type {
  AnalysisProgress,
  DesktopDiagnostics,
  WorkbookSelection,
} from "@shared/ipc";

function comparisonIdFromHash() {
  return window.location.hash.match(/^#\/comparisons\/([0-9a-f-]{36})$/i)?.[1];
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function FileChoice({
  label,
  tooltip,
  description,
  selection,
  onChoose,
}: {
  label: string;
  tooltip: string;
  description: string;
  selection?: WorkbookSelection;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChoose}
      className={cn(
        "group flex min-h-28 w-full items-center gap-4 rounded-xl border bg-card p-4 text-left transition-colors hover:bg-accent/50",
        selection && "border-primary/35 bg-primary/[0.025]",
      )}
    >
      <span
        className={cn(
          "grid size-11 shrink-0 place-items-center rounded-lg border bg-muted text-muted-foreground",
          selection && "border-primary/20 bg-primary/10 text-primary",
        )}
      >
        {selection ? (
          <Check className="size-5" />
        ) : (
          <FileSpreadsheet className="size-5" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-medium tracking-wide text-muted-foreground uppercase">
          <HelpLabel tooltip={tooltip}>{label}</HelpLabel>
        </span>
        <span className="mt-1 block truncate text-sm font-medium">
          {selection?.name ?? description}
        </span>
        <span className="mt-1 block truncate text-xs text-muted-foreground">
          {selection
            ? `${formatBytes(selection.size)} · ${selection.path}`
            : "Choose an .xlsx workbook"}
        </span>
      </span>
      <FolderOpen className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
    </button>
  );
}

function SettingSlider({
  label,
  tooltip,
  detail,
  value,
  suffix = "",
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  tooltip: string;
  detail: string;
  value: number;
  suffix?: string;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium">
            <HelpLabel tooltip={tooltip}>{label}</HelpLabel>
          </p>
          <p className="text-xs text-muted-foreground">{detail}</p>
        </div>
        <Badge variant="outline" className="font-mono tabular-nums">
          {value}
          {suffix}
        </Badge>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        onValueChange={(next) =>
          onChange(typeof next === "number" ? next : (next[0] ?? value))
        }
      />
    </div>
  );
}

function NewComparisonWorkspace({
  diagnostics,
  onCompleted,
}: {
  diagnostics?: DesktopDiagnostics;
  onCompleted: (comparisonId: string) => void;
}) {
  const [oldFile, setOldFile] = useState<WorkbookSelection>();
  const [newFile, setNewFile] = useState<WorkbookSelection>();
  const [settings, setSettings] = useState<AnalysisSettings>(balancedSettings);
  const [progress, setProgress] = useState<AnalysisProgress>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const cancelRequested = useRef(false);

  useEffect(() => window.hcpCrosswalk.onAnalysisProgress(setProgress), []);

  const choose = async (side: "old" | "new") => {
    const selected = await window.hcpCrosswalk.selectWorkbook();
    if (selected) side === "old" ? setOldFile(selected) : setNewFile(selected);
  };

  const run = async () => {
    if (!oldFile || !newFile) return;
    cancelRequested.current = false;
    setRunning(true);
    setError(undefined);
    setProgress({
      jobId: "pending",
      phase: "reading",
      percent: 1,
      message: "Starting local comparison",
    });
    try {
      const result = await window.hcpCrosswalk.analyze({
        oldPath: oldFile.path,
        newPath: newFile.path,
        settings,
      });
      toast.success("Comparison saved");
      onCompleted(result.comparisonId);
    } catch (caught) {
      if (!cancelRequested.current) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    } finally {
      setRunning(false);
      setProgress(undefined);
    }
  };

  const cancel = async () => {
    cancelRequested.current = true;
    await window.hcpCrosswalk.cancelAnalysis();
    setRunning(false);
    setProgress(undefined);
    toast.message("Comparison canceled");
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-8 py-10">
      <div className="mb-7">
        <Badge variant="secondary" className="mb-3">
          <Plus className="size-3" /> New comparison
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight">
          Crosswalk two Skyline result sets
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          Select the Old and New UniProt search workbooks. Parsing, peptide
          grouping, and protein alignment stay on this computer.
        </p>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-5">
          <CircleAlert />
          <AlertTitle>Comparison could not be completed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <FileChoice
          label="Old database search"
          tooltip="Choose the Skyline export produced by searching the raw MS data against the older FASTA database. For a controlled comparison, the raw files and search settings should match the New search; only the protein database should differ."
          description="UniProt Old Skyline results"
          selection={oldFile}
          onChoose={() => void choose("old")}
        />
        <FileChoice
          label="New database search"
          tooltip="Choose the Skyline export produced from the same raw MS data and search settings, but using the newer FASTA database. The app treats this workbook as the New side of every cross-database match."
          description="UniProt New Skyline results"
          selection={newFile}
          onChoose={() => void choose("new")}
        />
      </div>

      <Card className="mt-5">
        <CardHeader className="flex-row items-center justify-between border-b">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="size-4" />
              <HelpLabel tooltip="This profile controls which proteins survive import and how much sequence and peptide evidence is initially required for equivalence. The thresholds can be adjusted later without repeating workbook parsing or alignment.">
                Analysis profile
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Balanced defaults for sequence and observed-peptide evidence.
            </CardDescription>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSettings(balancedSettings)}
          >
            <RotateCcw /> Reset
          </Button>
        </CardHeader>
        <CardContent className="grid gap-x-10 gap-y-7 pt-1 md:grid-cols-2">
          <SettingSlider
            label="Minimum unique peptides"
            tooltip="A peptide is counted as unique-by-position using its unmodified sequence plus its start and end positions in the protein. Proteins below this count are excluded before sequence grouping and comparison, reducing weak identifications."
            detail="Filter proteins before comparison"
            value={settings.minimumPeptides}
            min={1}
            max={10}
            onChange={(minimumPeptides) =>
              setSettings({ ...settings, minimumPeptides })
            }
          />
          <SettingSlider
            label="Sequence identity"
            tooltip="The minimum percentage of aligned amino-acid positions that must match exactly. It does not measure how much of the full proteins aligned, so query and target coverage remain separate evidence."
            detail="Minimum identity for equivalence"
            value={settings.identityThreshold}
            suffix="%"
            min={50}
            max={100}
            onChange={(identityThreshold) =>
              setSettings({ ...settings, identityThreshold })
            }
          />
          <SettingSlider
            label="Query coverage"
            tooltip="“Query” is the source protein currently being evaluated. This requires the alignment to span at least this fraction of the source, preventing a short shared region from looking like a whole-protein match."
            detail="Minimum aligned source coverage"
            value={settings.queryCoverageThreshold}
            suffix="%"
            min={0}
            max={100}
            onChange={(queryCoverageThreshold) =>
              setSettings({ ...settings, queryCoverageThreshold })
            }
          />
          <SettingSlider
            label="Mappable peptides"
            tooltip="The minimum number of source peptides observed by MS that must also occur exactly in the best-match protein. This connects the sequence crosswalk to evidence that was actually detected in the sample."
            detail="Minimum observed peptide overlap"
            value={settings.minimumMappablePeptides}
            min={0}
            max={10}
            onChange={(minimumMappablePeptides) =>
              setSettings({ ...settings, minimumMappablePeptides })
            }
          />
        </CardContent>
      </Card>

      {running && progress && (
        <Card className="mt-5 border-primary/25 bg-primary/[0.025]">
          <CardContent className="flex items-center gap-4">
            <LoaderCircle className="size-5 animate-spin text-primary" />
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex justify-between gap-3 text-sm">
                <span className="truncate font-medium">{progress.message}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {progress.percent}%
                </span>
              </div>
              <Progress value={progress.percent} />
            </div>
            <Button variant="outline" size="sm" onClick={() => void cancel()}>
              <X /> Cancel
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="mt-6 flex items-center justify-between gap-5">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {diagnostics?.blast.available ? (
            <>
              <Cpu className="size-4 text-emerald-600" />
              <span>NCBI BLAST+ {diagnostics.blast.version} ready</span>
            </>
          ) : (
            <>
              <CircleAlert className="size-4 text-amber-600" />
              <span>
                BLAST+ unavailable; exploratory alignment will be used
              </span>
            </>
          )}
        </div>
        <Button
          size="lg"
          disabled={!oldFile || !newFile || running}
          onClick={() => void run()}
        >
          {running ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
          Run comparison
        </Button>
      </div>
    </div>
  );
}

export function DesktopApp() {
  const [summaries, setSummaries] = useState<StoredComparisonSummary[]>([]);
  const [diagnostics, setDiagnostics] = useState<DesktopDiagnostics>();
  const [activeId, setActiveId] = useState<string>();
  const [project, setProject] = useState<ComparisonProject>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">(
    "saved",
  );
  const [exporting, setExporting] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const refreshSummaries = useCallback(async () => {
    setSummaries(await window.hcpCrosswalk.listComparisons());
  }, []);

  const openComparison = useCallback(async (comparisonId: string) => {
    setLoading(true);
    setLoadError(undefined);
    try {
      const loaded = await window.hcpCrosswalk.loadComparison(comparisonId);
      setProject(loaded);
      setActiveId(comparisonId);
      window.location.hash = `/comparisons/${comparisonId}`;
      setSaveState("saved");
    } catch (caught) {
      setLoadError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  const newComparison = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setActiveId(undefined);
    setProject(undefined);
    setLoadError(undefined);
    window.location.hash = "/new";
  }, []);

  useEffect(() => {
    void Promise.all([
      refreshSummaries(),
      window.hcpCrosswalk.diagnostics().then(setDiagnostics),
    ]);
    const comparisonId = comparisonIdFromHash();
    if (comparisonId) void openComparison(comparisonId);
    const removeNewListener =
      window.hcpCrosswalk.onNewComparison(newComparison);
    return removeNewListener;
  }, [newComparison, openComparison, refreshSummaries]);

  const handleProjectChange = (nextProject: ComparisonProject) => {
    if (!activeId) return;
    setProject(nextProject);
    setSaveState("saving");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        await window.hcpCrosswalk.saveComparison(activeId, nextProject);
        setSaveState("saved");
        void refreshSummaries();
      } catch {
        setSaveState("error");
      }
    }, 650);
  };

  const importProject = async () => {
    try {
      const result = await window.hcpCrosswalk.importProject();
      if (result) {
        await refreshSummaries();
        await openComparison(result.comparisonId);
        toast.success("Project imported");
      }
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Import failed");
    }
  };

  const exportJson = async () => {
    if (!project) return;
    const result = await window.hcpCrosswalk.exportProjectJson(project);
    if (!result.canceled) toast.success("Project JSON exported");
  };

  const exportXlsx = async () => {
    if (!project) return;
    setExporting(true);
    try {
      const result = await window.hcpCrosswalk.exportProjectWorkbook(project);
      if (!result.canceled) toast.success("Workbook exported");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex h-full bg-background text-foreground">
      {sidebarOpen && (
        <aside
          id="comparison-sidebar"
          className="flex w-64 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground"
        >
          <div
            className={cn(
              "drag-region flex h-13 shrink-0 items-center border-b px-4",
              diagnostics?.platform === "darwin" && "pl-20",
            )}
          >
            <div className="flex items-center gap-2.5">
              <span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
                <Database className="size-4" />
              </span>
              <span className="text-sm font-semibold tracking-tight">
                HCP Crosswalk
              </span>
            </div>
          </div>
          <div className="p-3">
            <Button className="w-full justify-start" onClick={newComparison}>
              <Plus /> New comparison
            </Button>
          </div>
          <div className="px-3 pb-2 text-[10px] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            Recent comparisons
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2">
            {summaries.map((summary) => (
              <button
                type="button"
                key={summary.id}
                onClick={() => void openComparison(summary.id)}
                className={cn(
                  "mb-1 w-full rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-sidebar-accent",
                  activeId === summary.id &&
                    "bg-sidebar-accent text-sidebar-accent-foreground",
                )}
              >
                <span className="block truncate text-xs font-medium">
                  {summary.oldFileName}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                  vs {summary.newFileName}
                </span>
                <span className="mt-1.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <Clock3 className="size-3" /> {formatDate(summary.updatedAt)}{" "}
                  · {summary.counts.both} exact
                </span>
              </button>
            ))}
            {!summaries.length && (
              <p className="px-3 py-5 text-xs leading-5 text-muted-foreground">
                Saved comparisons will appear here.
              </p>
            )}
          </nav>
          <div className="border-t p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => void importProject()}
            >
              <Import /> Import project
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => void window.hcpCrosswalk.revealDataDirectory()}
            >
              <HardDrive /> Show local data
            </Button>
          </div>
        </aside>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header
          className={cn(
            "drag-region flex h-13 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4",
            diagnostics?.platform === "darwin" && !sidebarOpen && "pl-20",
          )}
        >
          <div className="flex min-w-0 items-center gap-2">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="no-drag"
                    aria-label={
                      sidebarOpen
                        ? "Hide comparisons sidebar"
                        : "Show comparisons sidebar"
                    }
                    aria-controls="comparison-sidebar"
                    aria-expanded={sidebarOpen}
                    onClick={() => setSidebarOpen((open) => !open)}
                  />
                }
              >
                <Menu />
              </TooltipTrigger>
              <TooltipContent>
                {sidebarOpen ? "Hide sidebar" : "Show sidebar"}
              </TooltipContent>
            </Tooltip>
            <div className="min-w-0">
              <TruncatedText
                text={
                  project
                    ? `${project.oldDatabase.summary.fileName} ↔ ${project.newDatabase.summary.fileName}`
                    : "Comparison workspace"
                }
                className="text-sm font-medium"
              />
              {project && (
                <p className="text-[10px] text-muted-foreground">
                  {project.rows.length.toLocaleString()} sequence groups ·{" "}
                  {project.engine.name}
                </p>
              )}
            </div>
          </div>
          <div className="no-drag flex items-center gap-2">
            <DesktopUpdateButton />
            {project && (
              <>
                <Badge variant="outline" className="hidden lg:flex">
                  {saveState === "saving" ? (
                    <LoaderCircle className="animate-spin" />
                  ) : saveState === "error" ? (
                    <CircleAlert className="text-destructive" />
                  ) : (
                    <HardDrive />
                  )}
                  {saveState === "saving"
                    ? "Saving"
                    : saveState === "error"
                      ? "Save failed"
                      : "Saved"}
                </Badge>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void exportJson()}
                >
                  <FileJson /> JSON
                </Button>
                <Button
                  size="sm"
                  disabled={exporting}
                  onClick={() => void exportXlsx()}
                >
                  {exporting ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <FileDown />
                  )}{" "}
                  Export
                </Button>
                <Separator orientation="vertical" className="mx-1 h-5" />
              </>
            )}
            <ModeToggle />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-auto bg-muted/20">
          {loading ? (
            <div className="grid h-full place-items-center">
              <div className="flex items-center gap-3 text-sm text-muted-foreground">
                <LoaderCircle className="size-5 animate-spin" /> Loading
                comparison
              </div>
            </div>
          ) : loadError ? (
            <div className="mx-auto max-w-lg p-10">
              <Alert variant="destructive">
                <CircleAlert />
                <AlertTitle>Comparison unavailable</AlertTitle>
                <AlertDescription>{loadError}</AlertDescription>
              </Alert>
              <Button className="mt-4" onClick={newComparison}>
                Start a new comparison
              </Button>
            </div>
          ) : project && activeId ? (
            <ProteinDashboard
              project={project}
              onProjectChange={handleProjectChange}
              onExportXlsx={() => void exportXlsx()}
              onExportJson={() => void exportJson()}
              onNewProject={newComparison}
              exporting={exporting}
              saveState={saveState}
              desktopShell
            />
          ) : (
            <NewComparisonWorkspace
              diagnostics={diagnostics}
              onCompleted={(comparisonId) => {
                void refreshSummaries();
                void openComparison(comparisonId);
              }}
            />
          )}
        </div>

        <footer className="flex h-7 shrink-0 items-center justify-between border-t bg-background px-3 text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <HardDrive className="size-3" /> Local-only workspace
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Cpu className="size-3" />{" "}
              {diagnostics?.blast.available ? "BLAST+ ready" : "Heuristic mode"}
            </span>
            <span>v{diagnostics?.appVersion ?? "0.1.0"}</span>
          </span>
        </footer>
      </section>
    </div>
  );
}
