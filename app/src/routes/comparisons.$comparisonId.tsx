import { useEffect, useRef, useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { AlertTriangle, LoaderCircle } from "lucide-react"
import { toast } from "sonner"

import { ProteinDashboard } from "@/components/protein-dashboard"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/sonner"
import type { ComparisonProject } from "@/lib/domain"
import {
  exportComparisonWorkbook,
  loadComparison,
  saveComparison,
} from "@/lib/server-functions"

export const Route = createFileRoute("/comparisons/$comparisonId")({
  component: ComparisonRoute,
})

function download(content: BlobPart, type: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

function base64Bytes(base64: string) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

function ComparisonRoute() {
  const { comparisonId } = Route.useParams()
  const navigate = useNavigate()
  const [project, setProject] = useState<ComparisonProject>()
  const [loadError, setLoadError] = useState<string>()
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">(
    "saved"
  )
  const [exporting, setExporting] = useState(false)
  const skipNextSave = useRef(true)
  const saveQueue = useRef(Promise.resolve())

  useEffect(() => {
    let active = true
    setProject(undefined)
    setLoadError(undefined)
    skipNextSave.current = true
    void loadComparison({ data: comparisonId })
      .then((loaded) => {
        if (active) setProject(loaded)
      })
      .catch((error: unknown) => {
        if (active)
          setLoadError(
            error instanceof Error
              ? error.message
              : "The comparison could not be loaded."
          )
      })
    return () => {
      active = false
    }
  }, [comparisonId])

  useEffect(() => {
    if (!project) return
    if (skipNextSave.current) {
      skipNextSave.current = false
      return
    }
    setSaveState("saving")
    const timeout = window.setTimeout(() => {
      saveQueue.current = saveQueue.current
        .then(() => saveComparison({ data: { comparisonId, project } }))
        .then(() => setSaveState("saved"))
        .catch((error: unknown) => {
          setSaveState("error")
          toast.error(
            error instanceof Error
              ? error.message
              : "The comparison could not be saved."
          )
        })
    }, 800)
    return () => window.clearTimeout(timeout)
  }, [comparisonId, project])

  useEffect(() => {
    if (saveState !== "saving") return
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener("beforeunload", warnBeforeUnload)
    return () => window.removeEventListener("beforeunload", warnBeforeUnload)
  }, [saveState])

  const exportJson = () => {
    if (!project) return
    download(
      JSON.stringify(project),
      "application/json",
      `hcp-crosswalk-${project.createdAt.slice(0, 10)}.json`
    )
  }
  const exportXlsx = async () => {
    if (!project) return
    setExporting(true)
    try {
      const base64 = await exportComparisonWorkbook({ data: project })
      download(
        base64Bytes(base64),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        `hcp-crosswalk-comparison-${project.createdAt.slice(0, 10)}.xlsx`
      )
      toast.success("Excel report exported.")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "The Excel export failed."
      )
    } finally {
      setExporting(false)
    }
  }

  if (loadError) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-muted/20 p-6">
        <div className="max-w-md rounded-2xl border bg-background p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto size-8 text-destructive" />
          <h1 className="mt-4 text-lg font-semibold">Comparison unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
          <Button className="mt-5" onClick={() => navigate({ to: "/" })}>
            Return home
          </Button>
        </div>
      </main>
    )
  }
  if (!project) {
    return (
      <main className="flex min-h-svh items-center justify-center bg-muted/20">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin" />
          Loading saved comparison…
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-svh bg-muted/20">
      <ProteinDashboard
        project={project}
        onProjectChange={setProject}
        onExportXlsx={exportXlsx}
        onExportJson={exportJson}
        onNewProject={() => {
          setSaveState("saving")
          saveQueue.current = saveQueue.current
            .then(() => saveComparison({ data: { comparisonId, project } }))
            .then(() => navigate({ to: "/" }))
            .catch((error: unknown) => {
              setSaveState("error")
              toast.error(
                error instanceof Error
                  ? error.message
                  : "The comparison could not be saved."
              )
            })
        }}
        exporting={exporting}
        saveState={saveState}
      />
      <Toaster richColors position="top-right" />
    </div>
  )
}
