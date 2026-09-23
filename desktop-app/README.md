# HCP Crosswalk Desktop

The local-first Electron version of HCP Crosswalk. It is an intentional fork of the current web application while the desktop workflow is proven; it does not import code from `../app` or require a web server.

Version 0.7.0 adds a read-only FASTA Explorer. It can compare two FASTA databases without LC-MS inputs, or connect to an open reconciliation project to identify detected accessions and underline detected peptides. Explorer actions remain isolated from reconciliation state and recalculation.

Version 0.7.1 expands FASTA Explorer alignments to a complete-sequence, BLAST-anchored display and adds editable, filename-suggested database nicknames to both FASTA Explorer and new Crosswalk projects. Projects saved before v0.7.1 retain the `Old` and `New` fallback labels.

Version 0.7.2 adds scoped and field-specific FASTA searching, contains/starts-with/exact match modes, multi-term OR/AND logic, amino-acid sequence search, on-demand complete protein details, and individual or bulk copying of accessions, names, sequences, and FASTA entries. Wildcard searching remains planned for a later release.

Version 0.7.3 makes each reconciliation Peptide Evidence table directly copyable as an Excel-ready, tab-delimited table. It also exports the currently viewed complete sequence alignment as a publication-quality SVG figure with database labels, accessions, metrics, residue annotations, gaps, and detected-peptide underlines. SVG output is vector-based and remains sharp when resized for presentations or journal figures.

Version 0.7.4 is a backward-compatible alignment-transparency update. Project inspection and FASTA Explorer now explain the active alignment method, parameters, and query direction and distinguish metrics calculated from selected BLAST HSPs from metrics recalculated across the complete displayed alignment. Nonbinding warnings identify an identity decrease of at least 20 percentage points after complete-sequence refinement, alignments with at least 25 gap columns and 35% gap-containing display columns, and project alignments in which not all shared detected peptide sequences align at their recorded coordinates. These warnings do not rerun, reject, recommend, or save an alignment and do not change candidate generation or reconciliation.

Version 0.7.5 uses the representative protein accession as the primary label on alignment sequence rows while retaining database nicknames in headings, metrics, legends, and figure metadata. Detected peptides use redundant, high-contrast dark red and blue underlines in project alignments, the full-sequence explorer, FASTA Explorer, and newly exported figures. FASTA Explorer can now export its complete alignment as a publication-quality SVG containing accessions, database names, method and query direction, separate BLAST-HSP and complete-display metrics, terminal extensions, gaps, residue annotations, and any project-connected detected-peptide marks. This presentation and export update does not change projects, reconciliation, BLAST, or stored alignment results.

Version 0.7.6 adds an on-demand theoretical tryptic digest for the two proteins currently aligned in FASTA Explorer. It uses zero missed cleavages, no modifications, and no precursor-charge expansion. Analysts can set peptide-length limits (6–30 amino acids by default) and optionally allow cleavage after K/R when followed by P. The digest reports distinct shared and protein-specific peptide sequences, retains repeated positions, calculates neutral monoisotopic mass, supports table filtering and sorting, and copies the visible rows to Excel-ready tab-delimited text. The digest is calculated only in FASTA Explorer and does not change projects or reconciliation.

Version 0.7.7 replaces the separate FASTA search match-mode controls with typed, case-insensitive `AND`/`OR` Boolean syntax and quoted exact phrases. Adjacent terms imply `AND`, `AND` is evaluated before `OR`, and lines, commas, and semicolons remain `OR` separators for pasted lists. Database and field scoping are unchanged. Parentheses, `NOT`, and wildcards are not yet supported. Queries are ephemeral and do not change saved projects or reconciliation.

Version 0.7.8 fixes the Current unique protein groups display for large lists and unusually large native protein groups. The table uses a bounded native horizontal/vertical scroll region, fixed column widths, and wrapped accession text so every detail column stays reachable. Older projects whose representative field contains a grouped accession string display one representative without modifying the stored group or project.

Version 0.7.9 adds a read-only batch investigation for current New-search unique protein groups. After reselecting the project’s hash-verified New and Old FASTA files, HCP Crosswalk queries every available New group-member sequence against the complete Old database in one BLAST run, including Old proteins absent from the LC-MS results. The searchable group summary and five best matches per member report bidirectional coverage, identity, Old detection status, and conservation of New detected peptides. Selected pairs open in the complete alignment viewer with detected-peptide underlining. Results remain temporary and never change reconciliation.

Version 0.7.10 widens the peptide-conservation columns in both New-unique investigation result tables and lets their headings wrap cleanly so adjacent headings do not overlap. This is a presentation-only update.

Version 0.7.11 generalizes database nomenclature. New projects use neutral Database A/Database B roles, suggest editable names from selected filenames, and propagate the chosen names through the main UI, unique-protein investigation, alignments, and major Excel report headers. Internal old/new keys and stable worksheet names remain unchanged for backward compatibility, and existing projects can be renamed without recalculation.

Version 0.7.12 makes the unique-protein database investigation bidirectional. Analysts can select current unique groups from either Database A or Database B and batch-search every available group-member sequence against the complete opposite FASTA, including undetected targets. Both directions provide the same five-hit summaries, detection status, directional coverage, peptide conservation, and inspectable detected-peptide alignment while remaining temporary and read-only.

## Development

```bash
nvm install
nvm use
pnpm install
pnpm blast:install
pnpm dev
```

Node 22 is required (the project includes an `.nvmrc`). The file is read when you run `nvm use`; it does not switch Node automatically unless your shell has NVM's optional auto-switch hook. Electron Forge's current packaging path is not compatible with Node 24/26.

From this directory, `pnpm dev` and `pnpm dev:desktop` are equivalent. From the monorepo root, use `pnpm dev:desktop`.

The app opens a native desktop window. Excel workbooks are selected through native dialogs, analysis runs in a worker thread, and saved comparisons live under Electron's per-user application-data directory. Use **Show local data** in the sidebar to reveal that directory.

BLAST+ is required for new analyses. The app does not silently substitute a different similarity algorithm when BLAST is unavailable; diagnostics explain how to install or configure the binary instead.

## Verification and packaging

```bash
pnpm typecheck
pnpm test
pnpm package
pnpm make
```

`pnpm package` and `pnpm make` ensure the current-platform NCBI BLAST+ runtime is present before building. Electron Forge produces a Squirrel `Setup.exe` on Windows and DMG/ZIP artifacts on macOS. Unsigned macOS pilot builds are ad-hoc signed after packaging so the finished bundle has a valid internal signature. The repository's native Windows and macOS GitHub Actions builds validate both paths. Developer ID signing and Apple notarization should still be added before distributing outside a small pilot group.

## Architecture

- `src/main`: Electron lifecycle, native dialogs, persistence, export, and IPC
- `src/preload`: narrow typed renderer API with context isolation
- `src/renderer`: React, shadcn/ui, charts, and TanStack Table beta
- `src/worker`: XLSX parsing, peptide grouping, and protein alignment
- `src/shared`: serializable domain and IPC contracts
- `resources/blast`: platform-specific BLAST+ runtime resources

Comparisons are stored as atomic, file-per-comparison JSON records, with small metadata sidecars for the recent-comparisons list. This keeps the pilot inspectable and avoids renderer storage limits without prematurely adding a database.

## Version-2 comparison method

Exact full-sequence groups are removed before approximate candidate discovery. The remaining proteins are searched with BLASTP in both directions using explicit BLOSUM62, word-size, gap, SEG, composition-statistics, E-value, and top-five-target parameters. Every HSP is retained; aggregate identity and Old/New coverage use a deterministic monotonic, non-overlapping HSP chain instead of a single top HSP.

Candidate pairs are the canonical union of top-five BLAST candidates in either direction and every pair supported by a peptide sequence detected in both searches. Assessments distinguish Exact, Likely equivalent, Related, Sequence-related only, and Potentially unique. Shared detected peptides are experimental evidence; exact peptide occurrence in the opposite protein is retained separately as in-silico mapping support.

The Refined sequence view is display-only. It combines selected BLAST HSPs and unambiguous shared-peptide anchors with a bounded deterministic affine-gap alignment between anchors; it never changes BLAST metrics or assessment gates. Version-1 projects open read-only and can be explicitly reanalyzed into a separate version-2 project.
