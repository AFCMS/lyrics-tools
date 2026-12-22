import { execFile } from "node:child_process";
import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

import { cac } from "cac";

import { embedOpusPictures, readFlacPictures } from "./artwork.ts";

const runCommand = promisify(execFile);
const flacExtension = ".flac";

interface OutputFile {
  source: string;
  destination: string;
  convert: boolean;
}

interface ConversionPlan {
  directories: string[];
  files: OutputFile[];
}

// Resolve symlinks in existing parents without creating the destination first.
async function resolveDestination(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return join(await resolveDestination(dirname(path)), basename(path));
  }
}

function containsPath(directory: string, path: string): boolean {
  const subpath = relative(directory, path);
  return !isAbsolute(subpath) && subpath !== ".." && !subpath.startsWith(`..${sep}`);
}

async function writeOutput({ source, destination, convert }: OutputFile) {
  // Keep the existing output intact if FFmpeg or the copy fails.
  const temporaryDirectory = await mkdtemp(join(dirname(destination), ".music-converter-"));
  const temporaryFile = join(temporaryDirectory, "output");
  try {
    let completedFile = temporaryFile;
    if (convert) {
      const pictures = await readFlacPictures(source);
      const metadataArgs: string[] = [];
      if (pictures.length === 1) {
        // A metadata file keeps large base64 images out of the command line.
        const metadataFile = join(temporaryDirectory, "artwork.ffmetadata");
        await writeFile(
          metadataFile,
          `;FFMETADATA1\nMETADATA_BLOCK_PICTURE=${pictures[0].toString("base64")}\n`,
        );
        metadataArgs.push(
          "-f",
          "ffmetadata",
          "-i",
          metadataFile,
          "-map_metadata",
          "1",
          "-map_metadata",
          "0",
        );
      }
      await runCommand("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-xerror",
        "-i",
        source,
        ...metadataArgs,
        "-map",
        "0:a",
        "-c:a",
        "libopus",
        "-f",
        "opus",
        temporaryFile,
      ]);
      // FFmpeg's metadata input keeps only the last value for a repeated key.
      if (pictures.length > 1) {
        completedFile = join(temporaryDirectory, "output-with-artwork");
        await embedOpusPictures(temporaryFile, completedFile, pictures);
      }
    } else {
      await cp(source, temporaryFile, { preserveTimestamps: true, verbatimSymlinks: true });
    }
    await rename(completedFile, destination);
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function planDirectory(source: string, destination: string, plan: ConversionPlan) {
  plan.directories.push(destination);
  const entries = await readdir(source, { withFileTypes: true });
  const outputNames = new Set<string>();
  for (const entry of entries) {
    const convert = entry.isFile() && entry.name.toLowerCase().endsWith(flacExtension);
    const name = convert ? `${entry.name.slice(0, -flacExtension.length)}.opus` : entry.name;
    if (outputNames.has(name)) {
      throw new Error(`Multiple entries in "${source}" would produce "${name}".`);
    }
    outputNames.add(name);
    const sourcePath = join(source, entry.name);
    const destinationPath = join(destination, name);
    if (entry.isDirectory()) {
      await planDirectory(sourcePath, destinationPath, plan);
    } else {
      plan.files.push({ source: sourcePath, destination: destinationPath, convert });
    }
  }
}

async function convertDirectory(source: string, destination: string) {
  console.error(`Scanning ${source}...`);
  const plan: ConversionPlan = { directories: [], files: [] };
  await planDirectory(source, destination, plan);
  for (const directory of plan.directories) {
    await mkdir(directory, { recursive: true });
    if (!(await lstat(directory)).isDirectory()) {
      throw new Error(`Destination is not a real directory: "${directory}".`);
    }
  }

  let converted = 0;
  for (const [index, file] of plan.files.entries()) {
    const operation = file.convert ? "Converting" : "Copying";
    console.error(
      `[${index + 1}/${plan.files.length}] ${operation} ${relative(source, file.source)}`,
    );
    await writeOutput(file);
    if (file.convert) converted++;
  }
  console.error(`Done: ${converted} converted, ${plan.files.length - converted} copied.`);
}

const cli = cac("music-converter");

cli.usage("<source> <destination>");
cli
  .command("<source> <destination>", "Convert FLAC files to Opus and copy other files recursively")
  .action(async (source: string, destination: string) => {
    const sourceDirectory = await realpath(source);
    const destinationDirectory = await resolveDestination(resolve(destination));
    if (
      containsPath(sourceDirectory, destinationDirectory) ||
      containsPath(destinationDirectory, sourceDirectory)
    ) {
      throw new Error("Source and destination directories must not overlap.");
    }
    await convertDirectory(sourceDirectory, destinationDirectory);
  });

cli.help();

try {
  cli.parse(process.argv, { run: false });
  await cli.runMatchedCommand();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
