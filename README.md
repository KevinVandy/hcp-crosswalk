# HCP Crosswalk

HCP Crosswalk is a local-first protein and peptide evidence comparison tool for reconciling host cell protein results across database versions.

This repository is a Turborepo with two intentionally independent applications:

- `desktop-app/` — the primary Electron application for local analysis on Windows and macOS
- `app/` — the existing TanStack Start web application, retained while the desktop workflow is proven and eventually intended to become the marketing site

There is no shared application-code package. The desktop application is an intentional fork so it can replace the current web analysis UI without coupling the two migration paths.

## Requirements

- Node 22 (`>=22 <24`; Node 24 is not supported)
- pnpm 11.15.1
- Windows 10/11 x64 or Apple Silicon macOS for desktop distribution builds

## Windows setup

Install the official Node 22 x64 Windows package from the [Node.js v22 downloads](https://nodejs.org/download/release/latest-v22.x/). The Node installer includes npm and adds Node to the Windows PATH.

Close and reopen VS Code after installing Node so new terminals receive the updated PATH. Then open a PowerShell terminal and verify Node and npm:

```powershell
node --version
npm --version
```

The Node version must start with `v22`. Install the repository's pinned pnpm version globally with npm:

```powershell
npm install --global pnpm@11.15.1
pnpm --version
```

`pnpm --version` should print `11.15.1`. From the repository root, install dependencies and the Windows BLAST+ runtime, then start the desktop app:

```powershell
pnpm install
pnpm --filter hcp-crosswalk-desktop blast:install
pnpm dev:desktop
```

Leave that terminal open while developing. Electron Forge starts the Vite development server and opens the desktop application.

### Windows troubleshooting

If `node`, `npm`, or `pnpm` is not recognized, completely restart VS Code first. If only `pnpm` is missing, confirm that npm's global binary directory is on the user PATH:

```powershell
npm config get prefix
```

On a standard Windows installation this prints `%APPDATA%\npm`. Add that directory to the user PATH if necessary, restart VS Code, and retry `pnpm --version`.

If PowerShell reports that `npm.ps1` or `pnpm.ps1` cannot be loaded because running scripts are disabled, enable locally created scripts for your user account:

```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
Get-ExecutionPolicy
```

This does not require an administrator terminal, and `Get-ExecutionPolicy` should print `RemoteSigned`. Retry `npm --version` and `pnpm --version` after the policy change. As a one-command workaround on a managed computer where execution policy cannot be changed, use `npm.cmd` and `pnpm.cmd` instead.

## macOS and Linux setup

Use Node 22 through your preferred Node version manager. With NVM:

### Install

```bash
nvm install
nvm use
npm install --global pnpm@11.15.1
```

`.nvmrc` tells NVM which version the repository expects, but NVM does not switch versions merely because the file exists. Run `nvm use` after entering the repository, or configure NVM's optional zsh auto-switch hook.

Then install the workspace dependencies:

```bash
pnpm install
```

## Development

```bash
pnpm dev:desktop
pnpm dev:web
```

Those commands are monorepo-root scripts. From inside `desktop-app/`, use either `pnpm dev` or the equivalent `pnpm dev:desktop` alias.

## Batch FASTA comparison (desktop v0.8.0)

Select **New theoretical comparison** to search a CSV protein list against one or two complete FASTA databases. This workflow runs locally and uses no experimental evidence.

1. Choose a CSV and Database A. Add Database B if desired. Check the database nicknames and choose how many hits to retain per query per database (1–100, default 25).
2. Select **Review input sequences**. Choose one or more proteins for ambiguous matches. The program retains the original rows, including duplicate IDs and rows without a sequence. Confirm any unselected rows before continuing.
3. Select **Run batch BLAST**. Keep this workspace open until the project is saved. **Recent comparisons** lists saved theoretical projects. Reopening a completed project does not require the original inputs.
4. Use **Query overview** to compare the first retained hit in each database. Select **Matches** for the top five per database or **All candidate pairs** for the complete retained list. **Hide self-matches** hides the source record only. Rankings stay in their original database order.
5. Select a shared count for peptide sequences, positions and masses. Use **Inspect** to compare annotations, view an alignment or export SVG. **Columns** exposes FASTA fields. Use **Copy filtered table** to paste visible columns for all filtered rows into a spreadsheet. Numeric min/max filters on shared counts use the numerator.

Example UTF-8 CSV:

```csv
Input ID,Protein Accession,Protein Name,Source Database
001,P12345,,A
002,,Example protein,
```

Optional columns include Gene Name, Protein Sequence, Notes and Category. An explicit sequence takes precedence. Otherwise accessions match exactly, preserving isoform suffixes. When no accession is provided, a protein name is a case-insensitive phrase and a gene name is an exact case-insensitive filter. Source Database accepts A, B or a database nickname. When the same accession has identical sequences in both databases, the first is selected by default. Different sequences require a choice. Unrecognized metadata remains available in the original header.

The search uses local BLASTP with E-value threshold 10. Rank is the order returned for distinct targets. Identity, positive similarity, bit score and E-value describe the first high-scoring segment (HSP). Query coverage is BLAST qcovs. Target coverage counts each position covered by any HSP once. The complete display uses a non-overlapping HSP chain and shows its own full-length statistics separately. Exact sequence labels compare complete sequences among retained hits. A missing BLAST hit does not establish absence.

Shared theoretical counts use the FASTA Explorer Similar defaults described below. The denominator is the qualifying query digest. Change settings with **Apply and save digest settings** to recalculate from saved sequences without another BLAST search. No experimental reconciliation decisions or experimental reports are created by this workflow.

### Reviewing theoretical comparisons (desktop v0.8.1)

Open a saved v0.8.0 comparison from **Recent comparisons** or run a new comparison. Review decisions are saved locally in the theoretical project. Opening an existing project does not rerun BLAST or require the original files.

1. Choose **Inspect** on a candidate, then **Jump to review**. Select **Accepted equivalent**, **Related but distinct**, **Rejected match** or **Needs reconciliation**. Add optional analyst initials and audit notes. Choose **Save review** to continue inspecting or **Save review and close** to return to the table.
2. Multiple candidates can be accepted for each query in each database. Mark one accepted candidate as **Preferred match** if desired. Switching preference keeps the earlier acceptance. Changing the preferred candidate's decision away from accepted clears the preference. BLAST rank and exact sequence labels stay unchanged.
3. **Reconciliation** counts each input row, selected query sequence and target database combination separately. Every combination starts pending, including exact matches and queries without hits. At least one acceptance reconciles the combination once all explicitly flagged pairs have been addressed. Unreviewed alternatives do not block acceptance. Hiding self-matches only changes the results view.
4. If no retained candidate is suitable, choose **Review** in Reconciliation and save **No acceptable counterpart**. First address any accepted or flagged candidates. To reconsider the conclusion, save **Open for review**. A negative decision describes the reviewed results and does not establish absence from the proteome.
5. **Audit history** shows each save, including note revisions, analyst, timestamps, previous and new decisions, changes of preference, rank and the theoretical digest settings at review time. Use **Copy filtered table** for a spreadsheet. Later changes to digest settings preserve previous review records.

### Quick decisions and theoretical Excel reports (desktop v0.8.2)

In **All candidate pairs** or a query's **Matches**, use **Zero shared only** to focus on candidates with zero shared peptides under the saved digest settings. Optionally enter your name or initials. Choosing a **Review decision** saves immediately, preserves existing notes and records the change in **Audit history**. No decision is assigned automatically. Changing a preferred match away from accepted requires confirmation. Use **Inspect** to edit the rationale or choose a preferred match. A rejected pair leaves the query open unless another pair or a database decision reconciles it.

Choose **Export Excel report** at the top of any saved theoretical comparison. Select an Excel filename and folder. The workbook captures the entire saved comparison, even during partial review. It includes filtered-out rows and self-matches. Apply any pending digest changes before exporting. No original input files or new BLAST search are required.

| Worksheets | What to look for |
| --- | --- |
| Summary, Query Overview | Counts by database and the original best matches alongside preferred matches |
| Reconciliation | One record for each selected query and target database, including no-hit queries |
| Accepted Matches, Preferred Matches, All Candidates | Per-pair decisions, metrics and latest notes. Accepted pairs can still belong to a query with another flagged match. |
| Audit History | Chronological saves with UTC times, entry method, previous and new notes, decisions, preferences and digest settings |
| Input List, Proteins, Run Settings | Original CSV fields, unsearched inputs, FASTA annotations, file hashes, versions and analysis settings |
| Shared Peptides | One row per shared sequence per pair, with positions and neutral monoisotopic mass. Sum **Counted** per pair for the shared total. Zero-shared pairs appear in All Candidates. |

These are snapshots. Editing a workbook does not change the project. Use **Copy filtered table** to copy only a filtered subset.

## FASTA Explorer (v0.7.0)

### Searching and comparing results

Click a column heading to sort, then click again to reverse the order. Use **Apply filters** to combine accession or protein name text, database, and inclusive minimum and maximum lengths. Filters and sorting cover all matching records before pagination. Enter the same minimum and maximum for an exact value. **Reset filters** clears the filters independently of sorting.

**Similar** shows the original BLAST rank and adds identity, query coverage, and shared theoretical tryptic peptide columns. Percentage filters use the displayed precision. **Restore BLAST ranking** returns the remaining hits to their original order. **Back to results** returns from an alignment without repeating the search.

The clickable peptide count compares both complete FASTA sequences, including residues outside aligned regions. Its defaults are 5–30 amino acids inclusive, zero missed cleavages, cleavage after K/R except immediately before P, and one count per distinct exact sequence. Click a count to see all positions in both proteins (1-based, inclusive). You can change both length limits, allow up to one or two missed cleavages, enable cleavage before P, or count matched occurrences. In that mode each exact sequence contributes the smaller of its two occurrence counts. Changes recalculate the displayed hits locally without another BLAST search. These predictions are independent of the detected-peptide badges and do not affect reconciliation, reports, or the alignment digest's 6–30 default.

FASTA Explorer is a read-only database investigation module with two workflows:

- **Standalone theoretical FASTA Compare:** open FASTA Explorer and load any Old and New protein FASTA files. No LC-MS result files or reconciliation project are required. Search both databases by accession, identifier, protein name, or any FASTA-header text; page through matching entries; find similar sequences in the opposite database; place any two proteins in the comparison tray; and run a pairwise alignment.
- **Project-connected exploration:** open a saved reconciliation project and then select FASTA Explorer. Load the project's Old and New FASTA files. Search results matching an accession detected in that project are marked as detected, and their detected peptide sequences are underlined in pairwise alignments.

FASTA Explorer sessions are held only in memory. Searches and alignments do not create candidate pairs, change equivalence decisions, alter unique-protein classifications, save data into the reconciliation project, or trigger reconciliation recalculation. Similarity search uses one BLAST thread by default and runs only when explicitly requested.

### v0.7.1 display and naming update

FASTA Explorer pairwise alignments now show the complete sequences. BLAST HSPs remain the anchors and continue to supply the reported identity, similarity, coverage, E-value, and bit-score statistics; a display-only refinement fills in N-terminal, C-terminal, and intervening regions so residues outside the HSPs remain visible. Exact residues use lines, substitutions use dots, gaps are explicit, and project-connected detected peptides remain underlined.

Both new Crosswalk projects and standalone FASTA Explorer sessions accept short, editable database nicknames. The application suggests labels from selected filenames, saves Crosswalk labels in the project, and falls back to `Old` and `New` for existing projects that do not contain labels.

### v0.7.2 structured search and copying

FASTA Explorer supports database scope (first, second, or both), field-specific searching (accession, identifier, protein name, complete header, sequence, or all text), `contains`, `starts with`, and `exact` matching, and multiple terms combined as `match any (OR)` or `match all (AND)`. Terms can be entered on separate lines or separated with commas or semicolons. Sequence searches accept amino-acid letters and ignore spaces within each submitted sequence. Wildcards are intentionally reserved for a later release.

### v0.7.3 inspection exports

In a reconciliation pair's **Peptide evidence** tab, **Copy table for Excel** places an Excel-ready tab-delimited table on the clipboard. One row is written per peptide sequence; the pair's full protein-group accessions are retained, and multiple positions, areas, or modified sequences remain separated within their respective cells. Individual table text also remains selectable.

In the **Sequence alignment** tab, **Export SVG figure** downloads the alignment result and view currently displayed as a complete, publication-quality vector figure. The SVG includes database nicknames, protein-group accessions, alignment metrics, identical-residue and substitution annotations, explicit gaps and unaligned extensions, and detected-peptide underlines. It contains the entire alignment at a fixed 70 aligned positions per line, regardless of the on-screen preview limit or monitor size. SVG files can be resized without loss of sharpness and can be placed directly into PowerPoint, Word, Illustrator, Inkscape, or compatible journal-production workflows.

### v0.7.4 alignment transparency and advisory diagnostics

The project inspection screen and FASTA Explorer identify the active alignment method, query direction, BLAST or affine-gap parameters, and engine version when available. They report **BLAST HSP metrics** separately from **Complete-display metrics**. HSP identity and coverage describe only the selected BLAST high-scoring segment chain; complete-display identity, coverage, and gaps are recalculated after HCP Crosswalk fills terminal and intervening regions for visualization. Peptide-anchored results explicitly state that they use uniquely placed shared detected peptides and deterministic BLOSUM62 affine-gap alignment rather than another BLAST run.

Advisory warnings identify three inspection conditions: a decrease of at least 20 identity percentage points from BLAST HSPs to the complete display; at least 25 gap columns comprising at least 35% of displayed columns; or failure to align every shared detected peptide sequence at its recorded Old/New coordinates. These deliberately conservative notices support visual review. They do not reject a result, change the stored recommendation, alter a preferred alignment, rerun analysis, or affect reconciliation. Version 0.7.4 does not change the project schema or any alignment algorithm, so existing projects and previously generated rescue results remain valid and open without migration.

### v0.7.5 publication alignment presentation

Sequence rows now use the representative protein accession as their primary label while database nicknames remain visible in headings, metric labels, legends, and SVG metadata. Detected peptides use high-contrast dark red for the first protein and dark blue for the second protein, with labeled rows and legends providing identification independent of color. The same palette is used in project inspection, the full-sequence explorer, FASTA Explorer, and newly exported SVG figures.

FASTA Explorer alignments can be exported directly as complete, publication-quality SVG figures. The export includes both protein accessions and database names, the alignment method and query direction, separate BLAST-HSP and complete-display metrics, residue annotations, gaps, terminal extensions, and project-connected detected-peptide underlines when present. Standalone theoretical comparisons omit peptide marks. Version 0.7.5 changes presentation and export only; it does not alter the project schema, reconciliation decisions, candidate generation, BLAST settings, or stored alignment results.

### v0.7.6 simplified theoretical tryptic digest

After aligning two proteins in FASTA Explorer, analysts can generate a theoretical tryptic digest without affecting alignment or reconciliation. The digest uses zero missed cleavages and no modifications or precursor-charge calculations. The default peptide-length range is 6–30 amino acids, and an optional rule allows cleavage after K/R even when the following residue is P. Standard mode retains the usual proline exception.

Summary cards count distinct theoretical peptide sequences for each protein, shared sequences, and sequences unique to either protein; repeated occurrences remain available as multiple positions in one table row. The sortable and filterable comparison table includes sequence, length, neutral monoisotopic mass, and positions in both proteins. **Copy visible table for Excel** writes the current filtered and sorted rows as tab-delimited text with accessions and digest parameters. The calculation is performed only on demand for the current FASTA Explorer alignment, is not stored in project JSON, and has no effect on existing projects or reconciliation performance.

### v0.7.7 Boolean FASTA search syntax

FASTA Explorer accepts NCBI-style typed Boolean queries. `AND` and `OR` are case-insensitive, adjacent unquoted terms imply `AND`, and `AND` is evaluated before `OR`. Quoted phrases require exact phrase boundaries, so `"transforming growth factor"` can match a longer name such as transforming growth factor beta, while `"transforming growth factor beta"` does not also match transforming growth factor beta-2. For example, `G3IA12 or "transforming growth factor"` returns either the accession or any entry containing the quoted phrase. The selected database and field still scope the query.

Line breaks, commas, and semicolons remain `OR` separators for pasted accession lists. Amino-acid sequence queries support the same Boolean syntax; spaces inside a quoted sequence are ignored. Parentheses, `NOT`, and wildcards remain reserved for a later update. Search queries are temporary FASTA Explorer state and do not alter saved projects, project schemas, alignment results, or reconciliation.

### v0.7.8 unique-protein table display

The **Current unique protein groups** dialog now uses a bounded, two-direction native scrolling region, fixed column widths, and wrapped accession-group text. Large New or Old unique-protein lists and protein groups containing many accessions therefore keep the name, peptide, abundance, outcome, and candidate-pair columns reachable instead of expanding the accession column beyond the dialog. A compatibility display guard selects one representative accession when an older project stored a complete slash- or semicolon-delimited group in the representative field. This changes presentation only: all grouped accessions remain displayed, and saved projects, protein grouping, outcomes, and reconciliation data are not rewritten.

### v0.7.9 New-unique protein database investigation

From **Current unique protein groups**, select **New search** and choose **Investigate New against complete Old FASTA** to examine why a protein group is currently unique to the New LC-MS search. The analyst reselects the clean New and Old FASTA files used for the project; HCP Crosswalk verifies both SHA-256 hashes against normalization provenance. The New FASTA supplies each available accession-member sequence in every current New-unique protein group, while the complete Old FASTA supplies targets regardless of whether they were detected by the Old search.

The investigation builds the Old BLAST database once and submits all New-unique member sequences in one batch. It retains the five strongest Old matches per member and reports identity, directional New and Old coverage, E-value, bit score, Old-search status, mapped New detected peptides, conserved peptides, and an advisory interpretation. Results can be searched and expanded by protein group. **Inspect** runs a dedicated pairwise alignment and displays the complete alignment with New detected peptides underlined; Old peptides are also marked when the matched Old accession belongs to a currently included detected group. The batch operation reports its stage and can be cancelled.

Investigation results are temporary and read-only. They are not candidate pairs, do not establish database or biological uniqueness, and never change reconciliation decisions, protein groups, exclusions, or report counts. Reselecting the original FASTA files avoids embedding complete databases in project JSON. The source/target implementation is intentionally generalized for subsequent Old-to-New and optional external-reference-proteome investigation updates.

### v0.7.10 Unique-investigation table readability

The New-unique protein investigation gives both peptide-conservation columns additional width and permits their headings to wrap cleanly. This prevents **Peptides conserved**, **Conserved peptides**, and their neighboring headings from overlapping on narrower displays. No investigation calculations, reconciliation data, or saved-project fields changed.

### v0.7.11 General database display names

New projects now begin with neutral **Database A** and **Database B** roles rather than assuming that the comparison is Old UniProt versus New UniProt. Selecting search-result or FASTA files suggests concise display names from recognizable database, release, proteome, and species terms—including UniProt, NCBI, RefSeq, Ensembl, CHO, mouse, rat, and human—and the analyst can replace either suggestion with a name of up to 32 characters. A one-click filename-suggestion control is available during setup. Database A remains the left/reference side and Database B remains the right/comparison side internally, so changing a display name never changes data orientation or analysis.

The selected names now propagate through setup progress, normalization review, dashboard summaries and settings, unique-protein monitoring, New-unique database investigation, peptide evidence, alignment annotations, and major Excel report headers. Stable Excel worksheet names and the internal `old`/`new` data keys are retained for automation and saved-project compatibility. Existing projects open unchanged, retain their saved names, and can be renamed from the dashboard at any time.

### v0.7.12 Bidirectional unique-protein database investigation

The read-only unique-protein investigation introduced in v0.7.9 now works in both project directions. In **Current unique protein groups**, select either Database A or Database B, then choose **Investigate [selected database] against complete [opposite database] FASTA**. HCP Crosswalk hash-validates the reselected source and target FASTA files, searches every available accession-member sequence from each currently unique source protein group against the complete opposite FASTA—including proteins not detected in the opposite LC-MS search—and retains the five strongest matches per member.

Both directions use the same batch BLAST settings and report detection status, identity, directional source/target coverage, E-value, bit score, detected-peptide conservation, and advisory interpretation. A selected match opens in the complete alignment viewer with detected peptides from the unique source protein underlined; detected target peptides are also shown when the target belongs to an included protein group. Results remain temporary and cannot change reconciliation, exclusions, protein grouping, or report counts. Existing projects and the original Database B-to-Database A workflow remain compatible.

### v0.7.13 Optional reference-proteome investigation

The unique-protein investigation summary now includes the source protein name next to each representative accession. This value is read from the representative accession's descriptive FASTA protein name rather than the `GN=` gene symbol or locus identifier; older projects fall back to their stored descriptive metadata only when that FASTA name is unavailable. After inspecting a source-to-opposite-database match, the analyst can optionally select a separate reference FASTA—such as mouse RefSeq—and BLAST the displayed source protein, the displayed opposite-database protein, or both against that reference. The five highest-bit-score reference matches report accession, protein name, identity, directional coverage, and E-value, and each match can be opened as a full-length, publication-exportable alignment. Detected peptides remain marked on project proteins; reference proteins carry no detected-peptide annotation.

Reference FASTA files are selected only when this investigation is requested and can be changed at any time. HCP Crosswalk suggests a concise reference-proteome nickname from the filename, and the analyst can replace it with a name such as **Mouse RefSeq**; the full filename remains available as provenance without being used as the alignment label. A compact key above each on-screen alignment, and explicit FASTA-record metadata in each exported SVG, map every database nickname to its accession. Sequence rows then use concise accession-only labels with starting residue coordinates placed directly beside the sequence. The reference search is temporary and read-only: it is not saved as reconciliation evidence and cannot change candidate pairs, protein groups, uniqueness, exclusions, decisions, or report counts. On the investigation screen it appears immediately after the inspected project alignment and before the theoretical tryptic digest.

### v0.7.14 Copyable unique-investigation tables and detected digest peptides

The unique-protein investigation summary and each expanded **Top matches** table now provide copy-for-Excel controls. They place tab-delimited column headings and rows on the clipboard so the analyst can paste the complete visible summary or selected protein group's match results directly into Excel. The copied data include protein names, member counts, accessions, detection status, identity, directional coverage, peptide-conservation counts, E-value, bit score, and interpretation where applicable. An active summary search limits both the visible table and the copied rows.

The theoretical tryptic digest table now identifies exact unmodified sequence matches to detected LC-MS peptides independently for both aligned proteins, and includes those indicators in copied digest data. This is an annotation of existing project evidence only; it does not change digestion, alignment, uniqueness, or reconciliation. The investigation dialog opens at nearly the full available monitor width, supports a standard/maximum-width control, and retains horizontal resizing for intermediate widths. Existing project files require no migration.

### v0.7.15 Unique-investigation coverage correction and metric provenance

Unique-protein and optional reference-proteome batch investigations now calculate directional coverage from the actual query and subject residue-coordinate intervals in the retained BLAST HSP. Earlier versions calculated target coverage from the gapped alignment-column count; insertions could therefore produce an impossible value slightly above 100%. Both directional coverage values are now bounded by the biological sequence lengths and cannot exceed 100%.

Investigation tables and copied Excel-ready text now explicitly label identity and coverage as **batch-screening** metrics. The screen explains that these values come from the fast standard-BLASTP database screen and its strongest HSP, whereas **Inspect** deliberately reruns the selected pair using Sensitive BLAST with BLOSUM45, word size 2, Smith–Waterman traceback, and a deterministic non-overlapping HSP chain. Because the search settings and HSP selection differ, inspected identity and coverage can legitimately differ from the batch table. This correction changes only temporary investigation calculations and labeling; saved projects, reconciliation decisions, protein groups, exclusions, and report counts remain unchanged.

Search-result accessions and names are selectable and have direct copy controls. The details dialog provides the original complete FASTA header and full sequence with Copy accession, Copy name, Copy sequence, and Copy FASTA actions. Analysts can select up to 200 results and copy accessions, names, or complete FASTA entries in bulk; a two-protein comparison tray also provides Copy both FASTA.

## Input normalization

New comparisons support three independent input adapters:

- **Skyline CSV + FASTA** is the recommended Skyline v26.1 workflow. It reads a compact peptide-level `.csv` export without repeated protein metadata and preserves each ordered, slash-delimited `Protein Accession` value as the authoritative Skyline protein group.
- **ProteinPilot Peptide Summary** reads the native tab-delimited `.txt` export directly and preserves each ordered, semicolon-delimited `Accessions` value as the authoritative ProteinPilot protein group. Do not convert the file to Excel first.
- **Skyline workbook (legacy)** retains the original `.xlsx` workflow, including its repeated protein names, descriptions, and sequences. Existing saved Skyline projects remain loadable and do not require migration.

Skyline CSV and ProteinPilot comparisons require four files: the Old and New peptide result files and the clean Old and New CHO FASTA files. Each FASTA is authoritative for that side of the analysis and must contain only `Cricetulus griseus` entries marked `OX=10029`. Product proteins, decoys, common contaminants, digestion enzymes, and quantitation standards do not belong in the clean FASTA.

For ProteinPilot, set **Minimum confidence** (inclusive, default 95%) and **Minimum peptide length** (inclusive, default 6 amino acids) at project creation. These conditioning settings are saved with the project and cannot be changed during reconciliation. To compare, for example, 95% and 99% confidence, create two separate projects from the same source files. ProteinPilot floating-point export noise is handled with a small numerical tolerance at the selected inclusive threshold. Skyline CSV also uses the import-time **Minimum peptide length** setting.

For Skyline CSV, `Identified = True` is the required primary acceptance rule and is applied independently to the Old and New searches. **Library Probability Score** and **Library Score1** are available as optional secondary numeric filters, but both are disabled by default. Each optional filter has an explicit `≤` or `≥` operator and threshold. These library fields are recorded as raw scores rather than described as confidence percentages. Missing or nonnumeric values fail an enabled score filter. The selected rules are fixed at import and recorded in project provenance and the Excel report.

The compact Skyline CSV requires `Protein Accession`, `Peptide Sequence`, `Peptide Modified Sequence Full Names`, `Identified`, and `Total Area`. `Protein Description` is optional but strongly recommended because HCP Crosswalk displays it while the analyst reviews decoys, contaminants, mixed assignments, and proteins absent from the clean FASTA. `Library Probability Score` and `Library Score1` are required only when their respective optional filters are enabled. Protein name, preferred name, and sequence columns are unnecessary. Slash-delimited accession groups such as `A0A... / A0A...` remain one source group. Peptide locations and flanking residues are recalculated from the representative clean-FASTA sequence rather than trusted from repeated CSV metadata.

If an originating laboratory filtered the supplied result files, select **The source results were filtered before they were provided** and describe that preprocessing. Reports call these the source results _as provided_ because HCP Crosswalk cannot reconstruct records removed upstream.

Choose **Review normalization** before analysis. The preview reports raw rows, confidence-accepted rows, short peptides, clean-FASTA entries, reverse decoys, non-FASTA assignments, mixed CHO/non-CHO assignments, and sequence mismatches. Every flagged assignment must receive a confirmed category and disposition. Suggested exclusions can be confirmed in bulk and then adjusted individually. A mixed assignment may be excluded, reduced to its clean-FASTA CHO relationships, or used to exclude the listed CHO proteins. Non-FASTA records may be retained separately as quantitation standards, but standards never contribute to CHO HCP counts or reconciliation.

Protein names, descriptions, full sequences, lengths, peptide positions, and flanking amino acids are derived from the clean FASTA, while the search engine remains authoritative for protein-group membership. For Skyline CSV and ProteinPilot, all retained CHO accessions remain in their original order and the first retained CHO accession is the representative sequence used for comparison. A mixed CHO/non-CHO group confirmed as **Keep CHO only** loses only its non-CHO members; the remaining CHO group stays intact. Distinct source groups are never merged merely because representative sequences are identical. Multiple peptide positions are retained. ProteinPilot `Intensity (Peptide)` values are averaged per source protein group and unmodified peptide sequence after conditioning. Skyline CSV uses the maximum precursor `Total Area` for a deduplicated unmodified peptide, preserving the established legacy Skyline abundance behavior when multiple precursor charge states are present. Observation count, minimum, and maximum remain available in the normalized peptide evidence. Top3 uses the three highest resulting peptide abundance values.

The accession-level, identical-FASTA-sequence regrouping strategy from v0.5.0 is intentionally preserved in Git commit `f5dc5af` as a future optional mode for search engines that do not provide reliable native protein grouping. It is not the default for Skyline or ProteinPilot.

The Excel report adds **Normalization Summary**, **Import Review**, and **Quantitation Standards** sheets for Skyline CSV and ProteinPilot projects. The source hashes, FASTA hashes, identification and score rules, peptide-length threshold, upstream-filtering declaration, review decisions, and separate standard observations are also preserved in the project JSON and **Settings and Provenance** sheet.

## Protein reconciliation policy

HCP Crosswalk treats evidence assessment and final protein reconciliation as separate concepts. Reconciliation uses a bipartite graph: Old and New proteins are nodes, and candidate pairs are edges. This permits zero, one, or multiple accepted equivalence mappings per protein without double-counting proteins in the final outcome totals.

- Exact full-protein sequences are equivalent by definition, even when the detected peptide sets differ. Exact pairs with fewer than three shared detected peptides receive a warning.
- A non-exact pair with two or more shared detected peptide sequences is provisionally equivalent immediately. An analyst can confirm or override that default.
- A pair with exactly one shared detected peptide needs analyst reconciliation.
- A pair with zero shared detected peptides is distinct for reconciliation purposes. BLAST remains supporting evidence but does not establish equivalence by itself.
- A protein is equivalent when it has at least one accepted pair. It needs reconciliation when it has no accepted pair but at least one pending pair. It becomes unique only when neither an accepted nor a pending pair remains.
- Many-to-many results are reported as distinct Old equivalent proteins, distinct New equivalent proteins, accepted pair mappings, and connected equivalence components.

Use **Save review** in the pair detail panel to persist a decision and keep the panel open, or use **Save review and close** to return directly to the protein-pairs table after the save succeeds. A failed save leaves the panel open with the draft intact. The analyst can mark a pair equivalent, distinct with both proteins unique, distinct with either or both proteins matched elsewhere, or needing reconciliation. An audit note is required when overriding the automatic default or selecting a “matched elsewhere” decision. Every save appends one timestamped audit event; previous entries are never overwritten.

The sequence-alignment annotation uses a fixed-width cell for every aligned position: `|` marks an identical amino acid, `·` marks a substitution, and a blank cell marks a gap or explicitly unaligned position. Annotation cells scale with the selected sequence zoom, preserving alignment on laptop and large-monitor displays. **BLAST HSPs** leaves sequence outside selected HSPs unaligned; **Refined** deterministically aligns intervening regions when they are within the documented refinement limit.

For a difficult Old/New pair, choose **Run alignment rescue** in its sequence-alignment viewer. Rescue runs only for the open pair and generates both a sensitive BLAST alternative (BLOSUM45, word size 2, Smith–Waterman traceback) and a shared-peptide-anchored alternative. Use **Alignment result** to move among Standard and every saved rescue result; detected-peptide overlays and zoom behavior remain consistent. HCP Crosswalk marks the recommended result from the latest run, but the analyst decides which result to **Save as preferred**. The preferred current result opens first the next time the pair is inspected. Older runs are retained, and a result is marked out of date if its protein sequences, peptide evidence, standard HSP evidence, or rescue algorithm version no longer matches the pair. Alignment selection never changes the reconciliation decision automatically.

Use **Excel report** in the application header to export the complete reporting workbook. This is a snapshot of the current project: export it again whenever reconciliation decisions change. The workbook separates original-search results from current reconciled results and contains:

- **Original Search Summary**, plus separate Old/New protein and peptide sheets. These report input rows, protein groups before and after filtering, reported search-engine protein groups, distinct detected and proteotypic peptide sequences, and protein-peptide evidence records. Protein tables include all member accessions, the representative accession, grouping source, names, descriptions, sequence length, detected and proteotypic peptide counts, `Top3 Sum`, `Total Area`, peptide sequences, and the representative full protein sequence.
- **Reconciled Summary**, **Reconciled Proteins**, **Equivalence Mappings**, and **Equivalence Components**. These report one current outcome for every Old and New protein, accepted mappings (including exact-by-definition, provisional, and analyst-confirmed status), and many-to-many connected components.
- **Old Unique Abundance** and **New Unique Abundance** preserve native search-engine protein groups and list every currently unique group with its `Top3 Sum`, rank, and percentile relative to all included protein groups in that same search. Each sheet also contains a 10-percentile-bin histogram table. These are export-time snapshots of relative abundance only; they do not use spiked-in standards or calculate absolute protein abundance.
- Detailed **Candidate Pair Details**, **Reconciliation Warnings**, **Audit Trail**, **Pair Peptide Evidence**, **BLAST HSPs**, **Alignment Results**, and **Settings and Provenance** sheets for reproducibility and review. **Alignment Results** contains the complete Standard and rescue alignment strings, method settings, statistics, currency status, and preferred/recommended flags. Rescue runs and preferred-result changes are also written to **Audit Trail**. Audit events remain immutable: repeated review saves create numbered revisions, earlier events are marked superseded, and the latest event is marked current. The worksheet distinguishes each historical event note from the pair's current review note and provides local display time, its time zone, and the canonical UTC timestamp.
- **Exclusion Summary**, **Excluded Proteins**, **Excluded Peptides**, and **Exclusion Audit Log** distinguish originally imported evidence from the evidence currently included in analysis and retain exclusion/restoration reasons, notes, timestamps, and affected pairs.
- Skyline CSV and ProteinPilot projects also include **Normalization Summary**, **Import Review**, and **Quantitation Standards**, separating source conditioning from later analyst exclusions and reconciliation.

`Top3 Sum` is calculated from the three highest deduplicated peptide Total Area values for each search-engine protein group. The **XLSX** control inside the comparison table remains a separate filtered-table export and only includes the rows currently in that table scope.

The unique-abundance ranking and histogram are calculated only when the full Excel report is generated. They are not recalculated while opening an inspection, saving a review, filtering the table, or otherwise reconciling proteins.

The **Shared peptides** table filter starts with all comparisons visible. Choose **Equal to** to isolate pairs with exactly 0, 1, 2, or another number of shared detected peptides. Choose **Greater than** to retain pairs above the entered count. Clear the peptide count or select **Reset to all** to remove the filter.

The protein-comparison table opens in the routine LC-MS view with **Shared peptides > 0**, keeping zero-shared sequence-only candidates out of the initial reconciliation queue. Choose **Clear all filters** to restore every retained candidate pair. Use the **Pair review queue** filter to move directly among exact matches, automatic unique pairs with zero shared peptides, one-shared-peptide pairs needing reconciliation, provisional two-or-more-shared-peptide equivalents, and analyst-completed pairs. The separate **Protein outcome** filter finds every displayed pair involving a protein whose final outcome is equivalent, unique, or needs reconciliation.

Choose **View current unique proteins** on the reconciliation card to monitor the live Old and New unique-protein-group lists. The searchable view preserves native ProteinPilot or Skyline accession groups and reports peptide counts, abundance fields, and why each group is currently unique. **Show pairs** closes the monitor, clears table filters, and searches the selected representative accession so its rejected or zero-shared candidates can be inspected. “Unique” here means no accepted equivalent and no pair still needing reconciliation under the current LC-MS crosswalk; it is not a claim of biological uniqueness. The view is calculated from existing project data and requires no saved-project migration.

The dashboard begins with an actionable **Reconciliation work remaining** card. Its count is the number of protein groups—not candidate pairs—that still need analyst reconciliation; the Old/New split and affected-pair count explain the scope. Choose **Show affected proteins and pairs** to apply the Protein outcome filter and jump to the table. **Protein groups included in comparison** reports current native-group totals after the minimum-peptide rule and analyst exclusions; its conditioning notes retain the source-group totals and the number removed by the minimum-protein-evidence rule. **Database partition** uses one stacked bar per search and counts groups with or without an exact representative-sequence counterpart, so all segments remain in protein-group units even for many-to-many exact relationships. **Current peptide summary** reports the included peptide evidence.

At the bottom of the comparison table, choose 25, 50, or 100 rows per page and use **Previous** and **Next** to move through the filtered results. Changing filters, grouping, sorting, or rows per page returns to the first valid page. Saving a pair review and closing the inspection screen preserves the current page. The pinned **#** column numbers the filtered and sorted protein-pair rows continuously across pages; a collapsed protein group displays the range of pair numbers it contains.

### Analyst evidence exclusions

Imported records are never deleted. In a pair's **Peptide evidence** tab, expand a peptide and use **Exclude evidence** for the Old or New search occurrence that should not contribute. Use **Exclude protein** beside an Old or New protein group to remove an entire sequence group, such as a reverse decoy, common contaminant, product-related protein, digestion enzyme, incorrect identification, or other out-of-scope record. Every exclusion requires a reason and an audit note.

After an exclusion, HCP Crosswalk recalculates effective peptide counts, pair evidence, classification, protein outcomes, equivalence components, warnings, and reports. If a peptide exclusion drops a protein below **Minimum unique peptides**, that protein group is removed from the effective analysis automatically. The **Analysis exclusions** panel shows active and restored records and provides **Restore**; restoration also requires an audit note and recalculates the analysis. If changed evidence affects a prior analyst decision, the pair enters the **Evidence changed — reconfirm** queue and displays a reconfirmation warning until the analyst saves a new decision. Original-search report sheets remain unchanged, while the exclusion sheets and reconciled sheets describe the current effective analysis.

Beginning with v0.6.6, active projects reuse a bounded in-memory hydrated-project cache, the dashboard reuses effective protein data until exclusions or relevant settings change, and peptide ownership is recalculated through an indexed sequence lookup instead of repeatedly scanning every peptide against every protein. Existing project JSON remains authoritative and unchanged; reopening an uncached project performs a safe full rebuild before the optimized state is reused. Generalized observation-level peptide reporting validated across Skyline and ProteinPilot inputs remains deferred to the v0.7 development line.

When reviewing a one-shared-peptide pair, open **Inspect** and use **All candidate mappings for these proteins**. The two lists show every pair involving the selected Old protein and every pair involving the selected New protein, sorted with the highest shared-peptide count first. These lists deliberately ignore the active results-table filter, so stronger alternate mappings remain visible while **Shared peptides = 1** is active. Use **Open pair** to move directly to an alternate pair without closing the panel. Accession text is selectable, and the copy buttons in the table and detail panel copy all accessions in that protein group.

After the pair detail panel closes, the table marks that row as **Last inspected** and keeps a notice above the table with the Old/New accessions and a **Reopen** button. If filters, pagination, or a collapsed group hide the row, the notice remains visible and explains why the marked pair is outside the current view. The marker moves when another pair is inspected, clears when a different comparison project opens, and is navigation-only—it does not change reconciliation, audit history, or exports.

Use the **Display settings** (text-size icon) in the application header to choose **Compact** (95%), **Comfortable** (105%, the default), or **Large** (115%) interface text and spacing. The preference is saved locally on each computer and is not stored in comparison projects. Important table evidence and inspection-panel metadata use a larger minimum text size and higher-contrast secondary color; the **Last inspected** pair also uses a stronger blue background and outline when the pointer is not hovering over it.

The **Active reconciliation warnings** banner opens a **Warning pairs** list. **Open pair** navigates directly to the affected comparison. A “matched elsewhere” decision conflict clears automatically when the pair is corrected. An exact-sequence/low-shared-peptide evidence warning can be cleared with **Acknowledge** only after entering an audit note. Acknowledgements are preserved in the project, shown in the pair audit area, and included in the Excel **Audit Trail**; the banner changes to **No active reconciliation warnings** when all current warnings have been corrected or acknowledged.

## Using the project on another Windows computer

For normal use without a development environment, build the installer with `pnpm desktop:make`, then copy `desktop-app\out\make\squirrel.windows\x64\HCP-Crosswalk-Setup.exe` to the other computer by OneDrive, a network share, or a USB drive. The installer contains the application and BLAST runtime, so Node, npm, and pnpm are not required on the destination computer. Development builds are not code-signed yet, so Windows may display a publisher or SmartScreen warning.

Git is the preferred way to move the current source and its history between computers. On the other computer, complete the [Windows setup](#windows-setup), then clone and start the project:

```powershell
cd "$HOME\Documents"
git clone https://github.com/KevinVandy/hcp-crosswalk.git
cd hcp-crosswalk
pnpm install
pnpm dev:desktop
```

If the repository already exists on that computer, open a terminal in it and run `git pull`, followed by `pnpm install` and `pnpm dev:desktop`. Saved comparisons are local application data and are not stored in Git. Transfer a comparison with the app's **Project JSON** export and import it on the other computer. Do not copy `node_modules`; `pnpm install` recreates dependencies for the destination computer.

The desktop app downloads the official platform-specific NCBI BLAST+ runtime when packaging. To install it before development:

```bash
pnpm --filter hcp-crosswalk-desktop blast:install
```

## Validation

```bash
pnpm typecheck
pnpm check
pnpm test
```

The supplied Skyline workbooks and ProteinPilot/FASTA research files are local fixtures and are intentionally ignored by Git. Their integration tests run automatically when their opt-in environment paths are provided; synthetic workbook, normalization, reporting, domain, and persistence tests run everywhere, including CI.

## Desktop installers

```bash
pnpm desktop:make
```

Electron Forge builds each installer on its native operating system:

- Windows: Squirrel `Setup.exe`, NuGet package, and release metadata
- macOS: DMG and ZIP

GitHub Actions runs both native builds and publishes the artifacts for testing. macOS pilot builds receive a valid ad-hoc signature so their bundle integrity can be verified, but production distribution still requires Windows code signing and Apple Developer ID signing/notarization.

To publish a GitHub Release, first update `desktop-app/package.json` to the release version and push a matching tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The tag pipeline publishes the Windows installer, macOS DMG, macOS ZIP, and a SHA-256 checksum file only after both native build jobs and bundled BLAST+ verification succeed. Rerunning the workflow safely replaces assets on the existing release.

Every push and pull request also runs `zizmor` in pedantic mode across all GitHub Actions workflows. Third-party actions are pinned to immutable commit SHAs, with their release versions retained in comments for maintainability.
