# Bundled NCBI BLAST+

Run `pnpm blast:install` to download the official NCBI BLAST+ binaries for the current platform. Only `blastp` and `makeblastdb` are copied into the platform-specific `bin` directory. Those generated binaries are ignored by Git and included as Electron extra resources during packaging.

The first supported release target is `darwin-arm64`. The installer also maps macOS x64, Linux arm64/x64, and Windows x64 archives published by NCBI.
