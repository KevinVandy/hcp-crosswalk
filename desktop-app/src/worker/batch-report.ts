import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { once } from "node:events";
import { setImmediate } from "node:timers/promises";
import {
  existenceLabels,
  matchType,
  type BatchHit,
  type BatchProject,
  type BatchProtein,
} from "../shared/batch";
import {
  decisions,
  indexReviews,
  reviewMethod,
  scopeKey,
  type ReviewScope,
} from "../shared/batch-review";
import {
  compareTheoreticalTrypsinDigests,
  positionsText,
} from "../shared/theoretical-digest";
import type { SimilarSettings } from "../shared/fasta-results";

type Value = string | number | undefined;
type Book = ExcelJS.stream.xlsx.WorkbookWriter;
const yes = (b: unknown) => (b ? "Yes" : "No");
const fraction = (n: number, d: number) => (d ? n / d : undefined);
function digestLabel(s: SimilarSettings) {
  return [
    s.minimumLength + "–" + s.maximumLength + " aa",
    s.maximumMissedCleavages + " missed cleavages",
    s.cleaveBeforeProline ? "K/R including before P" : "K/R except before P",
    s.countOccurrences ? "Matched copies" : "Distinct sequences",
  ].join(" · ");
}
function width(label: string) {
  if (
    /header|warnings|definition|details|^value$|digest at review/i.test(label)
  )
    return 66;
  if (
    /notes|name|assessment|sequences|resolution|positions|accessions|sequence$|organism/i.test(
      label,
    )
  )
    return 38;
  if (
    /decision|reconciliation|saved|utc|analyst|^parameter$|theoretical comparison/i.test(
      label,
    )
  )
    return 34;
  return Math.min(28, Math.max(16, label.length + 5));
}
function clean(v: Value) {
  if (typeof v !== "string") return v;
  const text = v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "");
  if (text.length > 32767)
    throw new Error(
      "A report cell exceeds Excel's 32,767-character limit. Check long notes or input fields.",
    );
  return text;
}
// Commit rows as they are written. Each continuation sheet repeats the same filterable headings.
function table(book: Book, name: string, labels: string[], freeze = 2) {
  if (labels.length > 16384)
    throw new Error("Too many columns for Excel in " + name);
  let part = 0,
    count = 0;
  function start() {
    part++;
    const sheet = book.addWorksheet(name + (part > 1 ? " " + part : ""), {
      views: [
        { state: "frozen", xSplit: freeze, ySplit: 1, showGridLines: false },
      ],
    });
    sheet.columns = labels.map((l) => ({
      width: width(l),
      style: {
        numFmt: l.endsWith(" %")
          ? "0.0%"
          : l === "E-value"
            ? "0.00E+00"
            : l === "Neutral mass (Da)"
              ? "0.00000"
              : "General",
        font: { name: "Calibri", size: 11, color: { argb: "FF20354B" } },
        alignment: { vertical: "middle", wrapText: true },
      },
    }));
    const head = sheet.addRow(labels.map(clean));
    head.height = Math.min(
      220,
      Math.max(
        36,
        ...labels.map(
          (l, i) =>
            18 * Math.ceil(l.length / Math.max(8, (sizes[i] - 4) * 0.82)),
        ),
      ),
    );
    head.eachCell((c) => {
      c.font = {
        bold: true,
        color: { argb: "FFFFFFFF" },
        name: "Calibri",
        size: 11,
      };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF17365D" },
      };
      c.alignment = { vertical: "middle", wrapText: true };
    });
    head.commit();
    count = 1;
    return sheet;
  }
  const sizes = labels.map(width);
  let sheet = start();
  function end() {
    if (count > 1)
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: count, column: labels.length },
      };
    sheet.commit();
  }
  return {
    add(values: Value[]) {
      if (values.length !== labels.length)
        throw new Error("Unexpected column count in " + name);
      if (count >= 1048576) {
        end();
        sheet = start();
      }
      const row = sheet.addRow(values.map(clean));
      let lines = 1;
      count++;
      row.eachCell((cell, i) => {
        const v = cell.value;
        if (typeof v === "string") {
          lines = Math.max(
            lines,
            v
              .split(/\r?\n/)
              .reduce(
                (n, s) =>
                  n + Math.max(1, Math.ceil(s.length / (sizes[i - 1] * 0.9))),
                0,
              ),
          );
        }
        const status =
          labels[i - 1] === "Reconciliation" ||
          labels[i - 1] === "Review decision";
        const color =
          status && (v === "Accepted" || v === decisions.accepted)
            ? "FFE2F2EB"
            : status && v === decisions.pending
              ? "FFFFF0C7"
              : count % 2 === 0
                ? "FFF0F5FA"
                : undefined;
        if (color)
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: color },
          };
      });
      row.height = Math.min(400, lines * 16 + 6);
      row.commit();
    },
    end,
  };
}

function summary(book: Book, p: BatchProject, scopes: ReviewScope[]) {
  const groups = p.preview.databases.map((d) =>
    scopes.filter((s) => s.database === d.label),
  );
  const sheet = table(
    book,
    "Summary",
    [
      "Theoretical comparison",
      ...p.preview.databases.map((d) => d.label),
      "Definition",
    ],
    1,
  );
  const metric = (
    label: string,
    fn: (g: ReviewScope[]) => Value,
    definition: string,
  ) => sheet.add([label, ...groups.map(fn), definition]);
  metric(
    "Project",
    () => p.title,
    "Saved theoretical results, including all retained hits. Screen filters do not affect this report.",
  );
  metric(
    "Input rows",
    () => p.preview.rows.length,
    "The same input list applies to each database. Do not add the database columns together.",
  );
  metric(
    "Rows not searched",
    () => p.preview.rows.filter((r) => !r.selected.length).length,
    "See Input List for omitted rows and reasons.",
  );
  metric(
    "Queries",
    (g) => g.length,
    "Each selected query from each input row counts once per database.",
  );
  metric(
    "With hits",
    (g) => g.filter((s) => s.hits.length).length,
    "At least one retained candidate, including self-matches.",
  );
  metric(
    "No hit",
    (g) => g.filter((s) => !s.hits.length).length,
    "No retained BLAST hit. This does not establish absence.",
  );
  metric(
    "Identical sequence",
    (g) =>
      g.filter((s) =>
        s.hits.some((h) => h.target.sequence === s.query.protein.sequence),
      ).length,
    "Queries with a full sequence match, regardless of accession or review.",
  );
  metric(
    "Reconciled",
    (g) => g.filter((s) => s.status !== decisions.pending).length,
    "Accepted plus no acceptable counterpart.",
  );
  metric(
    "Accepted",
    (g) => g.filter((s) => s.status === "Accepted").length,
    "One or more accepted matches and no explicitly flagged pair.",
  );
  metric(
    "No acceptable counterpart",
    (g) => g.filter((s) => s.status === decisions.none).length,
    "Explicit analyst conclusion for this query and database.",
  );
  metric(
    "Needs reconciliation",
    (g) => g.filter((s) => s.status === decisions.pending).length,
    "No conclusion or at least one explicitly flagged pair.",
  );
  metric(
    "Preferred matches",
    (g) => g.filter((s) => s.preferred).length,
    "Up to one preferred accepted match per query and database.",
  );
  metric(
    "Candidate pairs",
    (g) => g.reduce((n, s) => n + s.hits.length, 0),
    "Each retained query and target pair counts separately.",
  );
  metric(
    "Zero shared peptides",
    (g) =>
      g.reduce((n, s) => n + s.hits.filter((h) => h.shared === 0).length, 0),
    "Pairs with no shared theoretical tryptic peptides under the saved settings.",
  );
  for (const k of [
    "accepted",
    "distinct",
    "rejected",
    "pending",
    "unreviewed",
  ] as const)
    metric(
      "Pairs · " + decisions[k],
      (g) =>
        g.reduce(
          (n, s) =>
            n +
            s.hits.filter(
              (h) =>
                (s.pairs.get(h.target.key)?.decision ?? "unreviewed") === k,
            ).length,
          0,
        ),
      k === "accepted"
        ? "Includes accepted pairs even when another pair is flagged for the same query."
        : "Current pair decisions, including self-matches.",
    );
  sheet.end();
}

function writeSheets(
  book: Book,
  p: BatchProject,
  version: string,
  scopes: ReviewScope[],
) {
  const { preview } = p;
  const queryHeaders = ["Input row", "Input ID", "Query", "Query source"];
  const scopeHeaders = [...queryHeaders, "Database"];
  const pairHeaders = [...scopeHeaders, "Candidate", "BLAST rank"];
  const queryId = (s: ReviewScope) => [
    s.query.row + 1,
    preview.rows[s.query.row].input.id,
    s.query.protein.accession,
    s.query.protein.database,
  ];
  const scopeId = (s: ReviewScope) => [...queryId(s), s.database];
  const pairId = (s: ReviewScope, h: BatchHit) => [
    ...scopeId(s),
    h.target.accession,
    h.rank,
  ];
  const metrics = [
    "Identity %",
    "Query coverage %",
    "Target coverage %",
    "Shared peptides",
    "Query peptides",
    "Target peptides",
  ];
  const values = (h?: BatchHit) =>
    h
      ? [
          h.hsps[0].identity / 100,
          h.queryCoverage / 100,
          h.targetCoverage / 100,
          h.shared,
          h.queryTotal,
          h.targetTotal,
        ]
      : metrics.map(() => undefined);
  const overview = table(
    book,
    "Query Overview",
    [
      ...queryHeaders,
      "Query name",
      ...preview.databases.flatMap((d) =>
        [
          "BLAST best",
          ...metrics,
          "Reconciliation",
          "Accepted accessions",
          "Preferred",
        ].map((label) => d.label + " · " + label),
      ),
    ],
    3,
  );
  const indexed = new Map(
    scopes.map((s) => [scopeKey(s.query, s.database), s]),
  );
  for (const q of p.queries) {
    const entries = preview.databases.map((d) =>
      indexed.get(scopeKey(q, d.label))!,
    );
    overview.add([
      ...queryId(entries[0]),
      q.protein.name,
      ...entries.flatMap((s) => [
        s.hits[0]?.target.accession ?? "No hit",
        ...values(s.hits[0]),
        s.status,
        s.accepted.map((h) => h.target.accession).join(", "),
        s.preferred?.target.accession,
      ]),
    ]);
  }
  overview.end();
  const reconciliation = table(
    book,
    "Reconciliation",
    [
      ...scopeHeaders,
      "Reconciliation",
      "BLAST best",
      "Preferred",
      "Accepted accessions",
      "Accepted pairs",
      "Flagged pairs",
      "Reviewed pairs",
      "Candidates",
      "Database notes",
      "Last analyst",
      "Last saved (UTC)",
      "Query name",
    ],
    3,
  );
  for (const s of scopes) {
    const last = s.history.at(-1);
    reconciliation.add([
      ...scopeId(s),
      s.status,
      s.hits[0]?.target.accession ?? "No hit",
      s.preferred?.target.accession,
      s.accepted.map((h) => h.target.accession).join(", "),
      s.accepted.length,
      s.flagged,
      s.pairs.size,
      s.hits.length,
      s.conclusion?.note,
      last?.analyst,
      last?.at,
      s.query.protein.name,
    ]);
  }
  reconciliation.end();
  for (const name of [
    "Accepted Matches",
    "Preferred Matches",
    "All Candidates",
  ]) {
    const sheet = table(
      book,
      name,
      [
        ...pairHeaders,
        "Review decision",
        "Preferred",
        "Reconciliation",
        ...metrics,
        "Query only",
        "Target only",
        "Query conservation %",
        "Target conservation %",
        "Assessment",
        "Self-match",
        "Query name",
        "Candidate name",
        "Query length (aa)",
        "Target length (aa)",
        "Positive similarity %",
        "Bit score",
        "E-value",
        "HSP count",
        "Analyst",
        "Audit notes",
        "Last saved (UTC)",
        "Query key",
        "Target key",
      ],
      3,
    );
    for (const s of scopes) {
      const hits =
        name === "All Candidates"
          ? s.hits
          : name === "Accepted Matches"
            ? s.accepted
            : s.preferred
              ? [s.preferred]
              : [];
      for (const h of hits) {
        const event = s.pairs.get(h.target.key),
          q = s.query.protein,
          t = h.target,
          first = h.hsps[0];
        sheet.add([
          ...pairId(s, h),
          decisions[event?.decision ?? "unreviewed"],
          yes(s.preferred === h),
          s.status,
          ...values(h),
          h.queryTotal - h.shared,
          h.targetTotal - h.shared,
          fraction(h.shared, h.queryTotal),
          fraction(h.shared, h.targetTotal),
          matchType(q, h),
          yes(q.key === t.key),
          q.name,
          t.name,
          q.length,
          t.length,
          first.positiveSimilarity / 100,
          first.bitScore,
          first.eValue,
          h.hsps.length,
          event?.analyst,
          event?.note,
          event?.at,
          q.key,
          t.key,
        ]);
      }
    }
    sheet.end();
  }
  const audit = table(
    book,
    "Audit History",
    [
      "Event",
      "Saved (UTC)",
      "Analyst",
      "Entered via",
      ...pairHeaders,
      "Previous decision",
      "Saved decision",
      "Previous notes",
      "Audit notes",
      "Previous preferred",
      "Preferred after",
      "Initial assessment",
      "Shared peptides",
      "Query peptides",
      "Target peptides",
      "Digest at review",
      "Version",
      "Query key",
      "Target key",
    ],
    2,
  );
  for (const e of p.reviewHistory ?? []) {
    audit.add([
      e.number,
      e.at,
      e.analyst,
      reviewMethod(e),
      e.row + 1,
      e.inputId,
      e.query,
      e.source,
      e.database,
      e.target,
      e.rank,
      decisions[e.previous],
      decisions[e.decision],
      e.previousNote,
      e.note,
      e.preferredBefore,
      e.preferredAfter,
      e.assessment,
      e.shared,
      e.queryTotal,
      e.targetTotal,
      digestLabel(e.settings),
      e.version,
      e.queryKey,
      e.targetKey,
    ]);
  }
  audit.end();
  const keys = Object.keys(preview.rows[0].input.original);
  const inputs = table(book, "Input List", [
    "Input row",
    "Input ID",
    "Accession",
    "Protein name",
    "Gene",
    "Source",
    "Resolution",
    "Options",
    "Selected queries",
    "Selected accessions",
    ...keys.map((k) => "CSV · " + k),
  ]);
  for (const r of preview.rows)
    inputs.add([
      r.input.row + 1,
      r.input.id,
      r.input.accession,
      r.input.name,
      r.input.gene,
      r.input.source,
      r.reason,
      r.candidates.length,
      r.selected.length,
      r.candidates
        .filter((c) => r.selected.includes(c.key))
        .map((c) => c.database + " · " + c.accession)
        .join(", "),
      ...keys.map((k) => r.input.original[k]),
    ]);
  inputs.end();
  const proteins = table(book, "Proteins", [
    "Database",
    "Accession",
    "Protein name",
    "Length (aa)",
    "Source (db)",
    "Entry name",
    "Organism (OS)",
    "Taxonomy (OX)",
    "Gene (GN)",
    "Existence (PE)",
    "PE description",
    "Sequence version (SV)",
    "FASTA header",
    "Protein key",
  ]);
  const seen = new Set<string>();
  function protein(t: BatchProtein) {
    if (seen.has(t.key)) return;
    seen.add(t.key);
    proteins.add([
      t.database,
      t.accession,
      t.name,
      t.length,
      t.db,
      t.identifier,
      t.organism,
      t.taxonomy,
      t.gene,
      t.existence,
      existenceLabels[t.existence],
      t.version,
      t.header,
      t.key,
    ]);
  }
  for (const q of p.queries) {
    protein(q.protein);
    for (const h of q.hits) protein(h.target);
  }
  proteins.end();
  const run = table(book, "Run Settings", ["Parameter", "Value", "Details"], 1);
  run.add(["Project", p.title, p.id]);
  run.add([
    "Exported (UTC)",
    new Date().toISOString(),
    "HCP Crosswalk " + version,
  ]);
  run.add(["Created (UTC)", p.created, "HCP Crosswalk " + p.appVersion]);
  run.add([
    "Review events",
    p.reviewHistory?.length ?? 0,
    "Audit History lists each saved decision in chronological order.",
  ]);
  run.add(["CSV", preview.csv, "SHA-256 · " + preview.csvHash]);
  for (const d of preview.databases) {
    run.add([d.label, d.file, "SHA-256 · " + d.hash]);
    run.add([
      d.label + " entries",
      d.count,
      "FASTA records indexed for this search.",
    ]);
  }
  run.add([
    "Search",
    p.blastVersion,
    "BLASTP against each database. E-value threshold 10.",
  ]);
  run.add([
    "Retained hit limit",
    p.limit,
    "Per query and database. BLAST rank follows the original order for distinct targets.",
  ]);
  run.add([
    "Alignment metrics",
    "First high-scoring segment (HSP)",
    "Identity, positive similarity, bit score and E-value describe the first HSP.",
  ]);
  run.add([
    "Coverage",
    "All HSPs",
    "Query coverage uses BLAST qcovs. Target coverage counts each covered residue once.",
  ]);
  run.add([
    "Tryptic digest",
    digestLabel(p.settings),
    "Exact theoretical sequences only. No experimental detections.",
  ]);
  run.add([
    "Shared Peptides",
    "One row per shared sequence per pair",
    "Positions are 1-based and inclusive. Sum the Counted column per pair to recover shared counts. Blank mass indicates an unsupported residue.",
  ]);
  run.add([
    "Conservation",
    "Shared count divided by the respective digest total",
    "An empty percentage indicates a zero denominator.",
  ]);
  run.add([
    "Input row",
    "One-based index of nonempty input records",
    "Use input row, query source, query accession and target database to distinguish repeated IDs.",
  ]);
  for (const warning of preview.warnings)
    run.add(["FASTA warning", warning, undefined]);
  run.end();
  return { pairHeaders, pairId };
}

export async function writeBatchReport(
  project: BatchProject,
  path: string,
  version: string,
  signal: AbortSignal,
  progress: (text: string) => void,
) {
  signal.throwIfAborted();
  const temp = join(dirname(path), "." + randomUUID() + ".tmp");
  const stream = createWriteStream(temp, { flags: "wx" });
  const closed = once(stream, "close");
  // A disk error may arrive while worksheet rows are still being produced.
  const failure = new Promise<never>((_, reject) =>
    stream.once("error", reject),
  );
  void closed.catch(() => {});
  async function generate() {
    await once(stream, "open");
    const book = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream,
      useStyles: true,
      useSharedStrings: false,
    });
    book.creator = "HCP Crosswalk";
    const scopes = [...indexReviews(project).values()];
    progress("Writing theoretical results and review history…");
    summary(book, project, scopes);
    const { pairId, pairHeaders } = writeSheets(book, project, version, scopes);
    const peptides = table(
      book,
      "Shared Peptides",
      [
        ...pairHeaders,
        "Sequence",
        "Counted",
        "Query positions",
        "Target positions",
        "Query copies",
        "Target copies",
        "Length (aa)",
        "Neutral mass (Da)",
        "Unsupported residues",
      ],
      3,
    );
    let n = 0;
    const total = project.queries.reduce((sum, q) => sum + q.hits.length, 0);
    for (const s of scopes)
      for (const h of s.hits) {
        if (n++ % 100 === 0) {
          progress(
            "Writing shared theoretical peptides · pair " + n + " of " + total,
          );
          await setImmediate();
          signal.throwIfAborted();
          if (stream.destroyed)
            throw new Error("The report file could not be written.");
        }
        if (!h.shared) continue;
        const { rows } = compareTheoreticalTrypsinDigests(
          s.query.protein.sequence,
          h.target.sequence,
          project.settings,
        );
        let counted = 0;
        for (const r of rows) {
          if (r.status !== "shared") continue;
          const count = project.settings.countOccurrences
            ? Math.min(r.leftPositions.length, r.rightPositions.length)
            : 1;
          counted += count;
          peptides.add([
            ...pairId(s, h),
            r.sequence,
            count,
            positionsText(r.leftPositions),
            positionsText(r.rightPositions),
            r.leftPositions.length,
            r.rightPositions.length,
            r.length,
            r.monoisotopicMass,
            r.unsupportedResidues.join(", "),
          ]);
        }
        if (counted !== h.shared)
          throw new Error(
            "Saved peptide counts disagree with the digest for " +
              s.query.protein.accession +
              " and " +
              h.target.accession +
              ".",
          );
      }
    peptides.end();
    progress("Finishing Excel workbook…");
    await book.commit();
    await closed;
  }
  try {
    await Promise.race([generate(), failure]);
    signal.throwIfAborted();
    await rename(temp, path);
  } finally {
    stream.destroy();
    await closed.catch(() => {});
    await rm(temp, { force: true });
  }
}
