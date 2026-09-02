import { describe, expect, it } from "vitest";

import type {
  NormalizationReviewDecision,
  NormalizationSettings,
} from "../shared/domain";

import { parseProteinPilotSide, previewProteinPilotSide } from "./proteinpilot";

const settings: NormalizationSettings = {
  confidenceThreshold: 95,
  minimumPeptideLength: 6,
  confidenceInclusive: true,
  intensityAggregation: "mean",
  upstreamFiltered: true,
  upstreamFilteringNote: "Product proteins removed by originating laboratory.",
};

const fasta = Buffer.from(
  [
    ">sp|CHO1|CHO1_CRIGR Example CHO protein OS=Cricetulus griseus OX=10029 GN=Cho1 PE=1 SV=1",
    "MAAAAAPEPTIDEKQQQQQ",
    ">tr|CHO2|CHO2_CRIGR Second CHO protein OS=Cricetulus griseus OX=10029 GN=Cho2 PE=3 SV=1",
    "MBBBBBSECONDPEPKRRRR",
  ].join("\n"),
);

const header = [
  "Accessions",
  "Names",
  "Conf",
  "Sequence",
  "Modifications",
  "Intensity (Peptide)",
].join("\t");

const results = Buffer.from(
  [
    header,
    [
      "sp|CHO1|CHO1_CRIGR",
      "Example CHO protein",
      "95",
      "PEPTIDE",
      "",
      "100",
    ].join("\t"),
    [
      "sp|CHO1|CHO1_CRIGR",
      "Example CHO protein",
      "99",
      "PEPTIDE",
      "Oxidation@2",
      "300",
    ].join("\t"),
    ["sp|CHO1|CHO1_CRIGR", "Example CHO protein", "99", "AAAA", "", "900"].join(
      "\t",
    ),
    [
      "RRRRRsp|CHO1|CHO1_CRIGR",
      "REVERSED Example",
      "99",
      "PEPTIDE",
      "",
      "700",
    ].join("\t"),
    [
      "sp|CHO1|CHO1_CRIGR; sp|MOUSE1|MOUSE1_MOUSE",
      "CHO and mouse keratin",
      "99",
      "PEPTIDE",
      "",
      "500",
    ].join("\t"),
    ["P00761_TRYP_PIG", "Pig trypsin", "99", "TRYPSI", "", "400"].join("\t"),
    [
      "sp|CHO2|CHO2_CRIGR",
      "Second CHO protein",
      "94",
      "SECONDPEP",
      "",
      "600",
    ].join("\t"),
  ].join("\n"),
);

describe("ProteinPilot normalization", () => {
  it("previews clean-FASTA scope, thresholds, and review groups", () => {
    const preview = previewProteinPilotSide({
      side: "new",
      resultBuffer: results,
      resultFileName: "new.txt",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
    });

    expect(preview.summary).toMatchObject({
      rowsRead: 7,
      confidenceAcceptedRows: 6,
      shortPeptideRows: 1,
      reverseDecoyRows: 1,
      nonFastaRows: 1,
      mixedAssignmentRows: 1,
      fastaEntries: 2,
      fastaChoEntries: 2,
    });
    expect(preview.reviewItems.map((item) => item.kind).sort()).toEqual([
      "mixed-assignment",
      "non-fasta",
      "reverse-decoy",
    ]);
    expect(
      preview.reviewItems.find((item) => item.kind === "non-fasta"),
    ).toMatchObject({ suggestedCategory: "digestion-enzyme" });
  });

  it("averages accepted peptide intensities and preserves the audit statistics", () => {
    const preview = previewProteinPilotSide({
      side: "new",
      resultBuffer: results,
      resultFileName: "new.txt",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
    });
    const decisions: NormalizationReviewDecision[] = preview.reviewItems.map(
      (item) => ({
        itemId: item.id,
        category:
          item.kind === "non-fasta"
            ? "quantitation-standard"
            : item.suggestedCategory,
        disposition:
          item.kind === "non-fasta"
            ? "retain-quantitation-standard"
            : item.suggestedDisposition,
        note: "Confirmed in test.",
      }),
    );
    const parsed = parseProteinPilotSide({
      side: "new",
      resultBuffer: results,
      resultFileName: "new.txt",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
      minimumProteinPeptides: 1,
      decisions,
    });

    expect(parsed.database.proteins).toHaveLength(1);
    const peptide = parsed.database.proteins[0]?.peptides[0];
    expect(peptide).toMatchObject({
      sequence: "PEPTIDE",
      totalArea: 200,
      intensityObservationCount: 2,
      minimumIntensity: 100,
      maximumIntensity: 300,
      start: 7,
      end: 13,
    });
    expect(parsed.database.proteins[0]?.top3Sum).toBe(200);
    expect(parsed.quantitationStandards).toMatchObject([
      {
        accessionField: "P00761_TRYP_PIG",
        peptideSequence: "TRYPSI",
        intensity: 400,
      },
    ]);
    expect(parsed.database.summary).toMatchObject({
      sourceFormat: "proteinpilot",
      fastaFileName: "new.fasta",
      identifiedRows: 2,
    });
  });

  it("preserves ProteinPilot source groups instead of regrouping their members", () => {
    const groupedResults = Buffer.from(
      [
        header,
        [
          "sp|CHO1|CHO1_CRIGR; tr|CHO2|CHO2_CRIGR",
          "ProteinPilot group",
          "99",
          "PEPTIDE",
          "",
          "100",
        ].join("\t"),
        [
          "sp|CHO1|CHO1_CRIGR",
          "Separate ProteinPilot group",
          "99",
          "PEPTIDE",
          "",
          "200",
        ].join("\t"),
      ].join("\n"),
    );

    const parsed = parseProteinPilotSide({
      side: "new",
      resultBuffer: groupedResults,
      resultFileName: "grouped.txt",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
      minimumProteinPeptides: 1,
      decisions: [],
    });

    expect(parsed.database.proteins).toHaveLength(2);
    expect(parsed.database.proteins[0]).toMatchObject({
      accessions: ["CHO1", "CHO2"],
      sequence: "MAAAAAPEPTIDEKQQQQQ",
      sourceGrouping: {
        origin: "search-engine",
        sourceFormat: "proteinpilot",
        representativeAccession: "CHO1",
      },
    });
    expect(parsed.database.proteins[1]?.accessions).toEqual(["CHO1"]);
  });

  it("requires an explicit decision for every flagged assignment", () => {
    expect(() =>
      parseProteinPilotSide({
        side: "old",
        resultBuffer: results,
        resultFileName: "old.txt",
        fastaBuffer: fasta,
        fastaFileName: "old.fasta",
        settings,
        minimumProteinPeptides: 1,
        decisions: [],
      }),
    ).toThrow("normalization review item(s) still require confirmation");
  });

  const suppliedFiles = [
    process.env.HCP_PP_OLD_RESULTS,
    process.env.HCP_PP_OLD_FASTA,
    process.env.HCP_PP_NEW_RESULTS,
    process.env.HCP_PP_NEW_FASTA,
  ];
  it.skipIf(suppliedFiles.some((path) => !path || !existsSync(path)))(
    "profiles the supplied Old and New ProteinPilot datasets",
    async () => {
      const [oldResults, oldFasta, newResults, newFasta] = await Promise.all(
        suppliedFiles.map((path) => readFile(path!)),
      );
      const old = previewProteinPilotSide({
        side: "old",
        resultBuffer: oldResults,
        resultFileName: "old.txt",
        fastaBuffer: oldFasta,
        fastaFileName: "old.fasta",
        settings,
      });
      const next = previewProteinPilotSide({
        side: "new",
        resultBuffer: newResults,
        resultFileName: "new.txt",
        fastaBuffer: newFasta,
        fastaFileName: "new.fasta",
        settings,
      });

      expect(old.summary).toMatchObject({
        rowsRead: 17_065,
        fastaEntries: 23_887,
        fastaChoEntries: 23_887,
        sequenceMismatchRows: 0,
      });
      expect(next.summary).toMatchObject({
        rowsRead: 16_093,
        fastaEntries: 38_996,
        fastaChoEntries: 38_996,
        sequenceMismatchRows: 0,
      });
      expect(old.reviewItems.length).toBeGreaterThan(0);
      expect(next.reviewItems.length).toBeGreaterThan(0);
      expect(
        [...old.reviewItems, ...next.reviewItems].some(
          (item) => item.kind === "reverse-decoy",
        ),
      ).toBe(true);
      const decisions = [...old.reviewItems, ...next.reviewItems].map(
        (item): NormalizationReviewDecision => ({
          itemId: item.id,
          category: item.suggestedCategory,
          disposition: item.suggestedDisposition,
          note: "Confirmed suggested exclusion for integration validation.",
        }),
      );
      const oldDatabase = parseProteinPilotSide({
        side: "old",
        resultBuffer: oldResults,
        resultFileName: "old.txt",
        fastaBuffer: oldFasta,
        fastaFileName: "old.fasta",
        settings,
        minimumProteinPeptides: 3,
        decisions,
      }).database;
      const newDatabase = parseProteinPilotSide({
        side: "new",
        resultBuffer: newResults,
        resultFileName: "new.txt",
        fastaBuffer: newFasta,
        fastaFileName: "new.fasta",
        settings,
        minimumProteinPeptides: 3,
        decisions,
      }).database;
      expect(oldDatabase.proteins.length).toBeGreaterThan(500);
      expect(newDatabase.proteins.length).toBeGreaterThan(500);
      expect(
        oldDatabase.proteins.filter((protein) => protein.accessions.length > 1)
          .length,
      ).toBeGreaterThan(0);
      expect(
        newDatabase.proteins.filter((protein) => protein.accessions.length > 1)
          .length,
      ).toBeGreaterThan(100);
      expect(
        [...oldDatabase.proteins, ...newDatabase.proteins].every(
          (protein) =>
            protein.sourceGrouping?.origin === "search-engine" &&
            protein.sourceGrouping.representativeAccession ===
              protein.accessions[0] &&
            protein.peptides.every((peptide) =>
              protein.sequence.includes(peptide.sequence),
            ),
        ),
      ).toBe(true);
      expect(
        [...oldDatabase.proteins, ...newDatabase.proteins].every((protein) =>
          protein.accessions.every(
            (accession) => !accession.startsWith("RRRRR"),
          ),
        ),
      ).toBe(true);
    },
    60_000,
  );
});
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
