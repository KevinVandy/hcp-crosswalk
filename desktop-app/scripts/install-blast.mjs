import { createWriteStream } from "node:fs";
import {
  access,
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const version = process.env.BLAST_VERSION || "2.17.0";
const platform = process.platform;
const architecture = process.arch;
const projectDirectory = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const resourceKey = `${platform}-${architecture}`;
const archiveArchitecture = {
  "darwin-arm64": "aarch64-macosx",
  "darwin-x64": "x64-macosx",
  "linux-arm64": "aarch64-linux",
  "linux-x64": "x64-linux",
  "win32-x64": "x64-win64",
}[resourceKey];

if (!archiveArchitecture) {
  throw new Error(
    `NCBI BLAST+ packaging is not configured for ${resourceKey}.`,
  );
}

const executableSuffix = platform === "win32" ? ".exe" : "";
const outputDirectory = path.join(
  projectDirectory,
  "resources",
  "blast",
  resourceKey,
  "bin",
);
const outputBlastp = path.join(outputDirectory, `blastp${executableSuffix}`);
const outputMakeblastdb = path.join(
  outputDirectory,
  `makeblastdb${executableSuffix}`,
);

try {
  await Promise.all([access(outputBlastp), access(outputMakeblastdb)]);
  if (platform !== "win32") {
    await Promise.all([
      chmod(outputBlastp, 0o755),
      chmod(outputMakeblastdb, 0o755),
    ]);
  }
  console.log(`NCBI BLAST+ is already installed for ${resourceKey}.`);
  process.exit(0);
} catch {}

const archiveName = `ncbi-blast-${version}+-${archiveArchitecture}.tar.gz`;
const url = `https://ftp.ncbi.nlm.nih.gov/blast/executables/blast+/${version}/${archiveName}`;
const temporaryDirectory = await mkdtemp(
  path.join(tmpdir(), "hcp-crosswalk-blast-"),
);
const archivePath = path.join(temporaryDirectory, archiveName);

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      windowsHide: true,
    });
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} exited with code ${code}.`)),
    );
  });
}

try {
  console.log(`Downloading NCBI BLAST+ ${version} for ${resourceKey}…`);
  const response = await fetch(url);
  if (!response.ok || !response.body)
    throw new Error(
      `Download failed: ${response.status} ${response.statusText}`,
    );
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(archivePath),
  );
  const tarCommand =
    platform === "win32"
      ? path.join(
          process.env.SystemRoot || "C:\\Windows",
          "System32",
          "tar.exe",
        )
      : "tar";
  await run(tarCommand, ["-xzf", archivePath, "-C", temporaryDirectory]);

  const sourceDirectory = path.join(
    temporaryDirectory,
    `ncbi-blast-${version}+`,
    "bin",
  );
  await mkdir(outputDirectory, { recursive: true });
  const runtimeFiles =
    platform === "win32"
      ? (await readdir(sourceDirectory)).filter(
          (fileName) =>
            fileName === "blastp.exe" ||
            fileName === "makeblastdb.exe" ||
            fileName.toLowerCase().endsWith(".dll") ||
            fileName.toLowerCase().endsWith(".manifest"),
        )
      : ["blastp", "makeblastdb"];
  for (const fileName of runtimeFiles) {
    const destination = path.join(outputDirectory, fileName);
    await copyFile(path.join(sourceDirectory, fileName), destination);
    if (platform !== "win32") await chmod(destination, 0o755);
  }
  console.log(
    `Installed BLAST+ runtime (${runtimeFiles.length} files) in ${outputDirectory}.`,
  );
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}
