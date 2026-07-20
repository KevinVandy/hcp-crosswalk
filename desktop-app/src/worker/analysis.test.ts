import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { balancedSettings } from "../shared/domain";

import { compareDatabases } from "./analysis";
import { parseProteinWorkbook } from "./workbook";

describe("protein comparison", () => {
  it.skipIf(
    !existsSync(resolve(process.cwd(), "../UniProtOLD Results.xlsx")) ||
      !existsSync(resolve(process.cwd(), "../UniProtNEW Results.xlsx")),
  )(
    "creates a complete auditable row set from the supplied workbooks",
    async () => {
      const [oldDatabase, newDatabase] = await Promise.all([
        readFile(resolve(process.cwd(), "../UniProtOLD Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtOLD Results.xlsx", "old", 3),
        ),
        readFile(resolve(process.cwd(), "../UniProtNEW Results.xlsx")).then(
          (buffer) =>
            parseProteinWorkbook(buffer, "UniProtNEW Results.xlsx", "new", 3),
        ),
      ]);
      const project = await compareDatabases(
        oldDatabase,
        newDatabase,
        balancedSettings,
      );

      expect(project.rows).toHaveLength(1_156);
      expect(project.counts.both).toBe(170);
      expect(project.counts.oldOnly).toBe(454);
      expect(project.counts.newOnly).toBe(532);
      expect(project.rows.filter((row) => row.exact)).toHaveLength(170);
    },
    60_000,
  );
});
