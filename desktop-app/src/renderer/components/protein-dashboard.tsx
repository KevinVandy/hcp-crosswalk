import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  CircleAlert,
  Database,
  Dna,
  FileJson,
  FileSpreadsheet,
  FlaskConical,
  HardDrive,
  LoaderCircle,
  Settings2,
  Sparkles,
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
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { applyProjectSettings } from "@/lib/domain";
import {
  summarizeDetectedPeptides,
  summarizeReviewDecisions,
} from "@/lib/comparison-view";
import { cn } from "@/lib/utils";
import type {
  AnalysisSettings,
  ComparisonProject,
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

const proteinChartConfig = {
  value: { label: "Proteins", color: "var(--chart-2)" },
} satisfies ChartConfig;

const peptideChartConfig = {
  value: { label: "Peptides", color: "var(--chart-2)" },
} satisfies ChartConfig;

const decisionChartConfig = {
  exactMatch: { label: "Exact Match", color: "#059669" },
  equivalent: { label: "Equivalent", color: "#0891b2" },
  unique: { label: "Unique", color: "#e11d48" },
  pending: { label: "Unreviewed / Needs Review", color: "#64748b" },
} satisfies ChartConfig;

function formatNumber(value: number, digits = 0) {
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function MetricCard({
  label,
  tooltip,
  value,
  detail,
  tone,
}: {
  label: string;
  tooltip: string;
  value: number;
  detail: string;
  tone: "slate" | "emerald" | "blue" | "violet";
}) {
  const tones = {
    slate: "bg-slate-900 text-white",
    emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    blue: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
    violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  };
  return (
    <Card className="gap-4">
      <CardContent className="flex items-start justify-between pt-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-muted-foreground uppercase">
            <HelpLabel tooltip={tooltip}>{label}</HelpLabel>
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
            {formatNumber(value)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
        </div>
        <span
          className={cn(
            "flex size-9 items-center justify-center rounded-xl",
            tones[tone],
          )}
        >
          {tone === "slate" ? (
            <Database className="size-4" />
          ) : tone === "emerald" ? (
            <Check className="size-4" />
          ) : tone === "blue" ? (
            <Dna className="size-4" />
          ) : (
            <Sparkles className="size-4" />
          )}
        </span>
      </CardContent>
    </Card>
  );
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
}: {
  settings: AnalysisSettings;
  onChange: (settings: AnalysisSettings) => void;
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
            label="Old coverage"
            tooltip="The minimum percentage of the complete Old protein covered by the selected BLAST HSP chain. Requiring substantial Old coverage prevents a short shared domain from representing the full reference protein."
            value={settings.oldCoverageThreshold}
            onChange={(value) => set("oldCoverageThreshold", value)}
          />
          <ThresholdControl
            label="New coverage"
            tooltip="The minimum percentage of the complete New candidate covered by the selected BLAST HSP chain. Comparing it with Old coverage helps distinguish full-length counterparts from fragments or extensions."
            value={settings.newCoverageThreshold}
            onChange={(value) => set("newCoverageThreshold", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">
                <HelpLabel tooltip="When enabled, identity, Old coverage, and New coverage must all meet their thresholds. When disabled, any one can pass, which is deliberately permissive for partial or uneven sequence relationships.">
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
            tooltip="The minimum number of distinct unmodified peptide sequences observed for both the Old protein and New candidate. The default requires one shared detected peptide; increasing it makes the Likely equivalent gate more selective."
            value={settings.minimumSharedPeptides}
            max={15}
            suffix=""
            onChange={(value) => set("minimumSharedPeptides", value)}
          />
          <ThresholdControl
            label="Shared containment"
            tooltip="Shared containment divides shared detected peptides by the smaller of the Old and New detected-peptide sets. It asks whether the smaller experimental evidence set is substantially explained by the same protein pair."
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
                <HelpLabel tooltip="A proteotypic peptide sequence occurs in only one retained detected protein-sequence group on its database side. Enabling this analysis option removes shared peptides from gate calculations, but the Old/New peptide evidence table still shows the retained observed records clearly.">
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
  project,
  onProjectChange,
  onReconciliationDecision,
  onWarningAcknowledgement,
  onExclusion,
  onExclusionRestoration,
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
}: {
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
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [lastInspectedId, setLastInspectedId] = useState<string>();
  const [showWarnings, setShowWarnings] = useState(false);
  const [acknowledgingWarningId, setAcknowledgingWarningId] =
    useState<string>();
  const [warningNote, setWarningNote] = useState("");
  const activeRows = activeComparisonRows(project);
  const selected = activeRows.find((row) => row.id === selectedId);
  const effective = effectiveDatabases(project);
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
  const chartData = [
    {
      label: "Exact",
      value: project.counts.databasePartition.both,
      fill: "#059669",
    },
    {
      label: "Old only",
      value: project.counts.databasePartition.oldOnly,
      fill: "#64748b",
    },
    {
      label: "New only",
      value: project.counts.databasePartition.newOnly,
      fill: "#0ea5e9",
    },
  ];
  const assessmentData = [
    {
      label: "Equivalent",
      value: project.counts.bestOld.likelyEquivalent,
      fill: "#0891b2",
    },
    {
      label: "Related",
      value: project.counts.bestOld.related,
      fill: "#d97706",
    },
    {
      label: "Unique",
      value: project.counts.bestOld.unique,
      fill: "#e11d48",
    },
  ];
  const peptideSummary = summarizeDetectedPeptides(
    effective.oldDatabase.proteins,
    effective.newDatabase.proteins,
  );
  const peptideSummaryData = [
    {
      label: "Old total",
      value: peptideSummary.oldTotal,
      fill: "#64748b",
    },
    {
      label: "New total",
      value: peptideSummary.newTotal,
      fill: "#0ea5e9",
    },
    {
      label: "Old unique",
      value: peptideSummary.oldUnique,
      fill: "#d97706",
    },
    {
      label: "New unique",
      value: peptideSummary.newUnique,
      fill: "#8b5cf6",
    },
  ];
  const reviewSummary = summarizeReviewDecisions(activeRows);
  const reviewSummaryData = [
    {
      label: "Exact/Equiv",
      exactMatch: reviewSummary.exactMatch,
      equivalent: reviewSummary.equivalent,
      unique: 0,
      pending: 0,
    },
    {
      label: "Unique",
      exactMatch: 0,
      equivalent: 0,
      unique: reviewSummary.unique,
      pending: 0,
    },
    {
      label: "Unreviewed",
      exactMatch: 0,
      equivalent: 0,
      unique: 0,
      pending: reviewSummary.unreviewed + reviewSummary.needsReview,
    },
  ];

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
    } catch (caught) {
      toast.error(
        caught instanceof Error
          ? caught.message
          : "Decision could not be saved",
      );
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Accepted mappings"
          tooltip="Accepted Old/New equivalence edges. Exact sequences are accepted automatically; pairs with two or more shared detected peptides are accepted provisionally until an analyst confirms or overrides them."
          value={reconciliation.counts.acceptedPairs}
          detail={`${reconciliation.counts.provisionalAcceptedPairs.toLocaleString()} provisional · ${reconciliation.counts.equivalenceComponents.toLocaleString()} components`}
          tone="slate"
        />
        <MetricCard
          label="Old equivalent"
          tooltip="Distinct Old proteins with at least one accepted equivalence mapping. A protein is counted once even when it participates in multiple accepted mappings."
          value={reconciliation.counts.old.equivalent}
          detail={`${reconciliation.counts.old.unique.toLocaleString()} unique · ${reconciliation.counts.old["needs-reconciliation"].toLocaleString()} need reconciliation`}
          tone="emerald"
        />
        <MetricCard
          label="New equivalent"
          tooltip="Distinct New proteins with at least one accepted equivalence mapping. This count remains independent from the Old count in many-to-many components."
          value={reconciliation.counts.new.equivalent}
          detail={`${reconciliation.counts.new.unique.toLocaleString()} unique · ${reconciliation.counts.new["needs-reconciliation"].toLocaleString()} need reconciliation`}
          tone="blue"
        />
        <MetricCard
          label="Needs reconciliation"
          tooltip="Proteins with no accepted equivalence mapping and at least one candidate pair still needing an analyst decision. A protein becomes unique only after no accepted or pending pair remains."
          value={
            reconciliation.counts.old["needs-reconciliation"] +
            reconciliation.counts.new["needs-reconciliation"]
          }
          detail="Old and New proteins combined"
          tone="violet"
        />
      </div>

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
                            "No Old"}
                          {" ↔ "}
                          {warningRow?.newProtein?.accessions.join(", ") ??
                            "No New"}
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

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart partitions complete protein sequences before approximate matching. Old only and New only mean no exact full-sequence match was detected; those records can still have a close candidate in the other database.">
                Database partition
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Full-sequence identity before approximate matching.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={proteinChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={chartData}
                margin={{ top: 22, left: 0, right: 6 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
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
              <HelpLabel tooltip="The same complete amino-acid sequence was detected in both searches. Metadata such as accession, name, or description may still have changed.">
                Exact
              </HelpLabel>
              <HelpLabel tooltip="No identical full-length sequence was detected in the New search. The protein can still map to a similar New candidate during approximate matching.">
                Old only
              </HelpLabel>
              <HelpLabel tooltip="No identical full-length sequence was detected in the Old search. It may represent a database revision, altered isoform, fragment, or genuinely unmatched candidate.">
                New only
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart counts the best retained New candidate for each Old protein, so lower-ranked alternates do not inflate the biological summary. Sensitivity settings can reclassify pairs, while BLAST HSPs and candidate origins remain fixed.">
                Best crosswalk assessment
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Classification under the current evidence thresholds.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={proteinChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={assessmentData}
                margin={{ top: 22, left: 0, right: 6 }}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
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
              <HelpLabel tooltip="The selected BLAST HSP chain passes identity and Old/New coverage thresholds, and at least the configured number and containment of peptides were detected in both searches.">
                Equivalent
              </HelpLabel>
              <HelpLabel tooltip="At least one unmodified peptide sequence was experimentally detected for both records, but the stricter Likely equivalent sequence and shared-containment gates do not all pass.">
                Related
              </HelpLabel>
              <HelpLabel tooltip="No shared detection, sequence gate, or mapping gate supports the best retained candidate. This raises investigation priority but does not prove a novel HCP.">
                Unique
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart compares distinct unmodified peptide sequences identified in the retained Old and New protein sets. A peptide assigned to multiple proteins within one search is counted once, and unique means that sequence was not detected anywhere in the other search.">
                Peptide summary
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Observed peptide evidence across both database searches.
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
              <HelpLabel tooltip="The number of distinct unmodified peptide sequences identified in the Old database search across all retained proteins. Repeated assignment of the same sequence to multiple proteins does not increase this count.">
                Old total
              </HelpLabel>
              <HelpLabel tooltip="The number of distinct unmodified peptide sequences identified in the New database search across all retained proteins. This reflects observed MS evidence rather than every theoretical peptide in the FASTA database.">
                New total
              </HelpLabel>
              <HelpLabel tooltip="Distinct peptide sequences detected in the Old search but nowhere in the New search. This is peptide-level uniqueness and does not by itself establish that the parent protein is unique.">
                Old unique
              </HelpLabel>
              <HelpLabel tooltip="Distinct peptide sequences detected in the New search but nowhere in the Old search. Database assignment and protein grouping can change even when related protein evidence exists on the Old side.">
                New unique
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
        <Card className="gap-4">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart summarizes analyst decisions across candidate-pair rows. Exact Match and Equivalent are stacked to show accepted crosswalks, while the pending bar combines Unreviewed and Needs Review rows only when they have at least one shared detected peptide.">
                Reviewed decisions summary
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Automatic and analyst-set crosswalk decisions.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={decisionChartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={reviewSummaryData}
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
                  content={<ChartTooltipContent />}
                />
                <Bar
                  dataKey="exactMatch"
                  stackId="decision"
                  fill="var(--color-exactMatch)"
                >
                  <LabelList
                    dataKey="exactMatch"
                    position="center"
                    formatter={(value) =>
                      typeof value === "number" && value > 0
                        ? formatNumber(value)
                        : ""
                    }
                    className="fill-white text-[10px] font-semibold tabular-nums"
                  />
                </Bar>
                <Bar
                  dataKey="equivalent"
                  stackId="decision"
                  fill="var(--color-equivalent)"
                >
                  <LabelList
                    dataKey="equivalent"
                    position="center"
                    formatter={(value) =>
                      typeof value === "number" && value > 0
                        ? formatNumber(value)
                        : ""
                    }
                    className="fill-white text-[10px] font-semibold tabular-nums"
                  />
                </Bar>
                <Bar
                  dataKey="unique"
                  stackId="decision"
                  fill="var(--color-unique)"
                >
                  <LabelList
                    dataKey="unique"
                    position="center"
                    formatter={(value) =>
                      typeof value === "number" && value > 0
                        ? formatNumber(value)
                        : ""
                    }
                    className="fill-white text-[10px] font-semibold tabular-nums"
                  />
                </Bar>
                <Bar
                  dataKey="pending"
                  stackId="decision"
                  fill="var(--color-pending)"
                  radius={[5, 5, 0, 0]}
                >
                  <LabelList
                    dataKey="pending"
                    position="center"
                    formatter={(value) =>
                      typeof value === "number" && value > 0
                        ? formatNumber(value)
                        : ""
                    }
                    className="fill-white text-[10px] font-semibold tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ChartContainer>
            <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 border-t pt-3 text-[11px] text-muted-foreground">
              <HelpLabel tooltip="Exact Match is assigned automatically when both complete protein sequences and their detected peptide sets are identical. Equivalent is assigned automatically when non-identical proteins share more than five detected peptides with 100% containment, or when an analyst selects it.">
                Exact/Equivalent
              </HelpLabel>
              <HelpLabel tooltip="Unique records the analyst conclusion that the Old and New candidates should not be treated as the same protein entity. It is a review decision and remains separate from the computed sequence assessment.">
                Unique
              </HelpLabel>
              <HelpLabel tooltip="This bar combines untouched Unreviewed rows with rows explicitly marked Needs Review, excluding pairs with zero shared detected peptides. It represents peptide-supported candidates that still require a final analyst decision.">
                Unreviewed
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
      </div>

      <ExclusionPanel
        records={project.exclusions?.records ?? []}
        onRestore={legacyReadOnly ? undefined : restoreEvidence}
      />

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-3">
          <ComparisonTable
            project={project}
            onSelect={(row) => setSelectedId(row.id)}
            lastInspectedId={lastInspectedId}
            onReview={legacyReadOnly ? undefined : review}
            onExport={legacyReadOnly ? undefined : onExportTable}
            exporting={exporting}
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
        onExclude={legacyReadOnly ? undefined : excludeEvidence}
      />
    </main>
  );
}
