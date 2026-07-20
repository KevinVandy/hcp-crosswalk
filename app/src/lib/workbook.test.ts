import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { parseProteinWorkbook } from "./workbook.server"

describe("Skyline workbook import", () => {
  it.skipIf(
    !existsSync(resolve(process.cwd(), "../UniProtOLD Results.xlsx")) ||
      !existsSync(resolve(process.cwd(), "../UniProtNEW Results.xlsx"))
  )(
    "reproduces the supplied sequence-level partition after filtering",
    async () => {
      const [oldDatabase, newDatabase] = await Promise.all([
        readFile(resolve(process.cwd(), "../UniProtOLD Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtOLD Results.xlsx", "old", 3)
        ),
        readFile(resolve(process.cwd(), "../UniProtNEW Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtNEW Results.xlsx", "new", 3)
        ),
      ])

      const oldSequences = new Set(
        oldDatabase.proteins.map((protein) => protein.sequence)
      )
      const newSequences = new Set(
        newDatabase.proteins.map((protein) => protein.sequence)
      )
      const both = [...oldSequences].filter((sequence) =>
        newSequences.has(sequence)
      ).length

      expect(oldDatabase.summary.rowsRead).toBe(7_379)
      expect(newDatabase.summary.rowsRead).toBe(9_186)
      expect(oldSequences.size).toBe(624)
      expect(newSequences.size).toBe(702)
      expect(both).toBe(170)
      expect(oldSequences.size - both).toBe(454)
      expect(newSequences.size - both).toBe(532)
    },
    30_000
  )
})
