import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { ComparisonProject } from "../shared/domain";
import { similarDefaults, similarRows } from "../shared/fasta-results";
import {
  alignFastaExplorer,
  closeFastaExplorerSession,
  createFastaExplorerSession,
  findFastaSimilar,
  getFastaExplorerDetails,
  searchFastaExplorer,
} from "./fasta-explorer";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function fastaFiles() {
  const directory = await mkdtemp(path.join(tmpdir(), "fasta-explorer-test-"));
  temporaryDirectories.push(directory);
  const oldPath = path.join(directory, "old.fasta");
  const newPath = path.join(directory, "new.fasta");
  await Promise.all([
    writeFile(
      oldPath,
      ">sp|OLD1|TGFB1_CRIGR Transforming growth factor beta OS=Cricetulus griseus OX=10029 GN=Tgfb1\nMPEPTIDEAA\n>sp|OLD2|OTHER_CRIGR Other protein OS=Cricetulus griseus OX=10029\nAAAAAAAAAA\n>sp|OLD3|TGFB2_CRIGR Transforming growth factor beta-2 OS=Cricetulus griseus OX=10029\nCCCCCCCCCC\n",
    ),
    writeFile(
      newPath,
      ">sp|NEW1|TGFB1_NEW Transforming growth factor beta homolog OS=Cricetulus griseus OX=10029\nMPEPTIDEBB\n",
    ),
  ]);
  return { oldPath, newPath };
}

describe("FASTA Explorer", () => {
  it("filters and sorts all matching FASTA records before slicing a page", async () => {
    const files = await fastaFiles();
    const session = await createFastaExplorerSession(files);
    const results = searchFastaExplorer({
      sessionId: session.id,
      query: "",
      field: "all-text",
      side: "both",
      limit: 1,
      view: {
        filters: {
          database: "old",
          name: "GROWTH",
          accession: "ol",
          lengthMin: "10",
          lengthMax: "10",
        },
        sort: { field: "accession", descending: true },
      },
    });
    expect(results.total).toBe(2);
    expect(results.entries.map((entry) => entry.accession)).toEqual(["OLD3"]);
    closeFastaExplorerSession(session.id);
  });

  it("searches two FASTA files without a reconciliation project", async () => {
    const files = await fastaFiles();
    const session = await createFastaExplorerSession(files);
    const result = searchFastaExplorer({
      sessionId: session.id,
      query: "transforming growth factor beta",
      side: "both",
      field: "all-text",
    });
    expect(session.projectConnected).toBe(false);
    expect(result.total).toBe(3);
    expect(result.entries.map((entry) => entry.accession)).toEqual([
      "NEW1",
      "OLD1",
      "OLD3",
    ]);
    expect(result.entries.every((entry) => !entry.detected)).toBe(true);
    closeFastaExplorerSession(session.id);
  });

  it("adds read-only detected peptide context from a project", async () => {
    const files = await fastaFiles();
    const project = {
      version: 2,
      oldDatabase: {
        proteins: [
          {
            accessions: ["OLD1"],
            peptides: [{ sequence: "PEPTIDE" }],
          },
        ],
      },
      newDatabase: { proteins: [] },
    } as unknown as ComparisonProject;
    const session = await createFastaExplorerSession({ ...files, project });
    const result = searchFastaExplorer({
      sessionId: session.id,
      query: "OLD1",
      side: "old",
      field: "accession",
    });
    expect(session.projectConnected).toBe(true);
    expect(result.entries[0]).toMatchObject({
      accession: "OLD1",
      detected: true,
      detectedPeptides: ["PEPTIDE"],
    });
    closeFastaExplorerSession(session.id);
  });

  it("supports scoped fields, Boolean logic, exact phrases, sequence search, and details", async () => {
    const files = await fastaFiles();
    const session = await createFastaExplorerSession(files);
    const exactName = searchFastaExplorer({
      sessionId: session.id,
      query: '"transforming growth factor beta"',
      side: "old",
      field: "name",
    });
    expect(exactName.entries.map((entry) => entry.accession)).toEqual(["OLD1"]);
    const accessions = searchFastaExplorer({
      sessionId: session.id,
      query: "OLD1\nOLD3",
      side: "old",
      field: "accession",
    });
    expect(accessions.entries.map((entry) => entry.accession)).toEqual([
      "OLD1",
      "OLD3",
    ]);
    const sequence = searchFastaExplorer({
      sessionId: session.id,
      query: "peptide",
      side: "old",
      field: "sequence",
    });
    expect(sequence.entries[0].accession).toBe("OLD1");
    const typedOr = searchFastaExplorer({
      sessionId: session.id,
      query: 'OLD2 or "transforming growth factor"',
      side: "old",
      field: "all-text",
    });
    expect(typedOr.entries.map((entry) => entry.accession)).toEqual([
      "OLD1",
      "OLD2",
      "OLD3",
    ]);
    const precedence = searchFastaExplorer({
      sessionId: session.id,
      query: '"transforming growth factor" and beta-2 or OLD2',
      side: "old",
      field: "header",
    });
    expect(precedence.entries.map((entry) => entry.accession)).toEqual([
      "OLD2",
      "OLD3",
    ]);
    expect(() =>
      searchFastaExplorer({
        sessionId: session.id,
        query: "PEP*IDE",
        side: "both",
        field: "sequence",
      }),
    ).toThrow(/wildcards are not/i);
    const [detail] = getFastaExplorerDetails({
      sessionId: session.id,
      entries: [{ side: "old", accession: "OLD1" }],
    });
    expect(detail.header).toContain("sp|OLD1|TGFB1_CRIGR");
    expect(detail.sequence).toBe("MPEPTIDEAA");
    expect(detail.fasta).toBe(`>${detail.header}\nMPEPTIDEAA\n`);
    closeFastaExplorerSession(session.id);
  });
});

const realOldFasta = process.env.HCP_EXPLORER_OLD_FASTA;
const realNewFasta = process.env.HCP_EXPLORER_NEW_FASTA;
const realBlastDirectory = process.env.HCP_CROSSWALK_BLAST_BIN_DIR;

// Opt in only with the reference UniProt pair used to establish these counts.
it.skipIf(
  !realOldFasta ||
    !realNewFasta ||
    process.env.HCP_EXPLORER_VALIDATE_COUNTS !== "1",
)(
  "reproduces the four UniProt shared-peptide benchmarks from full FASTA records",
  async () => {
    const session = await createFastaExplorerSession({
      oldPath: realOldFasta!,
      newPath: realNewFasta!,
    });
    try {
      for (const [source, target, expected] of [
        ["G3INC5", "G3INC5", 18],
        ["G3I474", "A4URF0", 2],
        ["G3IA12", "A0A8C2MC57", 7],
        ["G3IA12", "A0A3L7H5L6", 4],
      ] as const) {
        const [query, hit] = getFastaExplorerDetails({
          sessionId: session.id,
          entries: [
            { side: "old", accession: source },
            { side: "new", accession: target },
          ],
        });
        const [row] = similarRows(
          query.sequence,
          [hit],
          [hit.sequence],
          similarDefaults,
        );
        expect(row.count, source + " vs " + target).toBe(expected);
        expect(row.shared).toHaveLength(expected);
      }
    } finally {
      closeFastaExplorerSession(session.id);
    }
  },
  30000,
);

describe.skipIf(!realOldFasta || !realNewFasta || !realBlastDirectory)(
  "FASTA Explorer real-file integration",
  () => {
    it("searches, finds cross-database similarities, and aligns real entries", async () => {
      const session = await createFastaExplorerSession({
        oldPath: realOldFasta!,
        newPath: realNewFasta!,
      });
      const accession = searchFastaExplorer({
        sessionId: session.id,
        query: "G3IA12",
        side: "old",
        field: "accession",
      });
      expect(accession.total).toBeGreaterThan(0);
      const query = accession.entries[0];
      const matches = await findFastaSimilar({
        sessionId: session.id,
        query,
        targetSide: "new",
        limit: 3,
        blastBinDirectory: realBlastDirectory,
      });
      expect(matches.length).toBeGreaterThan(0);
      expect(matches[0].similarity?.identity).toBeGreaterThan(0);
      expect(matches[0].similarity?.queryCoverage).toBeGreaterThan(0);
      const alignment = await alignFastaExplorer({
        sessionId: session.id,
        left: query,
        right: matches[0],
        blastBinDirectory: realBlastDirectory,
      });
      expect(alignment.hsps.length).toBeGreaterThan(0);
      expect(alignment.identity).toBeGreaterThan(0);
      expect(alignment.fullLength.leftAligned.replaceAll("-", "")).toHaveLength(
        alignment.left.length,
      );
      expect(
        alignment.fullLength.rightAligned.replaceAll("-", ""),
      ).toHaveLength(alignment.right.length);
      closeFastaExplorerSession(session.id);
    }, 120_000);
  },
);
