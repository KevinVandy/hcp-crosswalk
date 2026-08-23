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

GitHub Actions runs both native builds and publishes the artifacts for testing. macOS pilot builds receive a valid ad-hoc signature so their bundle integrity can be verified, but production distribution still requires Windows code signing and Apple Developer ID signing/notarization.

To publish a GitHub Release, first update `desktop-app/package.json` to the release version and push a matching tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The tag pipeline publishes the Windows installer, macOS DMG, macOS ZIP, and a SHA-256 checksum file only after both native build jobs and bundled BLAST+ verification succeed. Rerunning the workflow safely replaces assets on the existing release.

Every push and pull request also runs `zizmor` in pedantic mode across all GitHub Actions workflows. Third-party actions are pinned to immutable commit SHAs, with their release versions retained in comments for maintainability.
