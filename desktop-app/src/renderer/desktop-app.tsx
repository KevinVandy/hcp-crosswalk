import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Clock3,
  Cpu,
  Database,
  Dna,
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
import { DisplaySettings } from "@/components/display-settings";
import { ModeToggle } from "@/components/mode-toggle";
import { ProteinDashboard } from "@/components/protein-dashboard";
import { FastaExplorer } from "@/components/fasta-explorer";
import { BatchWorkspace } from "@/components/batch-workspace";
import type { BatchSummary } from "@shared/batch";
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
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { adaptLegacyProject } from "@/lib/legacy-project";
import { balancedSettings } from "@shared/domain";
import type {
  AnalysisSettings,
  ComparisonProject,
  InputSourceFormat,
  NormalizationPreview,
  NormalizationReviewCategory,
  NormalizationReviewDecision,
  NormalizationReviewDisposition,
  NormalizationSettings,
  PairDisposition,
  ExclusionRequest,
  StoredComparisonSummary,
} from "@shared/domain";
import type { LegacyComparisonProject } from "@shared/domain-v1";
import type {
  AnalysisProgress,
  DesktopDiagnostics,
  TableExportFormat,
  WorkbookSelection,
} from "@shared/ipc";
import {
  cleanDatabaseLabel,
  newComparisonDatabaseLabels,
  projectDatabaseLabels,
  suggestDatabaseLabel,
} from "@shared/database-labels";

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
  emptyHint = "Choose an .xlsx workbook",
}: {
  label: string;
  tooltip: string;
  description: string;
  selection?: WorkbookSelection;
  onChoose: () => void;
  emptyHint?: string;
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
            : emptyHint}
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

const defaultNormalizationSettings: NormalizationSettings = {
  confidenceThreshold: 95,
  minimumPeptideLength: 6,
  confidenceInclusive: true,
  intensityAggregation: "maximum",
  upstreamFiltered: false,
  upstreamFilteringNote: "",
  skylineLibraryProbabilityEnabled: false,
  skylineLibraryProbabilityOperator: "less-than-or-equal",
  skylineLibraryProbabilityThreshold: 0.01,
  skylineLibraryScore1Enabled: false,
  skylineLibraryScore1Operator: "greater-than-or-equal",
  skylineLibraryScore1Threshold: 1,
};

const normalizationCategoryLabels: Record<NormalizationReviewCategory, string> =
  {
    "reverse-decoy": "Reverse decoy",
    "other-decoy": "Other decoy",
    "common-contaminant": "Common contaminant",
    "digestion-enzyme": "Digestion enzyme",
    "product-related": "Product-related protein",
    "quantitation-standard": "Quantitation standard",
    "accession-resolution": "Accession-resolution issue",
    "other-non-hcp": "Other non-HCP protein",
    unknown: "Unknown",
  };

const normalizationDispositionLabels: Record<
  NormalizationReviewDisposition,
  string
> = {
  "exclude-evidence": "Exclude this evidence",
  "keep-cho-only": "Keep only clean-FASTA CHO assignments",
  "exclude-cho-proteins": "Exclude the listed CHO proteins",
  "retain-quantitation-standard": "Retain separately as quantitation standard",
};

function NewComparisonWorkspace({
  diagnostics,
  onCompleted,
}: {
  diagnostics?: DesktopDiagnostics;
  onCompleted: (comparisonId: string) => void;
}) {
  const [inputFormat, setInputFormat] =
    useState<InputSourceFormat>("skyline-csv");
  const [oldFile, setOldFile] = useState<WorkbookSelection>();
  const [newFile, setNewFile] = useState<WorkbookSelection>();
  const [oldFasta, setOldFasta] = useState<WorkbookSelection>();
  const [newFasta, setNewFasta] = useState<WorkbookSelection>();
  const [databaseLabels, setDatabaseLabels] = useState<{
    old: string;
    new: string;
  }>({ ...newComparisonDatabaseLabels });
  const [databaseLabelEdited, setDatabaseLabelEdited] = useState({
    old: false,
    new: false,
  });
  const [normalizationSettings, setNormalizationSettings] =
    useState<NormalizationSettings>(defaultNormalizationSettings);
  const [normalizationPreview, setNormalizationPreview] =
    useState<NormalizationPreview>();
  const [normalizationDecisions, setNormalizationDecisions] = useState<
    Record<string, NormalizationReviewDecision>
  >({});
  const [settings, setSettings] = useState<AnalysisSettings>(balancedSettings);
  const [progress, setProgress] = useState<AnalysisProgress>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string>();
  const cancelRequested = useRef(false);
  const normalizedImport = inputFormat !== "skyline";
  const sourceLabel =
    inputFormat === "proteinpilot"
      ? "ProteinPilot"
      : inputFormat === "skyline-csv"
        ? "Skyline CSV"
        : "Skyline workbook";

  useEffect(() => window.hcpCrosswalk.onAnalysisProgress(setProgress), []);

  const invalidatePreview = () => {
    setNormalizationPreview(undefined);
    setNormalizationDecisions({});
  };

  const choose = async (
    side: "old" | "new",
    kind: "results" | "fasta" = "results",
  ) => {
    const selected = await window.hcpCrosswalk.selectInputFile(
      kind === "fasta" ? "fasta" : inputFormat,
    );
    if (!selected) return;
    if (kind === "fasta")
      side === "old" ? setOldFasta(selected) : setNewFasta(selected);
    else side === "old" ? setOldFile(selected) : setNewFile(selected);
    if (!databaseLabelEdited[side]) {
      setDatabaseLabels((current) => ({
        ...current,
        [side]: suggestDatabaseLabel(
          selected.name,
          side === "old" ? "Database A" : "Database B",
        ),
      }));
    }
    invalidatePreview();
  };

  const changeInputFormat = (format: InputSourceFormat) => {
    setInputFormat(format);
    setNormalizationSettings((current) => ({
      ...current,
      intensityAggregation: format === "skyline-csv" ? "maximum" : "mean",
    }));
    setOldFile(undefined);
    setNewFile(undefined);
    setOldFasta(undefined);
    setNewFasta(undefined);
    setDatabaseLabels({ ...newComparisonDatabaseLabels });
    setDatabaseLabelEdited({ old: false, new: false });
    invalidatePreview();
  };

  const updateNormalizationSettings = (
    update: Partial<NormalizationSettings>,
  ) => {
    setNormalizationSettings((current) => ({ ...current, ...update }));
    invalidatePreview();
  };

  const previewNormalization = async () => {
    if (!oldFile || !newFile || !oldFasta || !newFasta) return;
    if (
      normalizationSettings.upstreamFiltered &&
      !normalizationSettings.upstreamFilteringNote.trim()
    ) {
      setError(
        "Describe the upstream filtering before reviewing normalization.",
      );
      return;
    }
    setRunning(true);
    setError(undefined);
    setProgress({
      jobId: "pending",
      phase: "normalizing",
      percent: 1,
      message: "Starting normalization preview",
    });
    try {
      const preview = await window.hcpCrosswalk.previewNormalization({
        inputFormat:
          inputFormat === "skyline-csv" ? "skyline-csv" : "proteinpilot",
        oldPath: oldFile.path,
        newPath: newFile.path,
        oldFastaPath: oldFasta.path,
        newFastaPath: newFasta.path,
        settings: normalizationSettings,
        databaseLabels: {
          old: cleanDatabaseLabel(databaseLabels.old, "Database A"),
          new: cleanDatabaseLabel(databaseLabels.new, "Database B"),
        },
      });
      setNormalizationPreview(preview);
      setNormalizationDecisions({});
      toast.success("Normalization preview ready");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setRunning(false);
      setProgress(undefined);
    }
  };

  const confirmSuggestedDecisions = () => {
    if (!normalizationPreview) return;
    setNormalizationDecisions((current) =>
      Object.fromEntries(
        normalizationPreview.reviewItems.map((item) => [
          item.id,
          current[item.id] ?? {
            itemId: item.id,
            category: item.suggestedCategory,
            disposition: item.suggestedDisposition,
            note: "Confirmed during import normalization.",
          },
        ]),
      ),
    );
  };

  const updateDecision = (
    itemId: string,
    update: Partial<NormalizationReviewDecision>,
  ) => {
    const item = normalizationPreview?.reviewItems.find(
      (candidate) => candidate.id === itemId,
    );
    if (!item) return;
    setNormalizationDecisions((current) => ({
      ...current,
      [itemId]: {
        itemId,
        category: current[itemId]?.category ?? item.suggestedCategory,
        disposition: current[itemId]?.disposition ?? item.suggestedDisposition,
        note: current[itemId]?.note ?? "",
        ...update,
      },
    }));
  };

  const run = async () => {
    if (!oldFile || !newFile) return;
    if (
      normalizedImport &&
      (!oldFasta ||
        !newFasta ||
        !normalizationPreview ||
        Object.keys(normalizationDecisions).length !==
          normalizationPreview.reviewItems.length)
    ) {
      setError(
        `Review the ${sourceLabel} normalization and confirm every flagged item before running the comparison.`,
      );
      return;
    }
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
        inputFormat,
        databaseLabels: {
          old: cleanDatabaseLabel(databaseLabels.old, "Database A"),
          new: cleanDatabaseLabel(databaseLabels.new, "Database B"),
        },
        ...(normalizedImport
          ? {
              oldFastaPath: oldFasta!.path,
              newFastaPath: newFasta!.path,
              normalizationSettings,
              normalizationDecisions: Object.values(normalizationDecisions),
            }
          : {}),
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
          Crosswalk two proteomic search results
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          Name and normalize two search databases, then compare the resulting
          protein evidence. All files and processing stay on this computer.
        </p>
      </div>

      {error && (
        <Alert variant="destructive" className="mb-5">
          <CircleAlert />
          <AlertTitle>Comparison could not be completed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card className="mb-5">
        <CardHeader>
          <CardTitle>Input format</CardTitle>
          <CardDescription>
            Each search-engine adapter produces the same internal HCP evidence
            model.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Button
            type="button"
            variant={inputFormat === "skyline-csv" ? "default" : "outline"}
            onClick={() => changeInputFormat("skyline-csv")}
          >
            Skyline CSV + FASTA
          </Button>
          <Button
            type="button"
            variant={inputFormat === "proteinpilot" ? "default" : "outline"}
            onClick={() => changeInputFormat("proteinpilot")}
          >
            ProteinPilot Peptide Summary
          </Button>
          <Button
            type="button"
            variant={inputFormat === "skyline" ? "default" : "outline"}
            onClick={() => changeInputFormat("skyline")}
          >
            Skyline workbook (legacy)
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <FileChoice
          label={`${databaseLabels.old || "Database A"} search results`}
          tooltip={`Choose the ${sourceLabel} result for Database A. Database A is the left/reference side of the comparison; it does not have to be older.`}
          description={
            inputFormat === "skyline"
              ? "Database A legacy Skyline results"
              : inputFormat === "skyline-csv"
                ? "Database A Skyline .csv results"
                : "Database A ProteinPilot .txt results"
          }
          selection={oldFile}
          onChoose={() => void choose("old")}
          emptyHint={
            inputFormat === "skyline"
              ? "Choose an .xlsx workbook"
              : inputFormat === "skyline-csv"
                ? "Choose a .csv file"
                : "Choose a tab-delimited .txt file"
          }
        />
        <FileChoice
          label={`${databaseLabels.new || "Database B"} search results`}
          tooltip={`Choose the ${sourceLabel} result for Database B. Database B is the right/comparison side; it does not have to be newer.`}
          description={
            inputFormat === "skyline"
              ? "Database B legacy Skyline results"
              : inputFormat === "skyline-csv"
                ? "Database B Skyline .csv results"
                : "Database B ProteinPilot .txt results"
          }
          selection={newFile}
          onChoose={() => void choose("new")}
          emptyHint={
            inputFormat === "skyline"
              ? "Choose an .xlsx workbook"
              : inputFormat === "skyline-csv"
                ? "Choose a .csv file"
                : "Choose a tab-delimited .txt file"
          }
        />
        {normalizedImport && (
          <>
            <FileChoice
              label={`${databaseLabels.old || "Database A"} clean FASTA`}
              tooltip="This FASTA defines the authoritative protein scope for Database A. For a CHO HCP project, use a clean CHO FASTA without decoys, contaminants, enzymes, or product sequences."
              description="Database A UniProt, NCBI, or other supported FASTA"
              selection={oldFasta}
              onChoose={() => void choose("old", "fasta")}
              emptyHint="Choose a .fasta, .fa, or .faa file"
            />
            <FileChoice
              label={`${databaseLabels.new || "Database B"} clean FASTA`}
              tooltip="This FASTA defines the authoritative protein scope for Database B. For a CHO HCP project, use a clean CHO FASTA without decoys, contaminants, enzymes, or product sequences."
              description="Database B UniProt, NCBI, or other supported FASTA"
              selection={newFasta}
              onChoose={() => void choose("new", "fasta")}
              emptyHint="Choose a .fasta, .fa, or .faa file"
            />
          </>
        )}
      </div>

      <Card className="mt-5">
        <CardHeader>
          <CardTitle>Database display names</CardTitle>
          <CardDescription>
            These names appear throughout the project, alignment displays, and
            reports. File selections suggest concise names, or enter your own
            for comparisons such as UniProt New vs NCBI New or NCBI CHO vs NCBI
            Mouse. Database A and Database B remain stable internal roles.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1.5 text-xs font-medium">
            Database A display name
            <Input
              aria-label="Database A display name"
              value={databaseLabels.old}
              maxLength={32}
              onChange={(event) => {
                setDatabaseLabelEdited((current) => ({
                  ...current,
                  old: true,
                }));
                setDatabaseLabels((current) => ({
                  ...current,
                  old: event.target.value,
                }));
              }}
            />
            <span className="block font-normal text-muted-foreground">
              Left/reference side; not necessarily older
            </span>
          </label>
          <label className="space-y-1.5 text-xs font-medium">
            Database B display name
            <Input
              aria-label="Database B display name"
              value={databaseLabels.new}
              maxLength={32}
              onChange={(event) => {
                setDatabaseLabelEdited((current) => ({
                  ...current,
                  new: true,
                }));
                setDatabaseLabels((current) => ({
                  ...current,
                  new: event.target.value,
                }));
              }}
            />
            <span className="block font-normal text-muted-foreground">
              Right/comparison side; not necessarily newer
            </span>
          </label>
          <div className="flex flex-wrap items-center gap-2 md:col-span-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!oldFile && !newFile && !oldFasta && !newFasta}
              onClick={() => {
                setDatabaseLabels({
                  old: suggestDatabaseLabel(
                    oldFasta?.name ?? oldFile?.name ?? "",
                    "Database A",
                  ),
                  new: suggestDatabaseLabel(
                    newFasta?.name ?? newFile?.name ?? "",
                    "Database B",
                  ),
                });
                setDatabaseLabelEdited({ old: false, new: false });
              }}
            >
              <Database /> Use filename suggestions
            </Button>
            <span className="text-xs text-muted-foreground">
              You can revise these names later without changing results.
            </span>
          </div>
        </CardContent>
      </Card>

      {normalizedImport && (
        <Card className="mt-5">
          <CardHeader className="border-b">
            <CardTitle>Import normalization</CardTitle>
            <CardDescription>
              These settings determine which peptide evidence enters this
              project and cannot be changed during reconciliation.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6 pt-1">
            <div className="grid gap-x-10 gap-y-7 md:grid-cols-2">
              {inputFormat === "proteinpilot" ? (
                <SettingSlider
                  label="Minimum confidence"
                  tooltip="ProteinPilot rows are accepted when Conf is greater than or equal to this user-selected percentage. A numerical tolerance prevents exported floating-point noise from changing the displayed threshold."
                  detail="Inclusive peptide-identification threshold"
                  value={normalizationSettings.confidenceThreshold}
                  suffix="%"
                  min={0}
                  max={100}
                  onChange={(confidenceThreshold) =>
                    updateNormalizationSettings({ confidenceThreshold })
                  }
                />
              ) : (
                <div className="rounded-lg border bg-muted/25 p-4 text-sm">
                  <p className="font-medium">Identified = True</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Skyline identification status is the required primary
                    acceptance rule. False rows remain in the import audit but
                    do not enter reconciliation.
                  </p>
                </div>
              )}
              <SettingSlider
                label="Minimum peptide length"
                tooltip="Peptides shorter than this number of unmodified amino acids are retained in the normalization audit but excluded from protein evidence."
                detail="Inclusive unmodified-sequence length"
                value={normalizationSettings.minimumPeptideLength}
                min={1}
                max={30}
                onChange={(minimumPeptideLength) =>
                  updateNormalizationSettings({ minimumPeptideLength })
                }
              />
            </div>
            {inputFormat === "skyline-csv" && (
              <div className="rounded-lg border p-4">
                <div>
                  <p className="text-sm font-medium">
                    Optional Skyline library-score filters
                  </p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Both filters are disabled by default. They are secondary
                    raw-score gates, not confidence percentages, and are applied
                    independently to each search after Identified=True.
                  </p>
                </div>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {(
                    [
                      {
                        label: "Library Probability Score",
                        enabled: Boolean(
                          normalizationSettings.skylineLibraryProbabilityEnabled,
                        ),
                        enabledKey: "skylineLibraryProbabilityEnabled" as const,
                        operator:
                          normalizationSettings.skylineLibraryProbabilityOperator ??
                          "less-than-or-equal",
                        operatorKey:
                          "skylineLibraryProbabilityOperator" as const,
                        threshold:
                          normalizationSettings.skylineLibraryProbabilityThreshold ??
                          0.01,
                        thresholdKey:
                          "skylineLibraryProbabilityThreshold" as const,
                        step: "0.000001",
                      },
                      {
                        label: "Library Score1",
                        enabled: Boolean(
                          normalizationSettings.skylineLibraryScore1Enabled,
                        ),
                        enabledKey: "skylineLibraryScore1Enabled" as const,
                        operator:
                          normalizationSettings.skylineLibraryScore1Operator ??
                          "greater-than-or-equal",
                        operatorKey: "skylineLibraryScore1Operator" as const,
                        threshold:
                          normalizationSettings.skylineLibraryScore1Threshold ??
                          1,
                        thresholdKey: "skylineLibraryScore1Threshold" as const,
                        step: "1",
                      },
                    ] as const
                  ).map((filter) => (
                    <div key={filter.label} className="rounded-md border p-3">
                      <label className="flex items-center gap-2 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={filter.enabled}
                          onChange={(event) =>
                            updateNormalizationSettings({
                              [filter.enabledKey]: event.target.checked,
                            })
                          }
                        />
                        Apply {filter.label} filter
                      </label>
                      <div className="mt-3 grid grid-cols-[1fr_1fr] gap-2">
                        <select
                          aria-label={`${filter.label} operator`}
                          className="h-9 rounded-md border bg-background px-2 text-sm"
                          disabled={!filter.enabled}
                          value={filter.operator}
                          onChange={(event) =>
                            updateNormalizationSettings({
                              [filter.operatorKey]: event.target.value,
                            })
                          }
                        >
                          <option value="less-than-or-equal">≤</option>
                          <option value="greater-than-or-equal">≥</option>
                        </select>
                        <input
                          aria-label={`${filter.label} threshold`}
                          className="h-9 rounded-md border bg-background px-2 text-sm tabular-nums"
                          type="number"
                          step={filter.step}
                          disabled={!filter.enabled}
                          value={filter.threshold}
                          onChange={(event) =>
                            updateNormalizationSettings({
                              [filter.thresholdKey]: Number(event.target.value),
                            })
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="rounded-lg border p-4">
              <label className="flex items-start gap-3 text-sm font-medium">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4"
                  checked={normalizationSettings.upstreamFiltered}
                  onChange={(event) =>
                    updateNormalizationSettings({
                      upstreamFiltered: event.target.checked,
                      upstreamFilteringNote: event.target.checked
                        ? normalizationSettings.upstreamFilteringNote
                        : "",
                    })
                  }
                />
                <span>
                  The source results were filtered before they were provided
                  <span className="mt-1 block text-xs font-normal text-muted-foreground">
                    This declaration preserves preprocessing that HCP Crosswalk
                    cannot reconstruct from the supplied file.
                  </span>
                </span>
              </label>
              {normalizationSettings.upstreamFiltered && (
                <textarea
                  aria-label="Upstream filtering description"
                  className="mt-3 min-h-20 w-full rounded-md border bg-background px-3 py-2 text-sm"
                  placeholder="For example: the originating laboratory removed product-related proteins and sequences."
                  value={normalizationSettings.upstreamFilteringNote}
                  onChange={(event) =>
                    updateNormalizationSettings({
                      upstreamFilteringNote: event.target.value,
                    })
                  }
                />
              )}
            </div>

            {!normalizationPreview && (
              <Button
                type="button"
                variant="secondary"
                disabled={
                  !oldFile || !newFile || !oldFasta || !newFasta || running
                }
                onClick={() => void previewNormalization()}
              >
                Review normalization
              </Button>
            )}

            {normalizationPreview && (
              <div className="space-y-5">
                <div className="grid gap-3 md:grid-cols-2">
                  {[normalizationPreview.old, normalizationPreview.new].map(
                    (summary) => (
                      <div key={summary.side} className="rounded-lg border p-4">
                        <p className="font-semibold">
                          {databaseLabels[summary.side]} normalization
                        </p>
                        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                          <dt className="text-muted-foreground">Source rows</dt>
                          <dd className="text-right tabular-nums">
                            {summary.rowsRead.toLocaleString()}
                          </dd>
                          <dt className="text-muted-foreground">
                            {normalizationPreview.format === "skyline-csv"
                              ? "Identified = True"
                              : "Confidence accepted"}
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.confidenceAcceptedRows.toLocaleString()}
                          </dd>
                          {normalizationPreview.format === "skyline-csv" && (
                            <>
                              <dt className="text-muted-foreground">
                                Optional-score rejected
                              </dt>
                              <dd className="text-right tabular-nums">
                                {(
                                  summary.optionalScoreRejectedRows ?? 0
                                ).toLocaleString()}
                              </dd>
                            </>
                          )}
                          <dt className="text-muted-foreground">
                            Short peptides
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.shortPeptideRows.toLocaleString()}
                          </dd>
                          <dt className="text-muted-foreground">
                            Reverse rows
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.reverseDecoyRows.toLocaleString()}
                          </dd>
                          <dt className="text-muted-foreground">
                            Non-FASTA rows
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.nonFastaRows.toLocaleString()}
                          </dd>
                          <dt className="text-muted-foreground">
                            Mixed assignments
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.mixedAssignmentRows.toLocaleString()}
                          </dd>
                          <dt className="text-muted-foreground">
                            Clean FASTA entries
                          </dt>
                          <dd className="text-right tabular-nums">
                            {summary.fastaChoEntries.toLocaleString()}
                          </dd>
                        </dl>
                      </div>
                    ),
                  )}
                </div>

                <div className="rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
                    <div>
                      <p className="font-semibold">
                        Flagged protein assignments
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {Object.keys(normalizationDecisions).length} of{" "}
                        {normalizationPreview.reviewItems.length} decisions
                        confirmed
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={confirmSuggestedDecisions}
                    >
                      Confirm all suggested exclusions
                    </Button>
                  </div>
                  <div className="max-h-[36rem] divide-y overflow-auto">
                    {normalizationPreview.reviewItems.map((item) => {
                      const decision = normalizationDecisions[item.id];
                      const dispositions: NormalizationReviewDisposition[] = [
                        "exclude-evidence",
                        ...(item.choAccessions.length &&
                        item.kind === "mixed-assignment"
                          ? (["keep-cho-only", "exclude-cho-proteins"] as const)
                          : []),
                        ...(item.kind === "non-fasta"
                          ? (["retain-quantitation-standard"] as const)
                          : []),
                      ];
                      return (
                        <div
                          key={item.id}
                          className={cn(
                            "space-y-3 p-4",
                            decision
                              ? "bg-emerald-500/[0.035]"
                              : "bg-amber-500/[0.045]",
                          )}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge variant="outline">
                                  {databaseLabels[item.side]}
                                </Badge>
                                <Badge variant="secondary">
                                  {item.kind.replaceAll("-", " ")}
                                </Badge>
                                {!decision && (
                                  <Badge variant="outline">
                                    Confirmation required
                                  </Badge>
                                )}
                              </div>
                              <p className="mt-2 break-all font-mono text-xs">
                                {item.accessionField}
                              </p>
                              {item.names && (
                                <div className="mt-2">
                                  <p className="text-[11px] font-medium tracking-wide text-foreground/70 uppercase">
                                    Reported protein name / description
                                  </p>
                                  <p className="mt-0.5 line-clamp-3 whitespace-pre-line text-xs text-foreground/85">
                                    {item.names}
                                  </p>
                                </div>
                              )}
                              <p className="mt-2 text-xs text-muted-foreground">
                                {item.rowCount.toLocaleString()} rows ·{" "}
                                {item.distinctPeptideCount.toLocaleString()}{" "}
                                distinct peptides · {item.choAccessions.length}{" "}
                                CHO · {item.externalAccessions.length} non-FASTA
                                accessions
                              </p>
                            </div>
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <label className="text-xs font-medium">
                              Category
                              <select
                                className="mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm"
                                value={
                                  decision?.category ?? item.suggestedCategory
                                }
                                onChange={(event) =>
                                  updateDecision(item.id, {
                                    category: event.target
                                      .value as NormalizationReviewCategory,
                                    ...(event.target.value ===
                                    "quantitation-standard"
                                      ? {
                                          disposition:
                                            "retain-quantitation-standard" as const,
                                        }
                                      : {}),
                                  })
                                }
                              >
                                {Object.entries(normalizationCategoryLabels)
                                  .filter(
                                    ([value]) =>
                                      value !== "quantitation-standard" ||
                                      item.kind === "non-fasta",
                                  )
                                  .map(([value, label]) => (
                                    <option key={value} value={value}>
                                      {label}
                                    </option>
                                  ))}
                              </select>
                            </label>
                            <label className="text-xs font-medium">
                              Disposition
                              <select
                                className="mt-1 block h-9 w-full rounded-md border bg-background px-2 text-sm"
                                value={
                                  decision?.disposition ??
                                  item.suggestedDisposition
                                }
                                onChange={(event) =>
                                  updateDecision(item.id, {
                                    disposition: event.target
                                      .value as NormalizationReviewDisposition,
                                    ...(event.target.value ===
                                    "retain-quantitation-standard"
                                      ? {
                                          category:
                                            "quantitation-standard" as const,
                                        }
                                      : {}),
                                  })
                                }
                              >
                                {dispositions.map((value) => (
                                  <option key={value} value={value}>
                                    {normalizationDispositionLabels[value]}
                                  </option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <input
                            aria-label={`Audit note for ${item.accessionField}`}
                            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                            placeholder="Optional audit note"
                            value={decision?.note ?? ""}
                            onChange={(event) =>
                              updateDecision(item.id, {
                                note: event.target.value,
                              })
                            }
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="mt-5">
        <CardHeader className="flex-row items-center justify-between border-b">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="size-4" />
              <HelpLabel tooltip="This profile controls which proteins survive import and how much sequence and peptide evidence is initially required for equivalence. Minimum protein evidence is fixed when normalization completes; reconciliation evidence gates can still be adjusted later.">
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
            min={5}
            max={100}
            onChange={(identityThreshold) =>
              setSettings({ ...settings, identityThreshold })
            }
          />
          <SettingSlider
            label={`${databaseLabels.old} coverage`}
            tooltip={`Requires the selected BLAST HSP chain to cover this fraction of the complete ${databaseLabels.old} reference protein. It prevents one short shared region from looking like a full crosswalk.`}
            detail={`Minimum aligned ${databaseLabels.old} coverage`}
            value={settings.oldCoverageThreshold}
            suffix="%"
            min={0}
            max={100}
            onChange={(oldCoverageThreshold) =>
              setSettings({ ...settings, oldCoverageThreshold })
            }
          />
          <SettingSlider
            label="Shared detected peptides"
            tooltip={`Requires this many distinct unmodified peptide sequences to have observed MS evidence for both the ${databaseLabels.old} and ${databaseLabels.new} records. This is stricter than merely finding a peptide sequence in the opposite protein.`}
            detail="Minimum experimental peptide intersection"
            value={settings.minimumSharedPeptides}
            min={1}
            max={15}
            onChange={(minimumSharedPeptides) =>
              setSettings({ ...settings, minimumSharedPeptides })
            }
          />
          <SettingSlider
            label={`${databaseLabels.new} coverage`}
            tooltip={`Requires the selected BLAST HSP chain to cover this fraction of the complete ${databaseLabels.new} candidate. It works with ${databaseLabels.old} coverage to prevent fragments and extensions from being mistaken for full-length counterparts.`}
            detail={`Minimum aligned ${databaseLabels.new} coverage`}
            value={settings.newCoverageThreshold}
            suffix="%"
            min={0}
            max={100}
            onChange={(newCoverageThreshold) =>
              setSettings({ ...settings, newCoverageThreshold })
            }
          />
          <SettingSlider
            label="Shared containment"
            tooltip={`Divides the shared detected-peptide count by the smaller of the ${databaseLabels.old} and ${databaseLabels.new} detected-peptide sets. This asks how completely the smaller experimental evidence set is explained by the same candidate pair.`}
            detail="Minimum shared fraction of smaller evidence set"
            value={settings.minimumSharedPercent}
            suffix="%"
            min={0}
            max={100}
            onChange={(minimumSharedPercent) =>
              setSettings({ ...settings, minimumSharedPercent })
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
              <span>BLAST+ unavailable; analysis cannot run in this build</span>
            </>
          )}
        </div>
        <Button
          size="lg"
          disabled={
            !oldFile ||
            !newFile ||
            running ||
            !diagnostics?.blast.available ||
            (normalizedImport &&
              (!oldFasta ||
                !newFasta ||
                !normalizationPreview ||
                Object.keys(normalizationDecisions).length !==
                  normalizationPreview.reviewItems.length))
          }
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
  const [legacyProject, setLegacyProject] = useState<LegacyComparisonProject>();
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">(
    "saved",
  );
  const [exporting, setExporting] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [batchId, setBatchId] = useState<string>();
  const [batchKey, setBatchKey] = useState(0);
  const [workspace, setWorkspace] = useState<
    "comparison" | "fasta-explorer" | "batch"
  >("comparison");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  const refreshSummaries = useCallback(async () => {
    setSummaries(await window.hcpCrosswalk.listComparisons());
    if (window.hcpCrosswalk.listBatches)
      setBatches(await window.hcpCrosswalk.listBatches());
  }, []);
  const openBatch = (id?: string) => {
    setBatchId(id);
    setBatchKey((k) => k + 1);
    setWorkspace("batch");
    window.location.hash = id ? "/theoretical/" + id : "/theoretical";
  };

  const openComparison = useCallback(async (comparisonId: string) => {
    setLoading(true);
    setLoadError(undefined);
    try {
      const loaded = await window.hcpCrosswalk.loadComparison(comparisonId);
      if (loaded.version === 1) {
        setLegacyProject(loaded);
        setProject(adaptLegacyProject(loaded));
      } else {
        setLegacyProject(undefined);
        setProject(loaded);
      }
      setActiveId(comparisonId);
      setWorkspace("comparison");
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
    setLegacyProject(undefined);
    setLoadError(undefined);
    setWorkspace("comparison");
    window.location.hash = "/new";
  }, []);

  useEffect(() => {
    void Promise.all([
      refreshSummaries(),
      window.hcpCrosswalk.diagnostics().then(setDiagnostics),
    ]);
    const comparisonId = comparisonIdFromHash();
    if (comparisonId) void openComparison(comparisonId);
    const savedBatch = window.location.hash.match(
      /^#\/theoretical\/([a-f0-9-]{36})$/,
    );
    if (savedBatch) openBatch(savedBatch[1]);
    const removeNewListener =
      window.hcpCrosswalk.onNewComparison(newComparison);
    return removeNewListener;
  }, [newComparison, openComparison, refreshSummaries]);

  const handleProjectChange = (nextProject: ComparisonProject) => {
    if (!activeId || legacyProject) return;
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

  const handleReconciliationDecision = async (
    pairId: string,
    disposition: PairDisposition,
    note: string,
  ) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.saveReconciliationDecision(
        activeId,
        pairId,
        disposition,
        note,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
  };

  const handleWarningAcknowledgement = async (
    warningId: string,
    note: string,
  ) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.saveWarningAcknowledgement(
        activeId,
        warningId,
        note,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
  };

  const handleExclusion = async (request: ExclusionRequest) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.saveExclusion(
        activeId,
        request,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
  };

  const handleExclusionRestoration = async (
    exclusionId: string,
    note: string,
  ) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.restoreExclusion(
        activeId,
        exclusionId,
        note,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
  };

  const handleAlignmentRescue = async (pairId: string) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.runAlignmentRescue(
        activeId,
        pairId,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
  };

  const handlePreferredAlignment = async (pairId: string, resultId: string) => {
    if (!activeId || legacyProject) return;
    setSaveState("saving");
    try {
      const updated = await window.hcpCrosswalk.savePreferredAlignment(
        activeId,
        pairId,
        resultId,
      );
      setProject(updated);
      setSaveState("saved");
      void refreshSummaries();
    } catch (caught) {
      setSaveState("error");
      throw caught;
    }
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
    const result = await window.hcpCrosswalk.exportProjectJson(
      legacyProject ?? project,
    );
    if (!result.canceled) toast.success("Project JSON exported");
  };

  const exportReport = async () => {
    if (!project) return;
    setExporting(true);
    try {
      const result = await window.hcpCrosswalk.exportProjectReport(
        legacyProject ?? project,
      );
      if (!result.canceled) toast.success("Complete Excel report exported");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Excel report export failed",
      );
    } finally {
      setExporting(false);
    }
  };

  const exportTable = async (
    format: TableExportFormat,
    scope: { filteredIds: string[]; selectedIds: string[] },
  ) => {
    if (!project || legacyProject) return;
    setExporting(true);
    try {
      if (
        (format === "csv" &&
          typeof window.hcpCrosswalk.exportProjectCsv !== "function") ||
        (format === "pdf" &&
          typeof window.hcpCrosswalk.exportProjectPdf !== "function")
      ) {
        throw new Error(
          "The Electron window is using an older export bridge. Fully quit and restart HCP Crosswalk, then try the export again.",
        );
      }
      const result =
        format === "xlsx"
          ? await window.hcpCrosswalk.exportProjectWorkbook(
              project,
              scope.filteredIds,
            )
          : format === "csv"
            ? await window.hcpCrosswalk.exportProjectCsv(
                project,
                scope.filteredIds,
              )
            : await window.hcpCrosswalk.exportProjectPdf(project, {
                mode: scope.selectedIds.length
                  ? "selected-details"
                  : "filtered-summary",
                comparisonIds: scope.selectedIds.length
                  ? scope.selectedIds
                  : scope.filteredIds,
              });
      if (!result.canceled)
        toast.success(`${format.toUpperCase()} export complete`);
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Table export failed",
      );
    } finally {
      setExporting(false);
    }
  };

  const exportPairFasta = async (comparisonId: string) => {
    if (!project || legacyProject) return;
    try {
      const result = await window.hcpCrosswalk.exportPairFasta(
        project,
        comparisonId,
      );
      if (!result.canceled) toast.success("Pair FASTA exported");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "FASTA export failed",
      );
    }
  };

  const exportAlignmentFigure = async (
    contents: string,
    suggestedFileName: string,
  ) => {
    const result = await window.hcpCrosswalk.exportAlignmentFigure(
      contents,
      suggestedFileName,
    );
    return !result.canceled;
  };

  const reanalyzeLegacy = async () => {
    if (!legacyProject) return;
    setLoading(true);
    try {
      const result = await window.hcpCrosswalk.reanalyzeLegacyProject(
        legacyProject,
        project?.settings ?? balancedSettings,
      );
      await refreshSummaries();
      await openComparison(result.comparisonId);
      toast.success("Version-2 comparison created");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Reanalysis failed",
      );
      setLoading(false);
    }
  };

  const labels = projectDatabaseLabels(project);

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
            <Button
              className="mt-2 w-full justify-start"
              variant={
                workspace === "batch" && !batchId ? "secondary" : "outline"
              }
              onClick={() => openBatch()}
            >
              <Plus /> New theoretical comparison
            </Button>
            <Button
              className="mt-2 w-full justify-start"
              variant={workspace === "fasta-explorer" ? "secondary" : "outline"}
              onClick={() => setWorkspace("fasta-explorer")}
            >
              <Dna /> FASTA Explorer
            </Button>
          </div>
          <div className="px-3 pb-2 text-[0.68rem] font-semibold tracking-[0.16em] text-muted-foreground uppercase">
            Recent comparisons
          </div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2">
            {batches.map((summary) => (
              <button
                key={summary.id}
                type="button"
                className={cn(
                  "mb-1 w-full rounded-lg px-3 py-2.5 text-left hover:bg-sidebar-accent",
                  workspace === "batch" &&
                    batchId === summary.id &&
                    "bg-sidebar-accent",
                )}
                onClick={() => openBatch(summary.id)}
              >
                <span className="block truncate text-xs font-medium">
                  {summary.title}
                </span>
                <span className="mt-1 block text-[0.72rem] text-muted-foreground">
                  Theoretical · {summary.count} queries
                </span>
                <span className="text-[0.68rem] text-muted-foreground">
                  {formatDate(summary.created)}
                </span>
              </button>
            ))}
            {summaries.map((summary) => (
              <button
                type="button"
                key={summary.id}
                onClick={() => void openComparison(summary.id)}
                className={cn(
                  "mb-1 w-full rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-sidebar-accent",
                  workspace === "comparison" &&
                    activeId === summary.id &&
                    "bg-sidebar-accent text-sidebar-accent-foreground",
                )}
              >
                <span className="block truncate text-xs font-medium">
                  {summary.databaseLabels?.old ?? summary.oldFileName}
                </span>
                <span className="mt-0.5 block truncate text-[0.72rem] text-muted-foreground">
                  vs {summary.databaseLabels?.new ?? summary.newFileName}
                </span>
                <span className="mt-1.5 flex items-center gap-1 text-[0.68rem] text-muted-foreground">
                  <Clock3 className="size-3" /> {formatDate(summary.updatedAt)}{" "}
                  ·{" "}
                  {"databasePartition" in summary.counts
                    ? summary.counts.databasePartition.both
                    : summary.counts.both}{" "}
                  exact
                </span>
              </button>
            ))}
            {!summaries.length && !batches.length && (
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
            "drag-region flex min-h-13 shrink-0 items-center justify-between gap-4 border-b bg-background/95 px-4 py-1.5",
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
                  workspace === "fasta-explorer"
                    ? "FASTA Explorer"
                    : workspace === "batch"
                      ? "Theoretical comparison"
                      : project
                        ? `${labels.old} ↔ ${labels.new}`
                        : "Comparison workspace"
                }
                className="text-sm font-medium"
              />
              {project && workspace === "comparison" && (
                <p className="text-[0.68rem] text-muted-foreground">
                  {project.rows
                    .filter((row) => row.active !== false)
                    .length.toLocaleString()}{" "}
                  active rows · {project.engine.name}
                </p>
              )}
            </div>
          </div>
          <div className="no-drag flex items-center gap-2">
            <DesktopUpdateButton />
            {project && workspace === "comparison" && (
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
                {!legacyProject && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={exporting}
                    onClick={() => void exportReport()}
                  >
                    {exporting ? (
                      <LoaderCircle className="animate-spin" />
                    ) : (
                      <FileSpreadsheet />
                    )}
                    Excel report
                  </Button>
                )}
                <Separator orientation="vertical" className="mx-1 h-5" />
              </>
            )}
            <DisplaySettings />
            <ModeToggle />
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-auto bg-muted/20">
          {workspace === "batch" ? (
            <BatchWorkspace
              key={batchKey}
              id={batchId}
              onSaved={(id) => {
                setBatchId(id);
                window.location.hash = "/theoretical/" + id;
                void refreshSummaries();
              }}
            />
          ) : workspace === "fasta-explorer" ? (
            <FastaExplorer comparisonId={activeId} initialLabels={labels} />
          ) : loading ? (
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
              comparisonId={activeId}
              project={project}
              onProjectChange={handleProjectChange}
              onReconciliationDecision={handleReconciliationDecision}
              onWarningAcknowledgement={handleWarningAcknowledgement}
              onExclusion={handleExclusion}
              onExclusionRestoration={handleExclusionRestoration}
              onAlignmentRescue={handleAlignmentRescue}
              onPreferredAlignment={handlePreferredAlignment}
              onExportJson={() => void exportJson()}
              onExportReport={() => void exportReport()}
              onNewProject={newComparison}
              exporting={exporting}
              saveState={saveState}
              desktopShell
              legacyReadOnly={Boolean(legacyProject)}
              onReanalyzeLegacy={() => void reanalyzeLegacy()}
              onExportTable={(format, scope) => void exportTable(format, scope)}
              onExportPairFasta={(id) => void exportPairFasta(id)}
              onExportAlignmentFigure={exportAlignmentFigure}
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

        <footer className="flex min-h-7 shrink-0 items-center justify-between border-t bg-background px-3 py-1 text-[0.68rem] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <HardDrive className="size-3" /> Local-only workspace
          </span>
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <Cpu className="size-3" />{" "}
              {diagnostics?.blast.available ? "BLAST+ ready" : "BLAST+ missing"}
            </span>
            <span>v{diagnostics?.appVersion ?? "0.1.0"}</span>
          </span>
        </footer>
      </section>
    </div>
  );
}
