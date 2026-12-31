import { useMemo } from "react";
import {
  existenceLabels,
  type BatchProtein,
  type BatchHit,
  type ProteinInfo,
} from "@shared/batch";
import type { FastaExplorerAlignment } from "@shared/ipc";
import type { SimilarSettings } from "@shared/fasta-results";
import { summarizeAlignmentStrings } from "@shared/alignment-quality";
import { buildFullLengthBlastAlignment } from "@shared/refined-alignment";
import {
  compareTheoreticalTrypsinDigests,
  type TheoreticalDigestRow,
} from "@shared/theoretical-digest";
import { selectHspChain } from "../../worker/hsp-chain";
import { AlignmentView } from "./fasta-explorer";
import { BatchTable, copyBatch, type Column } from "./batch-table";
import { Button } from "./ui/button";

export const metadata: [string, (p: ProteinInfo) => string | number][] = [
  ["Database", (p) => p.database],
  ["Accession", (p) => p.accession],
  ["Protein name", (p) => p.name],
  ["Length (aa)", (p) => p.length],
  ["Source (db)", (p) => p.db],
  [
    "Review status",
    (p) => (p.db === "sp" ? "Reviewed" : p.db === "tr" ? "Unreviewed" : ""),
  ],
  ["Entry name", (p) => p.identifier],
  ["Organism (OS)", (p) => p.organism],
  ["Taxonomy (OX)", (p) => p.taxonomy],
  ["Gene (GN)", (p) => p.gene],
  ["Existence (PE)", (p) => p.existence],
  ["PE description", (p) => existenceLabels[p.existence] ?? ""],
  ["Sequence version (SV)", (p) => p.version],
  ["FASTA header", (p) => p.header],
];
function alignmentFor(
  query: BatchProtein,
  hit: BatchHit,
  limit: number,
): FastaExplorerAlignment {
  const subject = hit.target;
  const first = hit.hsps[0];
  const full = buildFullLengthBlastAlignment(
    query.sequence,
    subject.sequence,
    selectHspChain(hit.hsps).filter((h) => h.selected),
  );
  const stats = summarizeAlignmentStrings(
    full.oldAligned,
    full.newAligned,
    query.length,
    subject.length,
  );
  const entry = (p: BatchProtein, side: "old" | "new") => ({
    ...p,
    side,
    description: p.header,
    detected: false,
    detectedPeptides: [],
  });
  return {
    left: entry(query, "old"),
    right: entry(subject, "new"),
    identity: first.identity,
    positiveSimilarity: first.positiveSimilarity,
    leftCoverage: hit.queryCoverage,
    rightCoverage: hit.targetCoverage,
    eValue: first.eValue,
    bitScore: first.bitScore,
    method: {
      name: "Database BLASTP",
      queryAccession: query.accession,
      subjectAccession: subject.accession,
      parameters: {
        task: "blastp",
        eValue: 10,
        "Target limit": limit,
        "BLAST rank": hit.rank,
        HSPs: hit.hsps.length,
      },
    },
    fullLength: {
      leftAligned: full.oldAligned,
      rightAligned: full.newAligned,
      warnings: full.warnings,
    },
    completeStatistics: {
      identity: stats.identity,
      leftCoverage: stats.oldCoverage,
      rightCoverage: stats.newCoverage,
      alignedResidues: stats.alignedResidues,
      gaps: stats.gaps,
    },
    qualityWarnings: [],
    hsps: hit.hsps.map((h) => ({
      leftAligned: h.oldAligned,
      rightAligned: h.newAligned,
      leftStart: h.oldStart,
      rightStart: h.newStart,
      leftEnd: h.oldEnd,
      rightEnd: h.newEnd,
    })),
  };
}
function positions(items: { start: number; end: number }[]) {
  return items.map((p) => p.start + "–" + p.end).join("; ");
}
const fasta = (p: BatchProtein) => ">" + p.header + "\n" + p.sequence;
export function BatchInspection({
  query,
  hit,
  limit,
  settings,
  peptidesFirst,
}: {
  query: BatchProtein;
  hit: BatchHit;
  limit: number;
  settings: SimilarSettings;
  peptidesFirst: boolean;
}) {
  const target = hit.target;
  const alignment = useMemo(
    () => alignmentFor(query, hit, limit),
    [query, hit, limit],
  );
  const digest = useMemo(
    () =>
      compareTheoreticalTrypsinDigests(
        query.sequence,
        target.sequence,
        settings,
      ),
    [query, target, settings],
  );
  const columns: Column<TheoreticalDigestRow>[] = [
    {
      label: "Status",
      value: (r) =>
        r.status === "shared"
          ? "Shared"
          : r.status === "left-only"
            ? "Query only"
            : "Target only",
    },
    { label: "Sequence", value: (r) => r.sequence },
    { label: "Length", value: (r) => r.length, numeric: true },
    {
      label: "Monoisotopic MW (Da)",
      value: (r) => r.monoisotopicMass?.toFixed(5),
      numeric: true,
    },
    { label: "Query positions", value: (r) => positions(r.leftPositions) },
    { label: "Target positions", value: (r) => positions(r.rightPositions) },
    {
      label: "Matched copies",
      value: (r) => Math.min(r.leftPositions.length, r.rightPositions.length),
      numeric: true,
    },
  ];
  const peptides = (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="font-semibold">
        Theoretical tryptic peptides · {hit.shared} shared / {hit.queryTotal}{" "}
        query / {hit.targetTotal} target
      </h3>
      <p className="text-sm">
        {settings.minimumLength}–{settings.maximumLength} aa ·{" "}
        {settings.maximumMissedCleavages} missed cleavages · after K/R{" "}
        {settings.cleaveBeforeProline ? "including" : "except"} before P ·{" "}
        {settings.countOccurrences
          ? "matched occurrences"
          : "distinct sequences"}
        . One row per sequence. Positions start at 1.
      </p>
      <BatchTable
        columns={columns}
        rows={digest.rows}
        rowKey={(r) => r.sequence}
      />
    </section>
  );
  return (
    <div className="space-y-4">
      {peptidesFirst && peptides}
      <section className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto font-semibold">Protein annotations</h3>
          {[query, target].map((p, i) => (
            <Button
              key={i}
              variant="outline"
              size="sm"
              onClick={() => void copyBatch(fasta(p))}
            >
              Copy {i ? "target" : "query"} FASTA
            </Button>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => void copyBatch(fasta(query) + "\n" + fasta(target))}
          >
            Copy both FASTA
          </Button>
        </div>
        <table className="w-full table-fixed text-left text-sm select-text [overflow-wrap:anywhere]">
          <thead>
            <tr>
              <th className="w-1/5 p-2">Field</th>
              <th>Query · {query.accession}</th>
              <th>Target · {target.accession}</th>
            </tr>
          </thead>
          <tbody>
            {metadata.map(([label, get]) => (
              <tr
                key={label}
                className={
                  get(query) !== get(target)
                    ? "border-t bg-muted/60"
                    : "border-t"
                }
              >
                <th className="p-2 text-xs">{label}</th>
                <td className="py-1 pr-2">{get(query) || "—"}</td>
                <td>{get(target) || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <AlignmentView
        alignment={alignment}
        labels={{
          old: query.database + " query",
          new: target.database + " target",
        }}
        showTheoreticalDigest={false}
      />
      {!peptidesFirst && peptides}
    </div>
  );
}
