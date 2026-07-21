# HCP Crosswalk Desktop

The local-first Electron version of HCP Crosswalk. It is an intentional fork of the current web application while the desktop workflow is proven; it does not import code from `../app` or require a web server.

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

If BLAST+ has not been installed, the app remains usable with the exploratory local heuristic and makes that status visible in the UI.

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
