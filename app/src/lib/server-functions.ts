import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import { compareDatabases } from "./analysis.server"
import {
  createStoredComparison,
  listStoredComparisons,
  loadStoredComparison,
  saveStoredComparison,
} from "./comparison-store.server"
import { balancedSettings } from "./domain"
import type { AnalysisSettings, ComparisonProject } from "./domain"
import { parseProteinWorkbook } from "./workbook.server"

const settingsSchema = z.object({
  minimumPeptides: z.number().int().min(1).max(100),
  identityThreshold: z.number().min(0).max(100),
  queryCoverageThreshold: z.number().min(0).max(100),
  targetCoverageThreshold: z.number().min(0).max(100),
  minimumMappablePeptides: z.number().int().min(0).max(100),
  minimumMappablePercent: z.number().min(0).max(100),
  requireAllSequenceGates: z.boolean(),
  requireAllPeptideGates: z.boolean(),
  proteotypicOnly: z.boolean(),
})
const comparisonIdSchema = z.string().uuid()

export const analyzeWorkbooks = createServerFn({ method: "POST" })
  .validator((formData: FormData) => formData)
  .handler(async ({ data }) => {
    const oldFile = data.get("oldFile")
    const newFile = data.get("newFile")
    if (!(oldFile instanceof File) || !(newFile instanceof File)) {
      throw new Error("Choose both the UniProt Old and UniProt New XLSX files.")
    }
    const rawSettings = data.get("settings")
    const settings: AnalysisSettings = rawSettings
      ? settingsSchema.parse(JSON.parse(String(rawSettings)))
      : balancedSettings
    const [oldDatabase, newDatabase] = await Promise.all([
      parseProteinWorkbook(
        Buffer.from(await oldFile.arrayBuffer()),
        oldFile.name,
        "old",
        settings.minimumPeptides
      ),
      parseProteinWorkbook(
        Buffer.from(await newFile.arrayBuffer()),
        newFile.name,
        "new",
        settings.minimumPeptides
      ),
    ])
    const project = await compareDatabases(oldDatabase, newDatabase, settings)
    return { comparisonId: await createStoredComparison(project) }
  })

export const loadComparison = createServerFn({ method: "GET" })
  .validator((comparisonId: string) => comparisonIdSchema.parse(comparisonId))
  .handler(({ data: comparisonId }) => loadStoredComparison(comparisonId))

export const listComparisons = createServerFn({ method: "GET" }).handler(() =>
  listStoredComparisons()
)

export const saveComparison = createServerFn({ method: "POST" })
  .validator((input: { comparisonId: string; project: ComparisonProject }) => ({
    comparisonId: comparisonIdSchema.parse(input.comparisonId),
    project: input.project,
  }))
  .handler(async ({ data }) => {
    await saveStoredComparison(data.comparisonId, data.project)
    return { savedAt: new Date().toISOString() }
  })

export const importComparisonProject = createServerFn({ method: "POST" })
  .validator((project: ComparisonProject) => project)
  .handler(async ({ data: project }) => ({
    comparisonId: await createStoredComparison(project),
  }))

export const exportComparisonWorkbook = createServerFn({ method: "POST" })
  .validator((project: ComparisonProject) => project)
  .handler(async ({ data: project }) => {
    const ExcelJS = (await import("exceljs")).default
    const workbook = new ExcelJS.Workbook()
    workbook.creator = "HCP Crosswalk"
    workbook.created = new Date(project.createdAt)

    const summary = workbook.addWorksheet("Summary")
    summary.addRows([
      ["HCP Crosswalk comparison", "Value"],
      ["Created", project.createdAt],
      [
        "Engine",
        `${project.engine.name}${project.engine.version ? ` ${project.engine.version}` : ""}`,
      ],
      ["Exact sequence groups", project.counts.both],
      ["Old only", project.counts.oldOnly],
      ["New only", project.counts.newOnly],
      ["Likely equivalent", project.counts.likelyEquivalent],
      ["Related", project.counts.related],
      ["Unique", project.counts.unique],
    ])
    summary.getRow(1).font = { bold: true }
    summary.columns = [{ width: 28 }, { width: 72 }]

    const results = workbook.addWorksheet("Protein comparisons")
    results.columns = [
      { header: "Classification", key: "classification", width: 20 },
      { header: "Source database", key: "sourceSide", width: 16 },
      { header: "Source accession", key: "sourceAccession", width: 24 },
      { header: "Best match accession", key: "targetAccession", width: 24 },
      { header: "Identity %", key: "identity", width: 14 },
      { header: "Query coverage %", key: "queryCoverage", width: 18 },
      { header: "Target coverage %", key: "targetCoverage", width: 18 },
      { header: "Mappable peptides", key: "mappablePeptides", width: 19 },
      { header: "Mappable peptides %", key: "mappablePercent", width: 21 },
      { header: "Source peptide count", key: "peptideCount", width: 20 },
      { header: "Source length", key: "sourceLength", width: 15 },
      { header: "Target length", key: "targetLength", width: 15 },
      { header: "Review status", key: "reviewStatus", width: 18 },
      { header: "Review note", key: "reviewNote", width: 50 },
      { header: "Source description", key: "sourceDescription", width: 60 },
      { header: "Target description", key: "targetDescription", width: 60 },
      { header: "Source sequence", key: "sourceSequence", width: 70 },
      { header: "Target sequence", key: "targetSequence", width: 70 },
    ]
    for (const row of project.rows) {
      results.addRow({
        classification: row.classification,
        sourceSide: row.exact
          ? "Both"
          : row.sourceSide === "old"
            ? "Old"
            : "New",
        sourceAccession: row.source.accessions.join("; "),
        targetAccession: row.target?.accessions.join("; ") ?? "",
        identity: row.metrics?.identity ?? "",
        queryCoverage: row.metrics?.queryCoverage ?? "",
        targetCoverage: row.metrics?.targetCoverage ?? "",
        mappablePeptides: row.mappablePeptideCount,
        mappablePercent: row.mappablePeptidePercent,
        peptideCount: row.source.peptideCount,
        sourceLength: row.source.length,
        targetLength: row.target?.length ?? "",
        reviewStatus: row.reviewStatus,
        reviewNote: row.reviewNote,
        sourceDescription: row.source.descriptions.join("; "),
        targetDescription: row.target?.descriptions.join("; ") ?? "",
        sourceSequence: row.source.sequence,
        targetSequence: row.target?.sequence ?? "",
      })
    }
    results.getRow(1).font = { bold: true }
    results.autoFilter = { from: "A1", to: "R1" }
    results.views = [{ state: "frozen", ySplit: 1 }]

    const settings = workbook.addWorksheet("Settings and provenance")
    settings.addRows([
      ["Setting", "Value"],
      ...Object.entries(project.settings),
      ["Old file", project.oldDatabase.summary.fileName],
      ["Old sheet", project.oldDatabase.summary.sheetName],
      ["New file", project.newDatabase.summary.fileName],
      ["New sheet", project.newDatabase.summary.sheetName],
      ["Engine message", project.engine.message],
    ])
    settings.getRow(1).font = { bold: true }
    settings.columns = [{ width: 34 }, { width: 100 }]

    const buffer = await workbook.xlsx.writeBuffer()
    return Buffer.from(buffer).toString("base64")
  })
