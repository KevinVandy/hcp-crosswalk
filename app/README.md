# HCP Crosswalk

HCP Crosswalk compares HCP protein identifications from an archived and updated UniProt FASTA search. It imports Skyline/MS-Amanda `.xlsx` exports directly, filters validated peptide evidence, groups identical protein sequences, finds the best sequence candidate in the opposite result set, and combines sequence and peptide evidence into an adjustable assessment.

## Run locally

Requirements: Node 22+, pnpm, and optionally NCBI BLAST+ 2.17 (`blastp` and `makeblastdb` on `PATH`).

```bash
pnpm install
pnpm dev
```

Without BLAST+, the app remains usable but clearly labels its 3-mer/edit-alignment fallback as exploratory. For authoritative BLAST scores, use Docker or install BLAST+ locally. You can point to a non-standard binary location with `BLAST_BIN_DIR=/path/to/bin`.

## Run with BLAST+ in Docker

```bash
pnpm docker:up
```

Open `http://localhost:4317`. The image installs NCBI BLAST+ 2.17.0 for either `amd64` or `arm64`.

Stop and remove the Compose containers with `pnpm docker:down`.

## Import rules

- Reads `.xlsx` directly with ExcelJS and chooses the largest populated worksheet; a sheet containing “All” wins a row-count tie.
- Requires the documented protein, peptide position, modified peptide sequence, and `Identified` columns.
- Keeps rows where `Identified = TRUE`.
- Removes bracketed modification names to derive the bare peptide sequence.
- Defines a unique peptide as `bare sequence + first position + last position`.
- Applies the minimum unique-peptide filter per protein accession, then groups proteins by identical full sequence.
- Uses detected proteins only for cross-database matching and proteotypic-peptide context.

The supplied workbooks are covered by regression tests and produce 170 exact sequence groups, 454 Old-only groups, and 532 New-only groups at the default three-peptide filter.

## Verification

```bash
pnpm typecheck
pnpm test
pnpm build
```

Each completed analysis is assigned a stable `/comparisons/<id>` route and saved atomically under `data/comparisons/`. Threshold adjustments, review decisions, and notes autosave to that local JSON file, so refreshing or reopening the route restores the report. The comparison can also be exported as XLSX or as a portable project JSON.

When using Docker Compose, `./data` is bind-mounted into the container so saved comparisons survive container restarts. Set `HCP_CROSSWALK_DATA_DIR` to choose a different storage directory.
