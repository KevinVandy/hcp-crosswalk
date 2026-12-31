import type {
  NormalizedAlignment,
  NormalizedAlignmentColumn,
} from "@/lib/comparison-view";
import type { PairMetrics, ProteinGroup } from "@/lib/domain";

const FIGURE_WIDTH = 1120;
const LABEL_X = 24;
const POSITION_X = 194;
const SEQUENCE_X = 210;
const CHARACTER_WIDTH = 12.4;
const RESIDUES_PER_LINE = 70;
const BLOCK_HEIGHT = 94;
export const OLD_PEPTIDE_COLOR = "#C62828";
export const NEW_PEPTIDE_COLOR = "#1565C0";

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function formatMetric(value: number | undefined, suffix = "") {
  return value == null ? "not available" : `${value.toFixed(1)}${suffix}`;
}

function positionRange(
  columns: NormalizedAlignmentColumn[],
  side: "old" | "new",
) {
  const positions = columns
    .map((column) => (side === "old" ? column.oldPosition : column.newPosition))
    .filter((position): position is number => position != null);
  return positions.length
    ? { start: positions[0]!, end: positions.at(-1)! }
    : undefined;
}

function segments(
  columns: NormalizedAlignmentColumn[],
  predicate: (column: NormalizedAlignmentColumn) => boolean,
) {
  const result: Array<{ start: number; length: number }> = [];
  let start: number | undefined;
  columns.forEach((column, index) => {
    if (predicate(column) && start == null) start = index;
    if ((!predicate(column) || index === columns.length - 1) && start != null) {
      const end =
        predicate(column) && index === columns.length - 1 ? index + 1 : index;
      result.push({ start, length: end - start });
      start = undefined;
    }
  });
  return result;
}

function wrapText(value: string, maximumCharacters = 125) {
  const words = value.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && `${line} ${word}`.length > maximumCharacters) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function proteinGroupLabel(label: string, protein: ProteinGroup) {
  return `${label} FASTA record${protein.accessions.length === 1 ? "" : "s"}: ${protein.accessions.join(", ")}`;
}

export type AlignmentFigureOptions = {
  theoreticalOnly?: boolean;
  alignment: NormalizedAlignment;
  oldProtein: ProteinGroup;
  newProtein: ProteinGroup;
  databaseLabels: { old: string; new: string };
  resultLabel: string;
  viewLabel: string;
  metrics?: Pick<
    PairMetrics,
    "identity" | "positiveSimilarity" | "oldCoverage" | "newCoverage"
  >;
  completeMetrics?: {
    identity: number;
    oldCoverage: number;
    newCoverage: number;
    gaps: number;
  };
};

export function buildAlignmentFigureSvg({
  theoreticalOnly = false,
  alignment,
  oldProtein,
  newProtein,
  databaseLabels,
  resultLabel,
  viewLabel,
  metrics,
  completeMetrics,
}: AlignmentFigureOptions) {
  const oldGroupLines = wrapText(
    proteinGroupLabel(databaseLabels.old, oldProtein),
  );
  const newGroupLines = wrapText(
    proteinGroupLabel(databaseLabels.new, newProtein),
  );
  const metadataLines = [...oldGroupLines, ...newGroupLines];
  const metricLineCount = completeMetrics ? 2 : 1;
  const metadataStartY = 87 + metricLineCount * 20;
  const legendY = metadataStartY + metadataLines.length * 18 + 11;
  const headerHeight = legendY + 26;
  const lineCount = Math.max(
    1,
    Math.ceil(alignment.columns.length / RESIDUES_PER_LINE),
  );
  const figureHeight = headerHeight + lineCount * BLOCK_HEIGHT + 62;
  const parts: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xml:space="preserve" width="${FIGURE_WIDTH}" height="${figureHeight}" viewBox="0 0 ${FIGURE_WIDTH} ${figureHeight}" role="img" aria-labelledby="title description">`,
    `<title id="title">HCP Crosswalk protein sequence alignment</title>`,
    `<desc id="description">Complete pairwise alignment between ${escapeXml(oldProtein.accessions.join(", "))} and ${escapeXml(newProtein.accessions.join(", "))}. Vertical bars mark identical residues, dots mark substitutions${theoreticalOnly ? "" : ", and colored underlines mark detected peptides"}.</desc>`,
    `<rect width="100%" height="100%" fill="#ffffff"/>`,
    `<style>text{font-family:Arial,Helvetica,sans-serif;fill:#111827}.mono{font-family:"Courier New",Courier,monospace}.label{font-size:13px;font-weight:700}.sequence{font-size:16px;font-weight:600}.annotation{font-size:15px;font-weight:700}.small{font-size:12px}.metadata{font-size:13px}.muted{fill:#4b5563}</style>`,
    `<text x="24" y="34" font-size="22" font-weight="700">HCP Crosswalk sequence alignment</text>`,
    `<text x="24" y="59" class="metadata"><tspan font-weight="700">Result:</tspan> ${escapeXml(resultLabel)} · ${escapeXml(viewLabel)}</text>`,
    `<text x="24" y="80" class="metadata"><tspan font-weight="700">${completeMetrics ? "BLAST HSP — " : ""}Identity:</tspan> ${formatMetric(metrics?.identity, "%")} · <tspan font-weight="700">Positive similarity:</tspan> ${formatMetric(metrics?.positiveSimilarity, "%")} · <tspan font-weight="700">${escapeXml(databaseLabels.old)} coverage:</tspan> ${formatMetric(metrics?.oldCoverage, "%")} · <tspan font-weight="700">${escapeXml(databaseLabels.new)} coverage:</tspan> ${formatMetric(metrics?.newCoverage, "%")}</text>`,
  ];

  if (completeMetrics) {
    parts.push(
      `<text x="24" y="100" class="metadata"><tspan font-weight="700">Complete display — Identity:</tspan> ${formatMetric(completeMetrics.identity, "%")} · <tspan font-weight="700">${escapeXml(databaseLabels.old)} coverage:</tspan> ${formatMetric(completeMetrics.oldCoverage, "%")} · <tspan font-weight="700">${escapeXml(databaseLabels.new)} coverage:</tspan> ${formatMetric(completeMetrics.newCoverage, "%")} · <tspan font-weight="700">Gap columns:</tspan> ${completeMetrics.gaps.toLocaleString("en-US")}</text>`,
    );
  }

  metadataLines.forEach((line, index) => {
    parts.push(
      `<text x="24" y="${metadataStartY + index * 18}" class="metadata">${escapeXml(line)}</text>`,
    );
  });
  parts.push(
    `<text x="24" y="${legendY}" class="small muted">| identical residue</text>`,
    `<text x="158" y="${legendY}" class="small" fill="#9f1239">· substitution</text>`,
  );
  if (!theoreticalOnly)
    parts.push(
      `<line x1="284" y1="${legendY - 4}" x2="314" y2="${legendY - 4}" stroke="${OLD_PEPTIDE_COLOR}" stroke-width="3"/><text x="321" y="${legendY}" class="small">${escapeXml(databaseLabels.old)} detected peptide</text>`,
      `<line x1="515" y1="${legendY - 4}" x2="545" y2="${legendY - 4}" stroke="${NEW_PEPTIDE_COLOR}" stroke-width="3"/><text x="552" y="${legendY}" class="small">${escapeXml(databaseLabels.new)} detected peptide</text>`,
    );

  for (let lineIndex = 0; lineIndex < lineCount; lineIndex += 1) {
    const columns = alignment.columns.slice(
      lineIndex * RESIDUES_PER_LINE,
      (lineIndex + 1) * RESIDUES_PER_LINE,
    );
    const y = headerHeight + lineIndex * BLOCK_HEIGHT;
    const oldRange = positionRange(columns, "old");
    const newRange = positionRange(columns, "new");
    for (const segment of segments(
      columns,
      (column) => column.type === "substitution",
    )) {
      parts.push(
        `<rect x="${SEQUENCE_X + segment.start * CHARACTER_WIDTH - 1}" y="${y - 16}" width="${segment.length * CHARACTER_WIDTH + 2}" height="64" rx="2" fill="#fff1f2"/>`,
      );
    }
    for (const segment of segments(
      columns,
      (column) => column.type === "only-old" || column.type === "only-new",
    )) {
      parts.push(
        `<rect x="${SEQUENCE_X + segment.start * CHARACTER_WIDTH - 1}" y="${y - 16}" width="${segment.length * CHARACTER_WIDTH + 2}" height="64" rx="2" fill="#f5f3ff"/>`,
      );
    }

    parts.push(
      `<text x="${LABEL_X}" y="${y}" class="label">${escapeXml(oldProtein.accessions[0] ?? "Unknown accession")}</text>`,
      `<text x="${POSITION_X}" y="${y}" class="mono small muted" text-anchor="end">${oldRange?.start ?? "—"}</text>`,
      `<text x="${SEQUENCE_X + columns.length * CHARACTER_WIDTH + 10}" y="${y}" class="mono small muted">${oldRange?.end ?? ""}</text>`,
      `<text x="${LABEL_X}" y="${y + 50}" class="label">${escapeXml(newProtein.accessions[0] ?? "Unknown accession")}</text>`,
      `<text x="${POSITION_X}" y="${y + 50}" class="mono small muted" text-anchor="end">${newRange?.start ?? "—"}</text>`,
      `<text x="${SEQUENCE_X + columns.length * CHARACTER_WIDTH + 10}" y="${y + 50}" class="mono small muted">${newRange?.end ?? ""}</text>`,
    );
    columns.forEach((column, index) => {
      const x = SEQUENCE_X + index * CHARACTER_WIDTH;
      const oldFill =
        column.type === "substitution"
          ? "#9f1239"
          : column.type === "only-old"
            ? "#6d28d9"
            : "#111827";
      const newFill =
        column.type === "substitution"
          ? "#9f1239"
          : column.type === "only-new"
            ? "#0369a1"
            : "#111827";
      const annotation =
        column.type === "match"
          ? "|"
          : column.type === "substitution"
            ? "·"
            : " ";
      parts.push(
        `<text x="${x}" y="${y}" class="mono sequence" style="fill:${oldFill}">${escapeXml(column.oldResidue)}</text>`,
        `<text x="${x}" y="${y + 25}" class="mono annotation" style="fill:${column.type === "substitution" ? "#9f1239" : "#374151"}">${annotation}</text>`,
        `<text x="${x}" y="${y + 50}" class="mono sequence" style="fill:${newFill}">${escapeXml(column.newResidue)}</text>`,
      );
    });
    for (const segment of segments(columns, (column) => column.oldPeptide)) {
      parts.push(
        `<line x1="${SEQUENCE_X + segment.start * CHARACTER_WIDTH}" y1="${y + 5}" x2="${SEQUENCE_X + (segment.start + segment.length) * CHARACTER_WIDTH - 2}" y2="${y + 5}" stroke="${OLD_PEPTIDE_COLOR}" stroke-width="3"/>`,
      );
    }
    for (const segment of segments(columns, (column) => column.newPeptide)) {
      parts.push(
        `<line x1="${SEQUENCE_X + segment.start * CHARACTER_WIDTH}" y1="${y + 55}" x2="${SEQUENCE_X + (segment.start + segment.length) * CHARACTER_WIDTH - 2}" y2="${y + 55}" stroke="${NEW_PEPTIDE_COLOR}" stroke-width="3"/>`,
      );
    }
    parts.push(
      `<line x1="24" y1="${y + 73}" x2="1096" y2="${y + 73}" stroke="#e5e7eb" stroke-width="1"/>`,
    );
  }

  parts.push(
    `<text x="24" y="${figureHeight - 24}" class="small muted">Generated by HCP Crosswalk v0.7.13. Vector SVG; complete alignment shown at 70 aligned positions per line.</text>`,
    `</svg>`,
  );
  return parts.join("\n");
}
