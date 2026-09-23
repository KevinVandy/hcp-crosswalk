import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  CircleAlert,
  FileJson,
  FileSpreadsheet,
  FlaskConical,
  HardDrive,
  LoaderCircle,
  ListChecks,
  Settings2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  XAxis,
  YAxis,
} from "recharts";

import { ComparisonDetailSheet } from "@/components/comparison-detail-sheet";
import { ComparisonTable } from "@/components/comparison-table";
import { DisplaySettings } from "@/components/display-settings";
import { ExclusionPanel } from "@/components/exclusion-panel";
import { HelpLabel } from "@/components/help-tooltip";
import { ModeToggle } from "@/components/mode-toggle";
import { UniqueProteinsDialog } from "@/components/unique-proteins-dialog";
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
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import type { ChartConfig } from "@/components/ui/chart";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  applyProjectSettings,
  deriveProteinGroupPartition,
} from "@/lib/domain";
import { summarizeDetectedPeptides } from "@/lib/comparison-view";
import { cn } from "@/lib/utils";
import type {
  AnalysisSettings,
  ComparisonProject,
  DatabaseSide,
  ExclusionRequest,
  PairDisposition,
  ReviewStatus,
} from "@/lib/domain";
import {
  acknowledgeReconciliationWarning,
  applyReconciliationDecision,
  initializeProjectReconciliation,
} from "@shared/reconciliation";
import {
  activeComparisonRows,
  applyExclusion,
  effectiveDatabases,
  projectWithEffectiveExclusions,
  restoreExclusion,
} from "@shared/exclusions";
import type { TableExportFormat } from "@shared/ipc";
import {
  cleanDatabaseLabel,
  projectDatabaseLabels,
} from "@shared/database-labels";

const proteinChartConfig = {
  value: { label: "Protein groups", color: "var(--chart-2)" },
} satisfies ChartConfig;

const partitionChartConfig = {
  exact: { label: "Exact counterpart", color: "#059669" },
  withoutExact: { label: "No exact counterpart", color: "#64748b" },
} satisfies ChartConfig;

const peptideChartConfig = {
  value: { label: "Peptides", color: "var(--chart-2)" },
} satisfies ChartConfig;

const UniqueProteinInvestigationDialog = lazy(() =>
  import("@/components/unique-protein-investigation-dialog").then((module) => ({
    default: module.UniqueProteinInvestigationDialog,
  })),
);

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function ThresholdControl({
  label,
  tooltip,
  value,
  onChange,
  suffix = "%",
  min = 0,
  max = 100,
}: {
  label: string;
  tooltip: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
  min?: number;
  max?: number;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <Label className="text-xs text-muted-foreground">
          <HelpLabel tooltip={tooltip}>{label}</HelpLabel>
        </Label>
        <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold tabular-nums">
          {formatNumber(value)}
          {suffix}
        </span>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={1}
        onValueChange={(values) =>
          onChange(Array.isArray(values) ? (values[0] ?? value) : values)
        }
      />
    </div>
  );
}

function SettingsPanel({
  settings,
  onChange,
  databaseLabels,
}: {
  settings: AnalysisSettings;
  onChange: (settings: AnalysisSettings) => void;
  databaseLabels: { old: string; new: string };
}) {
  const set = <TKey extends keyof AnalysisSettings>(
    key: TKey,
    value: AnalysisSettings[TKey],
  ) => onChange({ ...settings, [key]: value });
  return (
    <Card className="h-fit gap-5 xl:sticky xl:top-5">
      <CardHeader className="border-b">
        <div className="flex items-center gap-2">
          <Settings2 className="size-4 text-primary" />
          <CardTitle>
            <HelpLabel tooltip="These controls change the evidence required to call two non-identical sequences equivalent. They reclassify saved rows immediately but do not rerun BLAST, change the alignment, or choose a different best match.">
              Sensitivity
            </HelpLabel>
          </CardTitle>
        </div>
        <CardDescription>
          Adjust the evidence gates. Results recalculate immediately.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-4">
          <p className="text-xs font-semibold tracking-[0.12em] uppercase">
            <HelpLabel tooltip="Sequence evidence is aggregated from a deterministic chain of non-overlapping BLAST high-scoring segment pairs. Identity and coverage thresholds reclassify existing candidate pairs; they do not rerun BLAST or change which HSPs were selected.">
              Sequence evidence
            </HelpLabel>
          </p>
          <ThresholdControl
            label="Identity"
            tooltip="The minimum percentage of aligned amino-acid positions that must be identical. Raising it demands closer residue agreement; changing it only reclassifies the existing alignment."
            value={settings.identityThreshold}
            min={5}
            onChange={(value) => set("identityThreshold", value)}
          />
          <ThresholdControl
            label={`${databaseLabels.old} coverage`}
            tooltip={`The minimum percentage of the complete ${databaseLabels.old} protein covered by the selected BLAST HSP chain. Requiring substantial coverage prevents a short shared domain from representing the full reference protein.`}
            value={settings.oldCoverageThreshold}
            onChange={(value) => set("oldCoverageThreshold", value)}
          />
          <ThresholdControl
            label={`${databaseLabels.new} coverage`}
            tooltip={`The minimum percentage of the complete ${databaseLabels.new} candidate covered by the selected BLAST HSP chain. Comparing it with ${databaseLabels.old} coverage helps distinguish full-length counterparts from fragments or extensions.`}
            value={settings.newCoverageThreshold}
            onChange={(value) => set("newCoverageThreshold", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">
                <HelpLabel
                  tooltip={`When enabled, identity, ${databaseLabels.old} coverage, and ${databaseLabels.new} coverage must all meet their thresholds. When disabled, any one can pass, which is deliberately permissive for partial or uneven sequence relationships.`}
                >
                  Require every sequence gate
                </HelpLabel>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Off means any gate may pass.
              </p>
            </div>
            <Switch
              aria-label="Require every sequence gate"
              checked={settings.requireAllSequenceGates}
              onCheckedChange={(value) => set("requireAllSequenceGates", value)}
            />
          </div>
        </div>
        <Separator />
        <div className="space-y-4">
          <p className="text-xs font-semibold tracking-[0.12em] uppercase">
            <HelpLabel tooltip="Shared peptide evidence is the primary experimental relationship signal: the same unmodified peptide sequence must have been identified in both searches for these protein records. In-silico occurrence alone does not count as shared detection.">
              Peptide evidence
            </HelpLabel>
          </p>
          <ThresholdControl
            label="Shared detected peptides"
            tooltip={`The minimum number of distinct unmodified peptide sequences observed for both the ${databaseLabels.old} protein and ${databaseLabels.new} candidate. The default requires one shared detected peptide; increasing it makes the Likely equivalent gate more selective.`}
            value={settings.minimumSharedPeptides}
            max={15}
            suffix=""
            onChange={(value) => set("minimumSharedPeptides", value)}
          />
          <ThresholdControl
            label="Shared containment"
            tooltip={`Shared containment divides shared detected peptides by the smaller of the ${databaseLabels.old} and ${databaseLabels.new} detected-peptide sets. It asks whether the smaller experimental evidence set is substantially explained by the same protein pair.`}
            value={settings.minimumSharedPercent}
            onChange={(value) => set("minimumSharedPercent", value)}
          />
          <ThresholdControl
            label="Mappable peptides"
            tooltip="The minimum number of observed peptides from either side whose amino-acid sequence occurs exactly in the opposite protein. This can support the Sequence-related only tier, but it does not substitute for experimental detection in both searches."
            value={settings.minimumMappablePeptides}
            max={15}
            suffix=""
            onChange={(value) => set("minimumMappablePeptides", value)}
          />
          <ThresholdControl
            label="Mappable fraction"
            tooltip="The mapped fraction is evaluated independently in both directions and passes if either side satisfies the configured count and fraction gates. It is in-silico support only; the shared-detection gates remain separate."
            value={settings.minimumMappablePercent}
            onChange={(value) => set("minimumMappablePercent", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">
                <HelpLabel
                  tooltip={`A proteotypic peptide sequence occurs in only one retained detected protein-sequence group on its database side. Enabling this analysis option removes shared peptides from gate calculations, but the ${databaseLabels.old}/${databaseLabels.new} peptide evidence table still shows the retained observed records clearly.`}
                >
                  Proteotypic peptides only
                </HelpLabel>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Use peptides mapping to one detected sequence.
              </p>
            </div>
            <Switch
              aria-label="Use proteotypic peptides only"
              checked={settings.proteotypicOnly}
              onCheckedChange={(value) => set("proteotypicOnly", value)}
            />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">
                <HelpLabel tooltip="When enabled, both the mapped-peptide count and mapped fraction must pass in at least one direction. When disabled, either gate can provide in-silico sequence support, which is substantially more permissive.">
                  Require both mapping gates
                </HelpLabel>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Off means count or percentage may pass.
              </p>
            </div>
            <Switch
              aria-label="Require both peptide gates"
              checked={settings.requireAllMappableGates}
              onCheckedChange={(value) => set("requireAllMappableGates", value)}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function ProteinDashboard({
  comparisonId,
  project,
  onProjectChange,
  onReconciliationDecision,
  onWarningAcknowledgement,
  onExclusion,
  onExclusionRestoration,
  onAlignmentRescue,
  onPreferredAlignment,
  onExportJson,
  onExportReport,
  onNewProject,
  exporting,
  saveState,
  desktopShell = false,
  legacyReadOnly = false,
  onReanalyzeLegacy,
  onExportTable,
  onExportPairFasta,
  onExportAlignmentFigure,
}: {
  comparisonId?: string;
  project: ComparisonProject;
  onProjectChange: (project: ComparisonProject) => void;
  onReconciliationDecision?: (
    pairId: string,
    disposition: PairDisposition,
    note: string,
  ) => Promise<void>;
  onWarningAcknowledgement?: (warningId: string, note: string) => Promise<void>;
  onExclusion?: (request: ExclusionRequest) => Promise<void>;
  onExclusionRestoration?: (exclusionId: string, note: string) => Promise<void>;
  onAlignmentRescue?: (pairId: string) => Promise<void>;
  onPreferredAlignment?: (pairId: string, resultId: string) => Promise<void>;
  onExportJson: () => void;
  onExportReport?: () => void;
  onNewProject: () => void;
  exporting: boolean;
  saveState: "saved" | "saving" | "error";
  desktopShell?: boolean;
  legacyReadOnly?: boolean;
  onReanalyzeLegacy?: () => void;
  onExportTable?: (
    format: TableExportFormat,
    scope: { filteredIds: string[]; selectedIds: string[] },
  ) => void;
  onExportPairFasta?: (comparisonId: string) => void;
  onExportAlignmentFigure?: (
    contents: string,
    suggestedFileName: string,
  ) => Promise<boolean>;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [lastInspectedId, setLastInspectedId] = useState<string>();
  const [showWarnings, setShowWarnings] = useState(false);
  const [showUniqueProteins, setShowUniqueProteins] = useState(false);
  const [uniqueInvestigationSource, setUniqueInvestigationSource] =
    useState<DatabaseSide>();
  const [acknowledgingWarningId, setAcknowledgingWarningId] =
    useState<string>();
  const [warningNote, setWarningNote] = useState("");
  const [
    needsReconciliationFilterRequest,
    setNeedsReconciliationFilterRequest,
  ] = useState(0);
  const [focusProteinRequest, setFocusProteinRequest] = useState<{
    token: number;
    query: string;
  }>();
  const comparisonTableRef = useRef<HTMLDivElement>(null);
  const databaseLabels = projectDatabaseLabels(project);
  const [labelDraft, setLabelDraft] = useState(databaseLabels);
  useEffect(
    () => setLabelDraft(databaseLabels),
    [
      project.createdAt,
      project.databaseLabels?.old,
      project.databaseLabels?.new,
    ],
  );
  const activeRows = activeComparisonRows(project);
  const selected = activeRows.find((row) => row.id === selectedId);
  const effectiveCache = useRef<
    | {
        key: string;
        databases: ReturnType<typeof effectiveDatabases>;
      }
    | undefined
  >(undefined);
  const effectiveKey = [
    project.createdAt,
    project.oldDatabase.summary.fileName,
    project.newDatabase.summary.fileName,
    project.oldDatabase.proteins.length,
    project.newDatabase.proteins.length,
    project.settings.minimumPeptides,
    ...(project.exclusions?.records ?? []).map(
      (record) =>
        `${record.id}:${record.active ? "active" : "restored"}:${record.restoredAt ?? ""}`,
    ),
  ].join("|");
  if (effectiveCache.current?.key !== effectiveKey) {
    effectiveCache.current = {
      key: effectiveKey,
      databases: effectiveDatabases(project),
    };
  }
  const effective = effectiveCache.current.databases;
  useEffect(() => {
    setSelectedId(undefined);
    setLastInspectedId(undefined);
  }, [
    project.createdAt,
    project.oldDatabase.summary.fileName,
    project.newDatabase.summary.fileName,
  ]);
  const reconciliation =
    project.reconciliation ??
    initializeProjectReconciliation(project).reconciliation!;
  const includedProteinData = [
    {
      label: databaseLabels.old,
      value: effective.oldDatabase.proteins.length,
      fill: "#64748b",
    },
    {
      label: databaseLabels.new,
      value: effective.newDatabase.proteins.length,
      fill: "#0ea5e9",
    },
  ];
  const groupPartition = deriveProteinGroupPartition(
    activeRows,
    effective.oldDatabase,
    effective.newDatabase,
  );
  const partitionData = [
    {
      label: databaseLabels.old,
      exact: groupPartition.old.exactCounterpart,
      withoutExact: groupPartition.old.noExactCounterpart,
      total: groupPartition.old.total,
    },
    {
      label: databaseLabels.new,
      exact: groupPartition.new.exactCounterpart,
      withoutExact: groupPartition.new.noExactCounterpart,
      total: groupPartition.new.total,
    },
  ];
  const oldRemovedByMinimum = Math.max(
    0,
    project.oldDatabase.summary.proteinsBeforeFilter -
      project.oldDatabase.summary.proteinsAfterFilter,
  );
  const newRemovedByMinimum = Math.max(
    0,
    project.newDatabase.summary.proteinsBeforeFilter -
      project.newDatabase.summary.proteinsAfterFilter,
  );
  const oldAnalystExcluded = Math.max(
    0,
    project.oldDatabase.summary.proteinsAfterFilter -
      effective.oldDatabase.proteins.length,
  );
  const newAnalystExcluded = Math.max(
    0,
    project.newDatabase.summary.proteinsAfterFilter -
      effective.newDatabase.proteins.length,
  );
  const peptideSummary = summarizeDetectedPeptides(
    effective.oldDatabase.proteins,
    effective.newDatabase.proteins,
  );
  const peptideSummaryData = [
    {
      label: `${databaseLabels.old} total`,
      value: peptideSummary.oldTotal,
      fill: "#64748b",
    },
    {
      label: `${databaseLabels.new} total`,
      value: peptideSummary.newTotal,
      fill: "#0ea5e9",
    },
    {
      label: `${databaseLabels.old} unique`,
      value: peptideSummary.oldUnique,
      fill: "#d97706",
    },
    {
      label: `${databaseLabels.new} unique`,
      value: peptideSummary.newUnique,
      fill: "#8b5cf6",
    },
  ];
  const needsReconciliationProteins = reconciliation.proteins.filter(
    (protein) => protein.outcome === "needs-reconciliation",
  );
  const needsReconciliationProteinIds = new Set(
    needsReconciliationProteins.map(
      (protein) => `${protein.side}:${protein.proteinId}`,
    ),
  );
  const affectedPairCount = activeRows.filter(
    (row) =>
      (row.oldProtein &&
        needsReconciliationProteinIds.has(`old:${row.oldProtein.id}`)) ||
      (row.newProtein &&
        needsReconciliationProteinIds.has(`new:${row.newProtein.id}`)),
  ).length;
  const oldNeedsReconciliation =
    reconciliation.counts.old["needs-reconciliation"];
  const newNeedsReconciliation =
    reconciliation.counts.new["needs-reconciliation"];

  const updateSettings = (settings: AnalysisSettings) =>
    onProjectChange(
      projectWithEffectiveExclusions(
        initializeProjectReconciliation(
          applyProjectSettings(project, settings),
        ),
      ),
    );
  const saveReconciliation = async (
    id: string,
    disposition: PairDisposition,
    note: string,
  ) => {
    try {
      if (onReconciliationDecision) {
        await onReconciliationDecision(id, disposition, note);
      } else {
        onProjectChange(
          applyReconciliationDecision(project, id, disposition, note),
        );
      }
      toast.success("Reconciliation decision saved");
      return true;
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Decision could not be saved",
      );
      return false;
    }
  };
  const review = (id: string, status: ReviewStatus, note: string) => {
    const disposition: PairDisposition =
      status === "exact-match" || status === "equivalent"
        ? "accepted-equivalent"
        : status === "unique"
          ? "rejected-distinct"
          : "needs-reconciliation";
    const row = project.rows.find((entry) => entry.id === id);
    if (
      row?.reconciliation &&
      disposition !== row.reconciliation.initial &&
      !note.trim()
    ) {
      setSelectedId(id);
      toast.error("Open the pair and add the required audit note.");
      return;
    }
    void saveReconciliation(id, disposition, note);
  };
  const acknowledgeWarning = async (warningId: string, note: string) => {
    try {
      if (onWarningAcknowledgement) {
        await onWarningAcknowledgement(warningId, note);
      } else {
        onProjectChange(
          acknowledgeReconciliationWarning(project, warningId, note),
        );
      }
      setAcknowledgingWarningId(undefined);
      setWarningNote("");
      toast.success("Warning acknowledged");
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Warning could not be acknowledged",
      );
    }
  };
  const excludeEvidence = async (request: ExclusionRequest) => {
    try {
      if (onExclusion) await onExclusion(request);
      else onProjectChange(applyExclusion(project, request));
      setSelectedId(undefined);
      toast.success("Evidence excluded and analysis recalculated");
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Evidence could not be excluded",
      );
      throw caught;
    }
  };
  const restoreEvidence = async (exclusionId: string, note: string) => {
    try {
      if (onExclusionRestoration)
        await onExclusionRestoration(exclusionId, note);
      else onProjectChange(restoreExclusion(project, exclusionId, note));
      toast.success("Evidence restored and analysis recalculated");
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Evidence could not be restored",
      );
      throw caught;
    }
  };

  return (
    <main
      className={cn(
        "w-full px-4 py-5 sm:px-6",
        desktopShell ? "max-w-none" : "mx-auto max-w-[1600px] lg:px-8",
      )}
    >
      {!desktopShell && (
        <div className="mb-5 flex flex-col justify-between gap-4 border-b pb-5 md:flex-row md:items-end">
          <div>
            <div className="mb-2 flex items-center gap-2">
              <Badge variant="secondary">
                <FlaskConical className="size-3" />
                Comparison complete
              </Badge>
              <Badge
                variant={
                  project.engine.name === "NCBI BLAST+" ? "default" : "outline"
                }
              >
                {project.engine.name}
              </Badge>
              <Badge variant="outline">
                {saveState === "saving" ? (
                  <LoaderCircle className="size-3 animate-spin" />
                ) : saveState === "error" ? (
                  <CircleAlert className="size-3 text-destructive" />
                ) : (
                  <HardDrive className="size-3" />
                )}
                {saveState === "saving"
                  ? "Saving locally"
                  : saveState === "error"
                    ? "Save failed"
                    : "Saved locally"}
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">
              HCP sequence reconciliation
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
              Evidence-first comparison of detected proteins and their observed
              peptide support.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <DisplaySettings />
            <ModeToggle />
            <Button variant="outline" onClick={onNewProject}>
              New comparison
            </Button>
            <Button variant="outline" onClick={onExportJson}>
              <FileJson />
              Project JSON
            </Button>
            {onExportReport && (
              <Button
                variant="outline"
                onClick={onExportReport}
                disabled={exporting}
              >
                {exporting ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <FileSpreadsheet />
                )}
                Excel report
              </Button>
            )}
          </div>
        </div>
      )}

      {legacyReadOnly && (
        <Alert className="mb-5 border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <CircleAlert />
          <AlertTitle>Version-1 comparison opened read-only</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              This report preserves the original directional rows and scores.
              Reanalysis creates a separate version-2 project using multi-HSP
              BLAST and shared detected-peptide evidence.
            </span>
            <Button
              type="button"
              size="sm"
              onClick={onReanalyzeLegacy}
              disabled={!onReanalyzeLegacy}
            >
              Reanalyze with v2
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!legacyReadOnly && (
        <Card className="mb-5 gap-3">
          <CardContent className="flex flex-col gap-3 pt-5 lg:flex-row lg:items-end">
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-xs font-medium">
                Database A display name
                <Input
                  aria-label="Current Database A display name"
                  maxLength={32}
                  value={labelDraft.old}
                  onChange={(event) =>
                    setLabelDraft((current) => ({
                      ...current,
                      old: event.target.value,
                    }))
                  }
                />
              </label>
              <label className="space-y-1.5 text-xs font-medium">
                Database B display name
                <Input
                  aria-label="Current Database B display name"
                  maxLength={32}
                  value={labelDraft.new}
                  onChange={(event) =>
                    setLabelDraft((current) => ({
                      ...current,
                      new: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                onProjectChange({
                  ...project,
                  databaseLabels: {
                    old: cleanDatabaseLabel(labelDraft.old, databaseLabels.old),
                    new: cleanDatabaseLabel(labelDraft.new, databaseLabels.new),
                  },
                })
              }
            >
              Save display names
            </Button>
          </CardContent>
        </Card>
      )}

      <Card
        className={cn(
          "gap-3",
          needsReconciliationProteins.length
            ? "border-violet-400/50 bg-violet-500/5"
            : "border-emerald-400/50 bg-emerald-500/5",
        )}
      >
        <CardContent className="flex flex-col justify-between gap-4 pt-6 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold tracking-[0.14em] text-foreground/75 uppercase">
              Reconciliation work remaining
            </p>
            <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-3xl font-semibold tracking-tight tabular-nums">
                {needsReconciliationProteins.length.toLocaleString()}
              </p>
              <p className="text-sm font-semibold">
                protein group
                {needsReconciliationProteins.length === 1
                  ? " needs"
                  : "s need"}{" "}
                reconciliation
              </p>
            </div>
            <p className="mt-1 text-xs text-foreground/75">
              {oldNeedsReconciliation.toLocaleString()} {databaseLabels.old} ·{" "}
              {newNeedsReconciliation.toLocaleString()} {databaseLabels.new} ·{" "}
              {affectedPairCount.toLocaleString()} affected comparison pair
              {affectedPairCount === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="shrink-0 bg-background"
              onClick={() => setShowUniqueProteins(true)}
            >
              <ListChecks /> View current unique proteins
            </Button>
            {needsReconciliationProteins.length ? (
              <Button
                type="button"
                className="shrink-0"
                onClick={() => {
                  setNeedsReconciliationFilterRequest((request) => request + 1);
                  comparisonTableRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                }}
              >
                Show affected proteins and pairs
              </Button>
            ) : (
              <Badge className="shrink-0 bg-emerald-700 text-white">
                <Check /> Reconciliation complete
              </Badge>
            )}
          </div>
        </CardContent>
      </Card>

      <UniqueProteinsDialog
        open={showUniqueProteins}
        onOpenChange={setShowUniqueProteins}
        project={project}
        reconciliation={reconciliation}
        effectiveProteins={{
          old: effective.oldDatabase.proteins,
          new: effective.newDatabase.proteins,
        }}
        onShowCandidatePairs={(query) => {
          setFocusProteinRequest((request) => ({
            token: (request?.token ?? 0) + 1,
            query,
          }));
          comparisonTableRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }}
        onInvestigate={
          comparisonId && desktopShell
            ? (side) => {
                setShowUniqueProteins(false);
                setUniqueInvestigationSource(side);
              }
            : undefined
        }
      />
      {comparisonId && uniqueInvestigationSource && (
        <Suspense fallback={null}>
          <UniqueProteinInvestigationDialog
            open
            onOpenChange={(open) => {
              if (!open) setUniqueInvestigationSource(undefined);
            }}
            comparisonId={comparisonId}
            sourceSide={uniqueInvestigationSource}
            labels={databaseLabels}
          />
        </Suspense>
      )}

      {reconciliation.warnings.length > 0 ? (
        <Alert className="mt-4 border-amber-300/60 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
          <CircleAlert />
          <AlertTitle>Active reconciliation warnings</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {reconciliation.warnings.length.toLocaleString()} warning
              {reconciliation.warnings.length === 1
                ? " requires"
                : "s require"}{" "}
              analyst attention.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowWarnings((visible) => !visible)}
            >
              {showWarnings ? "Hide warnings" : "View warning pairs"}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert className="mt-4 border-emerald-300/60 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100">
          <Check />
          <AlertTitle>No active reconciliation warnings</AlertTitle>
          <AlertDescription>
            {reconciliation.acknowledgedWarnings.length.toLocaleString()}{" "}
            evidence warning
            {reconciliation.acknowledgedWarnings.length === 1
              ? " has"
              : "s have"}{" "}
            been acknowledged and remain available in the audit record.
          </AlertDescription>
        </Alert>
      )}

      {showWarnings && reconciliation.warnings.length > 0 && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Warning pairs</CardTitle>
            <CardDescription>
              Open a pair to correct its decision, or acknowledge an exact-match
              evidence warning with an audit note.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {reconciliation.warnings.map((warning) => {
              const warningRow = project.rows.find(
                (row) => row.id === warning.pairId,
              );
              return (
                <div key={warning.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap gap-2">
                        <Badge variant="outline">
                          {warning.code === "exact-low-shared-peptides"
                            ? "Evidence warning"
                            : "Decision conflict"}
                        </Badge>
                        <span className="select-text font-mono text-xs font-semibold">
                          {warningRow?.oldProtein?.accessions.join(", ") ??
                            `No ${databaseLabels.old}`}
                          {" ↔ "}
                          {warningRow?.newProtein?.accessions.join(", ") ??
                            `No ${databaseLabels.new}`}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-5 text-muted-foreground">
                        {warning.message}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedId(warning.pairId)}
                      >
                        Open pair
                      </Button>
                      {warning.code === "exact-low-shared-peptides" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setAcknowledgingWarningId(warning.id);
                            setWarningNote("");
                          }}
                        >
                          Acknowledge
                        </Button>
                      )}
                    </div>
                  </div>
                  {acknowledgingWarningId === warning.id && (
                    <div className="mt-3 border-t pt-3">
                      <Label htmlFor={`warning-note-${warning.id}`}>
                        Required audit note
                      </Label>
                      <Textarea
                        id={`warning-note-${warning.id}`}
                        className="mt-2"
                        value={warningNote}
                        onChange={(event) => setWarningNote(event.target.value)}
                        placeholder="Explain why this evidence warning is acceptable…"
                        rows={3}
                      />
                      <div className="mt-2 flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            void acknowledgeWarning(warning.id, warningNote)
                          }
                        >
                          Save acknowledgement
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setAcknowledgingWarningId(undefined)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="Counts native search-engine protein groups currently included in comparison and reconciliation after the configured minimum-peptide rule and any analyst exclusions. A multi-accession protein group counts once.">
                Protein groups included in comparison
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Current group totals after evidence filtering and exclusions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={proteinChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={includedProteinData}
                margin={{ top: 22, left: 0, right: 6 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                  fontSize={11}
                />
                <YAxis hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={[5, 5, 0, 0]}>
                  <LabelList
                    dataKey="value"
                    position="top"
                    offset={8}
                    formatter={(value) =>
                      typeof value === "number" ? formatNumber(value) : value
                    }
                    className="fill-foreground text-[11px] font-semibold tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
            <div className="mt-2 space-y-1.5 border-t pt-3 text-center text-[11px] text-muted-foreground">
              <p>
                Eligible source groups with ≥1 qualifying peptide:{" "}
                {project.oldDatabase.summary.proteinsBeforeFilter.toLocaleString()}{" "}
                {databaseLabels.old} ·{" "}
                {project.newDatabase.summary.proteinsBeforeFilter.toLocaleString()}{" "}
                {databaseLabels.new}
              </p>
              <p>
                Removed by the minimum {project.settings.minimumPeptides}{" "}
                distinct-peptide rule: {oldRemovedByMinimum.toLocaleString()}{" "}
                {databaseLabels.old} · {newRemovedByMinimum.toLocaleString()}{" "}
                {databaseLabels.new}
              </p>
              {(oldAnalystExcluded > 0 || newAnalystExcluded > 0) && (
                <p>
                  Currently removed by analyst exclusions or resulting evidence
                  changes: {oldAnalystExcluded.toLocaleString()}{" "}
                  {databaseLabels.old} · {newAnalystExcluded.toLocaleString()}{" "}
                  {databaseLabels.new}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="For each search, this chart partitions currently included native protein groups by whether their representative sequence has at least one exact full-sequence counterpart in the other search. Every segment counts protein groups, including many-to-many exact relationships.">
                Database partition
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Included groups with or without an exact sequence counterpart.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={partitionChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={partitionData}
                margin={{ top: 22, left: 0, right: 6 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar
                  dataKey="exact"
                  stackId="partition"
                  fill="var(--color-exact)"
                />
                <Bar
                  dataKey="withoutExact"
                  stackId="partition"
                  fill="var(--color-withoutExact)"
                  radius={[5, 5, 0, 0]}
                >
                  <LabelList
                    dataKey="total"
                    position="top"
                    offset={8}
                    formatter={(value) =>
                      typeof value === "number" ? formatNumber(value) : value
                    }
                    className="fill-foreground text-[11px] font-semibold tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
            <div className="mt-2 space-y-1.5 border-t pt-3 text-center text-[11px] text-muted-foreground">
              <p>
                <HelpLabel
                  tooltip={`A protein group whose representative complete amino-acid sequence has at least one exact counterpart in the other search. Each ${databaseLabels.old} and ${databaseLabels.new} group is counted once, even in a many-to-many exact relationship.`}
                >
                  Exact counterpart
                </HelpLabel>
                : {groupPartition.old.exactCounterpart.toLocaleString()}{" "}
                {databaseLabels.old} ·{" "}
                {groupPartition.new.exactCounterpart.toLocaleString()}{" "}
                {databaseLabels.new}
              </p>
              <p>
                <HelpLabel tooltip="No identical representative full-length sequence was detected in the other search. The group can still map to a similar candidate through shared-peptide or sequence evidence.">
                  No exact counterpart
                </HelpLabel>
                : {groupPartition.old.noExactCounterpart.toLocaleString()}{" "}
                {databaseLabels.old} ·{" "}
                {groupPartition.new.noExactCounterpart.toLocaleString()}{" "}
                {databaseLabels.new}
              </p>
            </div>
          </CardContent>
        </Card>
        <Card className="gap-4 md:col-span-2 xl:col-span-1">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart compares distinct unmodified peptide sequences currently included after analyst exclusions. A peptide assigned to multiple proteins within one search is counted once, and unique means that sequence was not detected anywhere in the other search.">
                Current peptide summary
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Included peptide evidence across both database searches.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={peptideChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={peptideSummaryData}
                margin={{ top: 22, left: 0, right: 6 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                  fontSize={11}
                />
                <YAxis hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={[5, 5, 0, 0]}>
                  <LabelList
                    dataKey="value"
                    position="top"
                    offset={8}
                    formatter={(value) =>
                      typeof value === "number" ? formatNumber(value) : value
                    }
                    className="fill-foreground text-[11px] font-semibold tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
            <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 border-t pt-3 text-[11px] text-muted-foreground">
              <HelpLabel
                tooltip={`The number of distinct unmodified peptide sequences identified in the ${databaseLabels.old} search across all retained proteins. Repeated assignment of the same sequence to multiple proteins does not increase this count.`}
              >
                {databaseLabels.old} total
              </HelpLabel>
              <HelpLabel
                tooltip={`The number of distinct unmodified peptide sequences identified in the ${databaseLabels.new} search across all retained proteins. This reflects observed MS evidence rather than every theoretical peptide in the FASTA database.`}
              >
                {databaseLabels.new} total
              </HelpLabel>
              <HelpLabel
                tooltip={`Distinct peptide sequences detected in the ${databaseLabels.old} search but nowhere in the ${databaseLabels.new} search. This is peptide-level uniqueness and does not by itself establish that the parent protein is unique.`}
              >
                {databaseLabels.old} unique
              </HelpLabel>
              <HelpLabel
                tooltip={`Distinct peptide sequences detected in the ${databaseLabels.new} search but nowhere in the ${databaseLabels.old} search. Database assignment and protein grouping can change even when related protein evidence exists on the other side.`}
              >
                {databaseLabels.new} unique
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
      </div>

      <ExclusionPanel
        records={project.exclusions?.records ?? []}
        onRestore={legacyReadOnly ? undefined : restoreEvidence}
      />

      <div
        ref={comparisonTableRef}
        className="mt-4 scroll-mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]"
      >
        <div className="min-w-0 space-y-3">
          <ComparisonTable
            project={project}
            onSelect={(row) => setSelectedId(row.id)}
            lastInspectedId={lastInspectedId}
            onReview={legacyReadOnly ? undefined : review}
            onExport={legacyReadOnly ? undefined : onExportTable}
            exporting={exporting}
            filterNeedsReconciliationRequest={needsReconciliationFilterRequest}
            focusProteinRequest={focusProteinRequest}
          />
        </div>
        {legacyReadOnly ? (
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Legacy settings</CardTitle>
              <CardDescription>
                Version-1 thresholds are preserved and cannot be edited in
                place.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button onClick={onReanalyzeLegacy} className="w-full">
                Reanalyze with v2
              </Button>
            </CardContent>
          </Card>
        ) : (
          <SettingsPanel
            settings={project.settings}
            onChange={updateSettings}
            databaseLabels={databaseLabels}
          />
        )}
      </div>

      <ComparisonDetailSheet
        row={selected}
        allRows={activeRows}
        warningAcknowledgements={project.warningAcknowledgements}
        onClose={() => {
          if (selectedId) setLastInspectedId(selectedId);
          setSelectedId(undefined);
        }}
        onSelectPair={setSelectedId}
        onReview={review}
        onReconcile={(id, disposition, note) =>
          saveReconciliation(id, disposition, note)
        }
        onExportPairFasta={onExportPairFasta}
        onExportAlignmentFigure={onExportAlignmentFigure}
        onExclude={legacyReadOnly ? undefined : excludeEvidence}
        alignmentRescue={
          selected ? project.alignmentRescue?.pairs[selected.id] : undefined
        }
        onAlignmentRescue={legacyReadOnly ? undefined : onAlignmentRescue}
        onPreferredAlignment={legacyReadOnly ? undefined : onPreferredAlignment}
        databaseLabels={databaseLabels}
        alignmentEngine={project.engine}
      />
    </main>
  );
}
