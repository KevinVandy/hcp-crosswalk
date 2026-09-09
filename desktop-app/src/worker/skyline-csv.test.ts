import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import type {
  NormalizationReviewDecision,
  NormalizationSettings,
} from "../shared/domain";

import { parseSkylineCsvSide, previewSkylineCsvSide } from "./skyline-csv";

const settings: NormalizationSettings = {
  confidenceThreshold: 95,
  minimumPeptideLength: 6,
  confidenceInclusive: true,
  intensityAggregation: "maximum",
  upstreamFiltered: false,
  upstreamFilteringNote: "",
  skylineLibraryProbabilityEnabled: false,
  skylineLibraryProbabilityOperator: "less-than-or-equal",
  skylineLibraryProbabilityThreshold: 0.001,
  skylineLibraryScore1Enabled: false,
  skylineLibraryScore1Operator: "greater-than-or-equal",
  skylineLibraryScore1Threshold: 3,
};

const fasta = Buffer.from(
  [
    ">sp|CHO1|CHO1_CRIGR First CHO protein OS=Cricetulus griseus OX=10029 GN=Cho1 PE=1 SV=1",
    "MAAAAAPEPTIDEKQQQQQ",
    ">tr|CHO2|CHO2_CRIGR Second CHO protein OS=Cricetulus griseus OX=10029 GN=Cho2 PE=3 SV=1",
    "MAAAAAPEPTIDEKRRRRR",
  ].join("\n"),
);

const header = [
  "Protein Accession",
  "Protein Description",
  "First Position",
  "Last Position",
  "Peptide Sequence",
  "Peptide Modified Sequence Full Names",
  "Identified",
  "Total Area",
  "Library Probability Score",
  "Library Score1",
].join(",");

const results = Buffer.from(
  [
    header,
    'CHO1 / CHO2,"Primary CHO group, reviewed",6,12,PEPTIDE,PEPTIDE,TRUE,100,0.0005,2',
    'CHO1 / CHO2,"Primary CHO group, reviewed",6,12,PEPTIDE,PEPTIDE,TRUE,300,0.0002,5',
    "CHO1,First CHO protein,6,12,PEPTIDE,PEPTIDE,FALSE,,0.0001,9",
    "CHO1 / MOUSE1,CHO and mouse keratin,6,12,PEPTIDE,PEPTIDE,TRUE,500,0.0001,9",
    "DECOY_MOUSE2,Reversed mouse protein,6,12,PEPTIDE,PEPTIDE,TRUE,700,0.0001,9",
    "CHO1,First CHO protein,6,9,AAAA,AAAA,TRUE,900,0.0001,9",
  ].join("\n"),
);

describe("Skyline CSV + FASTA normalization", () => {
  it("requires Identified=True and preserves slash-delimited source groups", () => {
    const preview = previewSkylineCsvSide({
      side: "new",
      resultBuffer: results,
      resultFileName: "new.csv",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
    });
    expect(preview.summary).toMatchObject({
      rowsRead: 6,
      identifiedAcceptedRows: 5,
      optionalScoreRejectedRows: 0,
      shortPeptideRows: 1,
      mixedAssignmentRows: 1,
      reverseDecoyRows: 1,
      fastaEntries: 2,
      fastaChoEntries: 2,
    });
    expect(
      preview.reviewItems.find((item) => item.kind === "mixed-assignment"),
    ).toMatchObject({ names: "CHO and mouse keratin" });

    const decisions: NormalizationReviewDecision[] = preview.reviewItems.map(
      (item) => ({
        itemId: item.id,
        category: item.suggestedCategory,
        disposition:
          item.kind === "mixed-assignment"
            ? "keep-cho-only"
            : "exclude-evidence",
        note: "Confirmed in test.",
      }),
    );
    const parsed = parseSkylineCsvSide({
      side: "new",
      resultBuffer: results,
      resultFileName: "new.csv",
      fastaBuffer: fasta,
      fastaFileName: "new.fasta",
      settings,
      minimumProteinPeptides: 1,
      decisions,
    });

    expect(parsed.database.proteins).toHaveLength(2);
    expect(parsed.database.proteins[0]).toMatchObject({
      accessions: ["CHO1", "CHO2"],
      sequence: "MAAAAAPEPTIDEKQQQQQ",
      sourceGrouping: {
        origin: "search-engine",
        sourceFormat: "skyline-csv",
        representativeAccession: "CHO1",
      },
    });
    expect(parsed.database.proteins[0]?.peptides[0]).toMatchObject({
      sequence: "PEPTIDE",
      totalArea: 300,
      intensityObservationCount: 2,
      minimumIntensity: 100,
      maximumIntensity: 300,
      start: 7,
      end: 13,
    });
    expect(parsed.database.proteins[1]?.accessions).toEqual(["CHO1"]);
  });

  it("keeps the pre-v0.6.8 CSV schema compatible when description is absent", () => {
    const legacyCsv = Buffer.from(
      [
        header
          .split(",")
          .filter((column) => column !== "Protein Description")
          .join(","),
        "MOUSE1,6,12,PEPTIDE,PEPTIDE,TRUE,100,0.0001,9",
      ].join("\n"),
    );
    const preview = previewSkylineCsvSide({
      side: "old",
      resultBuffer: legacyCsv,
      resultFileName: "legacy.csv",
      fastaBuffer: fasta,
      fastaFileName: "old.fasta",
      settings,
    });
    expect(preview.reviewItems[0]).toMatchObject({
      accessionField: "MOUSE1",
      names: "",
    });
  });

  it("applies optional library-score gates independently after identification", () => {
    const filteredSettings: NormalizationSettings = {
      ...settings,
      skylineLibraryProbabilityEnabled: true,
      skylineLibraryProbabilityThreshold: 0.0003,
      skylineLibraryScore1Enabled: true,
      skylineLibraryScore1Threshold: 3,
    };
    const preview = previewSkylineCsvSide({
      side: "old",
      resultBuffer: results,
      resultFileName: "old.csv",
      fastaBuffer: fasta,
      fastaFileName: "old.fasta",
      settings: filteredSettings,
    });
    expect(preview.summary).toMatchObject({
      identifiedAcceptedRows: 5,
      optionalScoreRejectedRows: 1,
    });
  });

  const suppliedCsv = process.env.HCP_SKYLINE_CSV_RESULTS;
  const suppliedFasta = process.env.HCP_SKYLINE_CSV_FASTA;
  it.skipIf(
    !suppliedCsv ||
      !suppliedFasta ||
      !existsSync(suppliedCsv) ||
      !existsSync(suppliedFasta),
  )("profiles a supplied Skyline CSV dataset", async () => {
    const [resultBuffer, fastaBuffer] = await Promise.all([
      readFile(suppliedCsv!),
      readFile(suppliedFasta!),
    ]);
    const preview = previewSkylineCsvSide({
      side: "new",
      resultBuffer,
      resultFileName: "new.csv",
      fastaBuffer,
      fastaFileName: "new.fasta",
      settings,
    });
    expect(preview.summary.rowsRead).toBeGreaterThan(0);
    expect(preview.summary.identifiedAcceptedRows).toBeGreaterThan(0);
    const parsed = parseSkylineCsvSide({
      side: "new",
      resultBuffer,
      resultFileName: "new.csv",
      fastaBuffer,
      fastaFileName: "new.fasta",
      settings,
      minimumProteinPeptides: 3,
      decisions: preview.reviewItems.map((item) => ({
        itemId: item.id,
        category: item.suggestedCategory,
        disposition: item.suggestedDisposition,
        note: "Confirmed for integration test.",
      })),
    });
    expect(parsed.database.proteins.length).toBeGreaterThan(0);
    expect(
      parsed.database.proteins.some((protein) => protein.accessions.length > 1),
    ).toBe(true);
  });
});
