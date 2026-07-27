import { useEffect, useRef, useState } from "react"
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router"
import {
  ArrowRight,
  CheckCircle2,
  Database,
  Dna,
  FileJson,
  FileSpreadsheet,
  FlaskConical,
  Gauge,
  History,
  LoaderCircle,
  LockKeyhole,
  UploadCloud,
} from "lucide-react"
import { toast } from "sonner"

import { HelpLabel } from "@/components/help-tooltip"
import { ModeToggle } from "@/components/mode-toggle"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Toaster } from "@/components/ui/sonner"
import { cn } from "@/lib/utils"
import { balancedSettings } from "@/lib/domain"
import type {
  AnalysisSettings,
  ComparisonProject,
  StoredComparisonSummary,
} from "@/lib/domain"
import {
  analyzeWorkbooks,
  importComparisonProject,
  listComparisons,
} from "@/lib/server-functions"

export const Route = createFileRoute("/")({ component: App })

function FilePicker({
  label,
  tooltip,
  description,
  file,
  onFile,
  accent,
}: {
  label: string
  tooltip: string
  description: string
  file?: File
  onFile: (file: File) => void
  accent: "slate" | "blue"
}) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const accept = (candidate?: File) => {
    if (!candidate) return
    if (!candidate.name.toLowerCase().endsWith(".xlsx")) {
      toast.error("Please choose an .xlsx workbook.")
      return
    }
    onFile(candidate)
  }
  return (
    <button
      type="button"
      className={cn(
        "group flex min-h-48 w-full flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center transition",
        dragging
          ? "border-primary bg-primary/5"
          : "border-border bg-muted/20 hover:border-primary/40 hover:bg-muted/40"
      )}
      onClick={() => input.current?.click()}
      onDragEnter={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        accept(event.dataTransfer.files[0])
      }}
    >
      <Input
        ref={input}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(event) => accept(event.target.files?.[0])}
      />
      <span
        className={cn(
          "mb-4 flex size-12 items-center justify-center rounded-2xl shadow-sm",
          accent === "blue"
            ? "bg-sky-600 text-white"
            : "bg-slate-900 text-white"
        )}
      >
        {file ? (
          <CheckCircle2 className="size-5" />
        ) : (
          <UploadCloud className="size-5" />
        )}
      </span>
      <p className="text-sm font-semibold">
        <HelpLabel tooltip={tooltip}>{label}</HelpLabel>
      </p>
      {file ? (
        <>
          <p className="mt-2 max-w-full truncate font-mono text-xs text-primary">
            {file.name}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {(file.size / 1_000_000).toFixed(1)} MB · click to replace
          </p>
        </>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          <p className="mt-4 text-[11px] font-medium text-primary">
            Drop XLSX here or browse
          </p>
        </>
      )}
    </button>
  )
}

function UploadWorkspace({
  onComplete,
  onImport,
  recentComparisons,
}: {
  onComplete: (comparisonId: string) => void
  onImport: (file: File) => void
  recentComparisons: StoredComparisonSummary[]
}) {
  const [oldFile, setOldFile] = useState<File>()
  const [newFile, setNewFile] = useState<File>()
  const [settings, setSettings] = useState<AnalysisSettings>(balancedSettings)
  const [working, setWorking] = useState(false)
  const importInput = useRef<HTMLInputElement>(null)

  const analyze = async () => {
    if (!oldFile || !newFile) {
      toast.error("Choose both workbooks before starting the comparison.")
      return
    }
    setWorking(true)
    try {
      const formData = new FormData()
      formData.append("oldFile", oldFile)
      formData.append("newFile", newFile)
      formData.append("settings", JSON.stringify(settings))
      const result = await analyzeWorkbooks({ data: formData })
      onComplete(result.comparisonId)
      toast.success("Protein comparison is ready.")
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "The workbooks could not be analyzed."
      )
    } finally {
      setWorking(false)
    }
  }

  return (
    <main>
      <header className="border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-xl bg-slate-950 text-white">
              <Dna className="size-4" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight">
                HCP Crosswalk
              </p>
              <p className="text-[10px] tracking-[0.16em] text-muted-foreground uppercase">
                HCP sequence intelligence
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ModeToggle />
            <Badge variant="outline" className="hidden sm:flex">
              <LockKeyhole className="size-3" />
              Runs locally
            </Badge>
            <input
              ref={importInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(event) =>
                event.target.files?.[0] && onImport(event.target.files[0])
              }
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => importInput.current?.click()}
            >
              <FileJson />
              Open project
            </Button>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden border-b bg-slate-950 text-white">
        <div className="pointer-events-none absolute inset-0 [background-image:radial-gradient(circle_at_20%_20%,#0ea5e9_0,transparent_35%),radial-gradient(circle_at_80%_0%,#10b981_0,transparent_25%)] opacity-30" />
        <div className="relative mx-auto grid max-w-[1400px] gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.25fr_.75fr] lg:px-8 lg:py-20">
          <div>
            <Badge className="border-white/15 bg-white/10 text-sky-100">
              <FlaskConical className="size-3" />
              Proteomics comparison workspace
            </Badge>
            <h1 className="mt-5 max-w-3xl text-4xl leading-[1.08] font-semibold tracking-[-0.035em] sm:text-5xl">
              Find the protein changes that actually matter.
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-7 text-slate-300">
              Reconcile UniProt database updates using full-sequence similarity
              and the peptides observed in your MS search—not accession names
              alone.
            </p>
            <div className="mt-8 flex flex-wrap gap-x-7 gap-y-3 text-xs text-slate-300">
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-400" />
                Direct Skyline XLSX import
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-400" />
                BLAST-ready matching
              </span>
              <span className="flex items-center gap-2">
                <CheckCircle2 className="size-4 text-emerald-400" />
                Auditable evidence export
              </span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 self-end">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <Database className="size-4 text-sky-300" />
              <p className="mt-6 text-2xl font-semibold">2-way</p>
              <p className="mt-1 text-xs text-slate-400">Old ↔ New best hits</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <Gauge className="size-4 text-emerald-300" />
              <p className="mt-6 text-2xl font-semibold">6 gates</p>
              <p className="mt-1 text-xs text-slate-400">
                Sequence + peptide evidence
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="mb-6">
          <p className="text-xs font-semibold tracking-[0.14em] text-sky-700 uppercase dark:text-sky-300">
            Step 1 · Add the search results
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">
            Choose the two Skyline workbooks
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The app selects the largest populated sheet, filters Identified =
            TRUE, and counts unique bare peptide sequence + start/end position.
          </p>
        </div>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Card className="shadow-none">
            <CardContent className="grid gap-4 p-4 sm:grid-cols-2">
              <FilePicker
                label="UniProt Old results"
                tooltip="Choose the Skyline export produced by searching the raw MS data against the older FASTA database. For a controlled comparison, the raw files and search settings should match the New search; only the protein database should differ."
                description="Archived CHO database search"
                file={oldFile}
                onFile={setOldFile}
                accent="slate"
              />
              <FilePicker
                label="UniProt New results"
                tooltip="Choose the Skyline export produced from the same raw MS data and search settings, but using the newer FASTA database. The app treats this workbook as the New side of every cross-database match."
                description="Updated CHO database search"
                file={newFile}
                onFile={setNewFile}
                accent="blue"
              />
            </CardContent>
          </Card>
          <Card className="gap-5 shadow-none">
            <CardHeader>
              <CardTitle>
                <HelpLabel tooltip="This filter determines which protein identifications are retained before identical sequences are grouped and cross-database matching begins. Filtering first keeps low-evidence proteins from becoming comparison candidates.">
                  Import filter
                </HelpLabel>
              </CardTitle>
              <CardDescription>
                Applied independently to each accession before grouping
                identical sequences.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <div className="flex items-center justify-between">
                  <Label>
                    <HelpLabel tooltip="A peptide is counted as unique-by-position using its unmodified sequence plus its start and end positions in the protein. Proteins below this count are excluded before sequence grouping and comparison, reducing weak identifications.">
                      Minimum unique peptides
                    </HelpLabel>
                  </Label>
                  <span className="rounded-md bg-muted px-2 py-1 font-mono text-xs font-semibold">
                    {settings.minimumPeptides}
                  </span>
                </div>
                <Slider
                  aria-label="Minimum unique peptides"
                  className="mt-4"
                  value={[settings.minimumPeptides]}
                  min={1}
                  max={10}
                  step={1}
                  onValueChange={(value) =>
                    setSettings({
                      ...settings,
                      minimumPeptides: Array.isArray(value)
                        ? (value[0] ?? 3)
                        : value,
                    })
                  }
                />
                <p className="mt-3 text-xs leading-5 text-muted-foreground">
                  Unique key: unmodified peptide sequence plus its first and
                  last protein position.
                </p>
              </div>
              <Alert>
                <FileSpreadsheet />
                <AlertTitle>XLSX is supported directly</AlertTitle>
                <AlertDescription>
                  No CSV conversion is required. Formula results and rich-text
                  headers are normalized during import.
                </AlertDescription>
              </Alert>
              <Button
                size="lg"
                className="w-full"
                disabled={!oldFile || !newFile || working}
                onClick={analyze}
              >
                {working ? (
                  <>
                    <LoaderCircle className="animate-spin" />
                    Analyzing proteins…
                  </>
                ) : (
                  <>
                    Run comparison
                    <ArrowRight />
                  </>
                )}
              </Button>
              {working && (
                <div className="space-y-2">
                  <Progress value={66} />
                  <p className="text-center text-[11px] text-muted-foreground">
                    Parsing peptides, grouping sequences, then finding
                    reciprocal candidates. Large files may take a minute.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
        {recentComparisons.length > 0 && (
          <div className="mt-10 border-t pt-8">
            <div className="mb-4 flex items-center gap-2">
              <History className="size-4 text-primary" />
              <div>
                <h2 className="text-sm font-semibold">Recent comparisons</h2>
                <p className="text-xs text-muted-foreground">
                  Saved as local JSON files and available after a reload.
                </p>
              </div>
            </div>
            <div className="grid gap-3 lg:grid-cols-2">
              {recentComparisons.slice(0, 6).map((comparison) => (
                <Link
                  key={comparison.id}
                  to="/comparisons/$comparisonId"
                  params={{ comparisonId: comparison.id }}
                  className="group flex items-center justify-between gap-4 rounded-xl border bg-background p-4 transition hover:border-primary/40 hover:shadow-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {comparison.oldFileName} ↔ {comparison.newFileName}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {comparison.counts.both} exact ·{" "}
                      {comparison.counts.oldOnly} Old only ·{" "}
                      {comparison.counts.newOnly} New only
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(comparison.updatedAt).toLocaleDateString()}
                    </p>
                    <ArrowRight className="mt-2 ml-auto size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  )
}

function App() {
  const navigate = useNavigate()
  const [recentComparisons, setRecentComparisons] = useState<
    StoredComparisonSummary[]
  >([])

  useEffect(() => {
    void listComparisons()
      .then(setRecentComparisons)
      .catch(() => undefined)
  }, [])

  const importProject = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as Partial<ComparisonProject>
      if (
        parsed.version !== 1 ||
        !Array.isArray(parsed.rows) ||
        !parsed.settings
      )
        throw new Error("This is not a compatible HCP Crosswalk project.")
      const result = await importComparisonProject({
        data: parsed as ComparisonProject,
      })
      toast.success("Project imported and saved locally.")
      await navigate({
        to: "/comparisons/$comparisonId",
        params: { comparisonId: result.comparisonId },
      })
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not open this project."
      )
    }
  }
  return (
    <div className="min-h-svh bg-muted/20">
      <UploadWorkspace
        onComplete={(comparisonId) =>
          void navigate({
            to: "/comparisons/$comparisonId",
            params: { comparisonId },
          })
        }
        onImport={importProject}
        recentComparisons={recentComparisons}
      />
      <Toaster richColors position="top-right" />
    </div>
  )
}
