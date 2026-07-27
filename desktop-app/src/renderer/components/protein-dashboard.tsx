import { useState } from "react";
import {
  Check,
  CircleAlert,
  Database,
  Dna,
  FileDown,
  FileJson,
  FlaskConical,
  HardDrive,
  LoaderCircle,
  Settings2,
  Sparkles,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { ComparisonDetailSheet } from "@/components/comparison-detail-sheet";
import { ComparisonTable } from "@/components/comparison-table";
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
import { applyProjectSettings } from "@/lib/domain";
import { cn } from "@/lib/utils";
import type {
  AnalysisSettings,
  ComparisonProject,
  ReviewStatus,
} from "@/lib/domain";

const chartConfig = {
  value: { label: "Proteins", color: "var(--chart-2)" },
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
    <Card className="gap-4 shadow-none">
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
  max = 100,
}: {
  label: string;
  tooltip: string;
  value: number;
  onChange: (value: number) => void;
  suffix?: string;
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
        min={0}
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
    <Card className="h-fit gap-5 shadow-none xl:sticky xl:top-5">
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
            <HelpLabel tooltip="Sequence evidence comes from the pairwise alignment saved for each directional comparison. Query and target remain algorithm terms here because these settings still apply to the original analysis direction, even though the report views normalize records to Old and New.">
              Sequence evidence
            </HelpLabel>
          </p>
          <ThresholdControl
            label="Identity"
            tooltip="The minimum percentage of aligned amino-acid positions that must be identical. Raising it demands closer residue agreement; changing it only reclassifies the existing alignment."
            value={settings.identityThreshold}
            onChange={(value) => set("identityThreshold", value)}
          />
          <ThresholdControl
            label="Query coverage"
            tooltip="Query means the source protein that originally produced this saved comparison row, which can be Old or New. This threshold prevents a small matching fragment from representing the whole source protein."
            value={settings.queryCoverageThreshold}
            onChange={(value) => set("queryCoverageThreshold", value)}
          />
          <ThresholdControl
            label="Target coverage"
            tooltip="Target means the saved best-match protein from the opposite search. This threshold requires enough of that candidate to align and can expose truncations, extensions, or domain-only matches."
            value={settings.targetCoverageThreshold}
            onChange={(value) => set("targetCoverageThreshold", value)}
          />
          <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
            <div>
              <p className="text-xs font-medium">
                <HelpLabel tooltip="When enabled, identity, query coverage, and target coverage must all meet their thresholds. When disabled, any one can pass, which is much more permissive for partial or uneven matches.">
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
            <HelpLabel tooltip="Peptide evidence uses the sequences actually identified in the MS search, not just predicted protein similarity. These gates retain their existing directional calculation while the detail view presents Old and New detections independently.">
              Peptide evidence
            </HelpLabel>
          </p>
          <ThresholdControl
            label="Mappable peptides"
            tooltip="The minimum number of observed source peptide sequences that must also occur exactly in the saved best-match protein. This remains the existing assessment calculation and is distinct from the new display-only shared-detection count."
            value={settings.minimumMappablePeptides}
            max={15}
            suffix=""
            onChange={(value) => set("minimumMappablePeptides", value)}
          />
          <ThresholdControl
            label="Mappable fraction"
            tooltip="The mapped fraction is mapped source peptides divided by all considered source peptides for the original row direction. It prevents a protein with many observed peptides from passing because only a few happen to occur in the candidate sequence."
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
                <HelpLabel tooltip="When enabled, both the mapped-peptide count and mapped fraction must meet their thresholds. When disabled, either one can pass, so a high count or high fraction alone may support equivalence.">
                  Require both peptide gates
                </HelpLabel>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Off means count or percentage may pass.
              </p>
            </div>
            <Switch
              aria-label="Require both peptide gates"
              checked={settings.requireAllPeptideGates}
              onCheckedChange={(value) => set("requireAllPeptideGates", value)}
            />
          </div>
        </div>
        <Alert className="border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
          <CircleAlert />
          <AlertTitle>Balanced preset</AlertTitle>
          <AlertDescription>
            90% identity, 80% coverage on both sequences, and ≥3 mapped peptides
            covering ≥50%.
          </AlertDescription>
        </Alert>
      </CardContent>
    </Card>
  );
}

export function ProteinDashboard({
  project,
  onProjectChange,
  onExportXlsx,
  onExportJson,
  onNewProject,
  exporting,
  saveState,
  desktopShell = false,
}: {
  project: ComparisonProject;
  onProjectChange: (project: ComparisonProject) => void;
  onExportXlsx: () => void;
  onExportJson: () => void;
  onNewProject: () => void;
  exporting: boolean;
  saveState: "saved" | "saving" | "error";
  desktopShell?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const selected = project.rows.find((row) => row.id === selectedId);
  const chartData = [
    { label: "Exact", value: project.counts.both, fill: "#059669" },
    { label: "Old only", value: project.counts.oldOnly, fill: "#64748b" },
    { label: "New only", value: project.counts.newOnly, fill: "#0ea5e9" },
  ];
  const assessmentData = [
    {
      label: "Equivalent",
      value: project.counts.likelyEquivalent,
      fill: "#0891b2",
    },
    { label: "Related", value: project.counts.related, fill: "#d97706" },
    { label: "Unique", value: project.counts.unique, fill: "#e11d48" },
  ];

  const updateSettings = (settings: AnalysisSettings) =>
    onProjectChange(applyProjectSettings(project, settings));
  const review = (id: string, status: ReviewStatus, note: string) => {
    onProjectChange({
      ...project,
      rows: project.rows.map((row) =>
        row.id === id
          ? { ...row, reviewStatus: status, reviewNote: note }
          : row,
      ),
    });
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
            <ModeToggle />
            <Button variant="outline" onClick={onNewProject}>
              New comparison
            </Button>
            <Button variant="outline" onClick={onExportJson}>
              <FileJson />
              Project JSON
            </Button>
            <Button onClick={onExportXlsx} disabled={exporting}>
              <FileDown />
              {exporting ? "Preparing…" : "Export XLSX"}
            </Button>
          </div>
        </div>
      )}

      {project.engine.name !== "NCBI BLAST+" && (
        <Alert className="mb-5 border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <CircleAlert />
          <AlertTitle>Exploratory alignment engine</AlertTitle>
          <AlertDescription>{project.engine.message}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Sequence groups"
          tooltip="Proteins with identical full amino-acid sequences within one result set are grouped together even if their accessions or FASTA headers differ. This is the number of saved directional comparison rows; the table below adds a separate Old-protein presentation grouping."
          value={project.rows.length}
          detail={`${project.oldDatabase.summary.sequenceGroups} Old · ${project.newDatabase.summary.sequenceGroups} New`}
          tone="slate"
        />
        <MetricCard
          label="Exact in both"
          tooltip="A complete amino-acid sequence was detected in both Old and New. Accessions, preferred names, and descriptions can still differ, so both records remain visible in the comparison sidebar."
          value={project.counts.both}
          detail="Identical full protein sequence"
          tone="emerald"
        />
        <MetricCard
          label="Likely equivalent"
          tooltip="The sequences are not identical, but both the sequence-evidence and peptide-evidence gates pass under the current settings. This is strong crosswalk evidence, not proof that every annotation or biological isoform is interchangeable."
          value={project.counts.likelyEquivalent}
          detail="Passes sequence and peptide gates"
          tone="blue"
        />
        <MetricCard
          label="Potentially unique"
          tooltip="Neither evidence group passes for the saved best candidate under the current settings. Treat this as a prioritized follow-up flag rather than proof that the protein is biologically new or absent from the other database."
          value={project.counts.unique}
          detail="Fails current equivalence gates"
          tone="violet"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="gap-4 shadow-none">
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
              config={chartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{ left: 10, right: 28 }}
              >
                <CartesianGrid horizontal={false} />
                <YAxis
                  dataKey="label"
                  type="category"
                  tickLine={false}
                  axisLine={false}
                  width={68}
                />
                <XAxis type="number" hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={5} />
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
        <Card className="gap-4 shadow-none">
          <CardHeader>
            <CardTitle>
              <HelpLabel tooltip="This chart classifies non-exact directional comparison rows using their saved alignment and mapped-peptide evidence. The counts can change with sensitivity settings, while the underlying candidate pairs and alignments remain fixed.">
                Unmatched sequence assessment
              </HelpLabel>
            </CardTitle>
            <CardDescription>
              Classification under the current evidence thresholds.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-[220px] w-full"
            >
              <BarChart data={assessmentData} margin={{ left: 0, right: 6 }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis hide />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent hideLabel />}
                />
                <Bar dataKey="value" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ChartContainer>
            <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 border-t pt-3 text-[11px] text-muted-foreground">
              <HelpLabel tooltip="Both alignment-based sequence evidence and directional mapped-peptide evidence pass. This supports treating the records as the same underlying protein for crosswalk purposes.">
                Equivalent
              </HelpLabel>
              <HelpLabel tooltip="Only one evidence group passes: either the sequence alignment or peptide gates, but not both. These candidates normally need analyst review because their evidence is mixed.">
                Related
              </HelpLabel>
              <HelpLabel tooltip="Neither evidence group passes for the saved candidate under current settings. This raises investigation priority but does not by itself prove a novel HCP.">
                Unique
              </HelpLabel>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <ComparisonTable
          project={project}
          onSelect={(row) => setSelectedId(row.id)}
        />
        <SettingsPanel settings={project.settings} onChange={updateSettings} />
      </div>

      <ComparisonDetailSheet
        row={selected}
        onClose={() => setSelectedId(undefined)}
        onReview={review}
      />
    </main>
  );
}
