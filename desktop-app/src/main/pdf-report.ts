import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { BrowserWindow } from "electron";

import { reviewStatusLabels } from "../shared/domain";
import type { ComparisonProject, ComparisonRow } from "../shared/domain";
import { activeComparisonRows } from "../shared/exclusions";
import { buildRefinedAlignment } from "../shared/refined-alignment";
import type { PdfReportRequest } from "../shared/ipc";

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function percent(value: number | undefined) {
  return value == null ? "—" : `${value.toFixed(1)}%`;
}

function assessmentLabel(value: ComparisonRow["classification"]) {
  return {
    exact: "Exact",
    "likely-equivalent": "Likely equivalent",
    related: "Related",
    "sequence-related": "Sequence-related only",
    unique: "Potentially unique",
  }[value];
}

function rationale(row: ComparisonRow) {
  if (row.exact)
    return "Complete Old and New amino-acid sequences are identical.";
  if (row.classification === "likely-equivalent")
    return "Sequence thresholds and strong shared detected-peptide thresholds pass.";
  if (row.classification === "related")
    return `${row.peptideMetrics.sharedDetectedCount} peptide sequence(s) were detected in both searches, but the full equivalence gates do not pass.`;
  if (row.classification === "sequence-related")
    return "No shared detected peptide; BLAST sequence evidence or directional in-silico mapping supports a sequence relationship.";
  return "No configured shared-detection, sequence, or mapping gate currently supports a relationship.";
}

function summaryRows(rows: ComparisonRow[]) {
  return rows
    .map(
      (row) => `<tr>
        <td>${escapeHtml(assessmentLabel(row.classification))}</td>
        <td>${escapeHtml(row.oldProtein?.accessions.join("; ") || "—")}</td>
        <td>${escapeHtml(row.newProtein?.accessions.join("; ") || "—")}</td>
        <td>${escapeHtml(percent(row.metrics?.identity))}</td>
        <td>${escapeHtml(percent(row.metrics?.oldCoverage))}</td>
        <td>${escapeHtml(percent(row.metrics?.newCoverage))}</td>
        <td>${row.peptideMetrics.sharedDetectedCount}</td>
        <td>${escapeHtml(percent(row.peptideMetrics.sharedContainmentPercent))}</td>
        <td>${escapeHtml(reviewStatusLabels[row.reviewStatus])}</td>
      </tr>`,
    )
    .join("");
}

function alignmentBlock(row: ComparisonRow) {
  if (!row.oldProtein || !row.newProtein) return "<p>No complete pair.</p>";
  const alignment = buildRefinedAlignment(row);
  const limit = 1_200;
  const oldAligned = alignment.oldAligned.slice(0, limit);
  const newAligned = alignment.newAligned.slice(0, limit);
  const line = alignment.matchLine.slice(0, limit);
  const blocks: string[] = [];
  for (let index = 0; index < oldAligned.length; index += 80) {
    blocks.push(
      `<pre>Old ${escapeHtml(oldAligned.slice(index, index + 80))}
    ${escapeHtml(line.slice(index, index + 80))}
New ${escapeHtml(newAligned.slice(index, index + 80))}</pre>`,
    );
  }
  if (alignment.oldAligned.length > limit) {
    blocks.push(
      `<p class="muted">Alignment preview truncated at ${limit.toLocaleString()} positions; use the desktop sequence explorer for the complete view.</p>`,
    );
  }
  if (alignment.warnings.length) {
    blocks.push(
      `<p class="warning">${escapeHtml(alignment.warnings.join(" "))}</p>`,
    );
  }
  return blocks.join("");
}

function peptideRows(row: ComparisonRow) {
  const index = (
    peptides: NonNullable<ComparisonRow["oldProtein"]>["peptides"],
  ) => {
    const result = new Map<string, typeof peptides>();
    for (const peptide of peptides) {
      const entries = result.get(peptide.sequence);
      if (entries) entries.push(peptide);
      else result.set(peptide.sequence, [peptide]);
    }
    return result;
  };
  const old = index(row.oldProtein?.peptides ?? []);
  const newest = index(row.newProtein?.peptides ?? []);
  return [...new Set([...old.keys(), ...newest.keys()])]
    .sort()
    .map((sequence) => {
      const oldEvidence = old.get(sequence) ?? [];
      const newEvidence = newest.get(sequence) ?? [];
      return `<tr>
        <td class="mono">${escapeHtml(sequence)}</td>
        <td>${oldEvidence.length ? "Yes" : "No"}</td>
        <td>${oldEvidence.length ? oldEvidence.map((entry) => `${entry.start}–${entry.end}`).join("; ") : "—"}</td>
        <td>${oldEvidence.length ? oldEvidence.map((entry) => entry.totalArea.toLocaleString()).join("; ") : "—"}</td>
        <td>${newEvidence.length ? "Yes" : "No"}</td>
        <td>${newEvidence.length ? newEvidence.map((entry) => `${entry.start}–${entry.end}`).join("; ") : "—"}</td>
        <td>${newEvidence.length ? newEvidence.map((entry) => entry.totalArea.toLocaleString()).join("; ") : "—"}</td>
      </tr>`;
    })
    .join("");
}

function hspRows(row: ComparisonRow) {
  return (row.metrics?.hsps ?? [])
    .map(
      (hsp) => `<tr>
        <td>${hsp.selected ? "Yes" : "No"}</td>
        <td>${escapeHtml(hsp.direction)}</td>
        <td>${hsp.oldStart}–${hsp.oldEnd}</td>
        <td>${hsp.newStart}–${hsp.newEnd}</td>
        <td>${percent(hsp.identity)}</td>
        <td>${hsp.bitScore.toFixed(1)}</td>
        <td>${escapeHtml(hsp.eValue)}</td>
      </tr>`,
    )
    .join("");
}

function detailSection(row: ComparisonRow) {
  return `<section class="detail page-break">
    <h2>${escapeHtml(row.oldProtein?.accessions[0] ?? "No Old candidate")} ↔ ${escapeHtml(row.newProtein?.accessions[0] ?? "No New candidate")}</h2>
    <div class="badge">${escapeHtml(assessmentLabel(row.classification))}</div>
    <div class="cards">
      <div><small>Identity</small><strong>${escapeHtml(percent(row.metrics?.identity))}</strong></div>
      <div><small>Old coverage</small><strong>${escapeHtml(percent(row.metrics?.oldCoverage))}</strong></div>
      <div><small>New coverage</small><strong>${escapeHtml(percent(row.metrics?.newCoverage))}</strong></div>
      <div><small>Shared detected</small><strong>${row.peptideMetrics.sharedDetectedCount}</strong></div>
    </div>
    <h3>Evidence rationale</h3>
    <p>${escapeHtml(rationale(row))}</p>
    <p class="muted">Candidate basis: ${escapeHtml(row.exact ? "exact full sequence" : row.candidateBasis.join(", ") || "unmatched")} · ${row.metrics?.selectedHspIds.length ?? 0} selected of ${row.metrics?.hsps.length ?? 0} HSPs</p>
    <h3>BLAST HSP audit</h3>
    <table><thead><tr><th>Selected</th><th>Direction</th><th>Old range</th><th>New range</th><th>Identity</th><th>Bit score</th><th>E-value</th></tr></thead>
    <tbody>${hspRows(row)}</tbody></table>
    <h3>Refined alignment preview</h3>
    ${alignmentBlock(row)}
    <h3>Peptide evidence</h3>
    <table><thead><tr><th>Peptide</th><th>Old</th><th>Old position</th><th>Old area</th><th>New</th><th>New position</th><th>New area</th></tr></thead>
    <tbody>${peptideRows(row)}</tbody></table>
    <h3>Analyst review</h3>
    <p><strong>${escapeHtml(reviewStatusLabels[row.reviewStatus])}</strong> ${escapeHtml(row.reviewNote)}</p>
  </section>`;
}

export function createPdfReportHtml(
  project: ComparisonProject,
  request: PdfReportRequest,
) {
  const activeRows = activeComparisonRows(project);
  const allowed = new Set(activeRows.map((row) => row.id));
  const requestedIds = request.comparisonIds.filter((id) => allowed.has(id));
  const rows =
    requestedIds.length > 0
      ? requestedIds.map((id) => activeRows.find((row) => row.id === id)!)
      : activeRows;
  const details =
    request.mode === "selected-details"
      ? rows.slice(0, 25).map(detailSection).join("")
      : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; } body { font-family: Arial, sans-serif; color: #17202a; font-size: 10px; margin: 0; }
    h1 { font-size: 22px; margin: 0 0 4px; } h2 { font-size: 17px; margin: 0 0 6px; } h3 { font-size: 12px; margin: 14px 0 5px; }
    p { line-height: 1.45; } .muted { color: #667085; } .warning { color: #8a4b0f; background: #fff5e6; padding: 6px; }
    .meta { margin-bottom: 14px; color: #667085; } .badge { display: inline-block; border: 1px solid #98a2b3; border-radius: 999px; padding: 3px 8px; margin-bottom: 8px; }
    .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin: 8px 0; }
    .cards div { border: 1px solid #d0d5dd; border-radius: 6px; padding: 7px; } .cards small { display: block; color: #667085; } .cards strong { display: block; font-size: 14px; margin-top: 3px; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; } th, td { border: 1px solid #d0d5dd; padding: 4px; text-align: left; overflow-wrap: anywhere; } th { background: #f2f4f7; }
    pre, .mono { font-family: Menlo, Consolas, monospace; font-size: 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
    .detail { margin-top: 18px; } .page-break { break-before: page; }
  </style></head><body>
    <h1>HCP Crosswalk report</h1>
    <div class="meta">Created ${escapeHtml(project.createdAt)} · Project schema 2 · Algorithm ${escapeHtml(project.provenance.algorithmVersion)} · ${escapeHtml(project.engine.name)} ${escapeHtml(project.engine.version ?? "")}</div>
    <h2>${request.mode === "filtered-summary" ? "Filtered protein crosswalk" : "Selected comparison details"}</h2>
    <p>${rows.length.toLocaleString()} comparison${rows.length === 1 ? "" : "s"} included.</p>
    <table><thead><tr><th>Assessment</th><th>Old protein</th><th>New protein</th><th>Identity</th><th>Old cov.</th><th>New cov.</th><th>Shared</th><th>Containment</th><th>Review</th></tr></thead>
    <tbody>${summaryRows(rows)}</tbody></table>
    ${details}
  </body></html>`;
}

export async function writePdfReport(
  project: ComparisonProject,
  request: PdfReportRequest,
  destination: string,
) {
  if (
    request.mode === "selected-details" &&
    (request.comparisonIds.length === 0 || request.comparisonIds.length > 25)
  ) {
    throw new Error("Select between 1 and 25 comparisons for a detail report.");
  }
  const directory = await mkdtemp(join(tmpdir(), "hcp-crosswalk-report-"));
  const htmlPath = join(directory, "report.html");
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  try {
    await writeFile(htmlPath, createPdfReportHtml(project, request), "utf8");
    await window.loadFile(htmlPath);
    const pdf = await window.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
    });
    await writeFile(destination, pdf);
  } finally {
    window.destroy();
    await rm(directory, { recursive: true, force: true });
  }
}
