# HCP Crosswalk

HCP Crosswalk is a local-first protein and peptide evidence comparison tool for reconciling host cell protein results across database versions.

This repository is a Turborepo with two intentionally independent applications:

- `desktop-app/` — the primary Electron application for local analysis on Windows and macOS
- `app/` — the existing TanStack Start web application, retained while the desktop workflow is proven and eventually intended to become the marketing site

There is no shared application-code package. The desktop application is an intentional fork so it can replace the current web analysis UI without coupling the two migration paths.

## Requirements

- Node 22 (`nvm use` on macOS/Linux)
- pnpm 11.15.1 through Corepack
- Windows 10/11 x64 or Apple Silicon macOS for desktop distribution builds

## Install

```bash
nvm use
corepack enable
pnpm install
```

## Development

```bash
pnpm dev:desktop
pnpm dev:web
```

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

The supplied Skyline workbooks are local fixtures and are intentionally ignored by Git. Their integration tests run automatically when those files are present; synthetic workbook, domain, and persistence tests run everywhere, including CI.

## Desktop installers

```bash
pnpm desktop:make
```

Electron Forge builds each installer on its native operating system:

- Windows: Squirrel `Setup.exe`, NuGet package, and release metadata
- macOS: DMG and ZIP

GitHub Actions runs both native builds and publishes the unsigned artifacts for testing. Production distribution still requires Windows code signing and Apple signing/notarization.

To publish a GitHub Release, first update `desktop-app/package.json` to the release version and push a matching tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The tag pipeline publishes the Windows installer, macOS DMG, macOS ZIP, and a SHA-256 checksum file only after both native build jobs and bundled BLAST+ verification succeed. Rerunning the workflow safely replaces assets on the existing release.

Every push and pull request also runs `zizmor` in pedantic mode across all GitHub Actions workflows. Third-party actions are pinned to immutable commit SHAs, with their release versions retained in comments for maintainability.
