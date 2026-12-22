import { execFile } from "node:child_process";
import {
  constants,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
  type FileHandle,
} from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";

import { convertRichsyncToTTML } from "./musixmatch_ttml_converter.ts";

const STREAMINFO = 0;
const VORBIS_COMMENT = 4;
const LAST_METADATA_BLOCK = 0x80;
const flacExtension = ".flac";

const formats = [
  { command: "lyrics", flag: "has_lyrics", extension: ".txt" },
  { command: "subtitles", flag: "has_subtitles", extension: ".lrc" },
  { command: "richsync", flag: "has_richsync", extension: ".json" },
] as const;
type Format = (typeof formats)[number];
type TrackMetadata = Partial<Record<Format["flag"], unknown>>;

const runCommand = promisify(execFile);
let hasRequested = false;

async function readExactly(file: FileHandle, buffer: Buffer, position: number) {
  let offset = 0;
  while (offset < buffer.length) {
    const { bytesRead } = await file.read(
      buffer,
      offset,
      buffer.length - offset,
      position + offset,
    );
    if (bytesRead === 0) throw new Error("métadonnées FLAC tronquées");
    offset += bytesRead;
  }
}

function parseIsrcs(block: Buffer): string[] {
  let offset = 0;

  function readUint32() {
    if (offset + 4 > block.length) throw new Error("commentaire Vorbis tronqué");
    const number = block.readUInt32LE(offset);
    offset += 4;
    return number;
  }

  const vendorLength = readUint32();
  offset += vendorLength;
  const fieldCount = readUint32();
  const codes: string[] = [];

  for (let index = 0; index < fieldCount; index++) {
    const length = readUint32();
    const end = offset + length;
    if (end > block.length) throw new Error("commentaire Vorbis tronqué");
    const field = block.toString("utf8", offset, end);
    offset = end;

    if (field.slice(0, 5).toUpperCase() === "ISRC=") {
      const code = field.slice(5).trim();
      if (code) codes.push(code);
    }
  }

  return codes;
}

async function readIsrcs(path: string): Promise<string[]> {
  const file = await open(path, "r");
  try {
    const { size } = await file.stat();
    const header = Buffer.alloc(4);
    let signaturePosition = 0;
    await readExactly(file, header, signaturePosition);

    // Older files can have an ID3v2 tag before the FLAC signature.
    if (header.toString("latin1", 0, 3) === "ID3") {
      await readExactly(file, header, 6);
      const tagLength = header.reduce((length, byte) => length * 128 + (byte & 0x7f), 0);
      signaturePosition = 10 + tagLength;
      await readExactly(file, header, signaturePosition);
    }
    if (header.toString("latin1") !== "fLaC") {
      throw new Error("signature FLAC absente");
    }

    // RFC 9639 §8: skip unrelated metadata blocks without reading the audio.
    const metadataStart = signaturePosition + header.length;
    let position = metadataStart;
    let codes: string[] | undefined;
    while (true) {
      await readExactly(file, header, position);
      const flags = header.readUInt8(0);
      const type = flags & 0x7f;
      const length = header.readUIntBE(1, 3);
      if (position === metadataStart && (type !== STREAMINFO || length !== 34)) {
        throw new Error("bloc STREAMINFO invalide");
      }

      const blockStart = position + header.length;
      position = blockStart + length;
      if (position > size) throw new Error("métadonnées FLAC tronquées");

      if (type === VORBIS_COMMENT && codes === undefined) {
        const block = Buffer.alloc(length);
        await readExactly(file, block, blockStart);
        codes = parseIsrcs(block);
      }
      if (flags & LAST_METADATA_BLOCK) return codes ?? [];
    }
  } finally {
    await file.close();
  }
}

function reportError(path: string, operation: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`${path}: ${operation}: ${message}`);
  process.exitCode = 1;
}

async function findFlacPaths(directory: string): Promise<string[]> {
  const folders = [directory];
  const files: string[] = [];
  for (const folder of folders) {
    const entries = await readdir(folder, { withFileTypes: true }).catch((error: unknown) => {
      if (folder === directory) throw error;
      reportError(folder, "cannot read directory", error);
      return [];
    });
    for (const entry of entries) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) folders.push(path);
      else if (entry.name.toLowerCase().endsWith(flacExtension)) files.push(path);
    }
  }
  return files.sort();
}

async function requestMusixmatch(command: "track" | Format["command"], isrc: string, file: string) {
  if (hasRequested) await delay(2_000 + Math.floor(Math.random() * 3_001));
  hasRequested = true;

  const request = runCommand("musixmatch-cli", [command, "--isrc", isrc], { timeout: 30_000 });
  request.child.stdin?.end();
  try {
    const { stdout } = await request;
    if (!stdout.trim()) throw new Error("musixmatch-cli returned no output");
    return stdout;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("musixmatch-cli was not found on PATH", { cause: error });
    }
    reportError(file, `${command} (${isrc})`, error);
  }
}

function parseTrackMetadata(raw: string): TrackMetadata {
  const metadata: unknown = JSON.parse(raw);
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new Error("expected a track metadata object");
  }
  return metadata as TrackMetadata;
}

async function sidecarExists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function writeSidecar(path: string, contents: string, skipExisting: boolean) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporaryDirectory = await mkdtemp(join(directory, ".lyrics-retrieval-"));
  try {
    const temporaryFile = join(temporaryDirectory, "output");
    await writeFile(temporaryFile, contents, "utf8");
    if (skipExisting) {
      try {
        // A file can appear between checking for it and finishing the download.
        await copyFile(temporaryFile, path, constants.COPYFILE_EXCL);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
        throw error;
      }
    } else {
      await rename(temporaryFile, path);
    }
    console.error(`  Wrote ${path}`);
    return true;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function retrieveLyrics(
  file: string,
  outputStem: string,
  isrcs: string[],
  skipExisting: boolean,
) {
  const remaining = new Map(formats.map((format) => [format.command, format]));
  const ttmlPath = `${outputStem}.ttml`;
  let needsTtml = true;
  if (skipExisting) {
    try {
      for (const format of formats) {
        if (await sidecarExists(`${outputStem}${format.extension}`)) {
          remaining.delete(format.command);
        }
      }
      needsTtml = !(await sidecarExists(ttmlPath));
    } catch (error) {
      reportError(file, "checking existing lyric files", error);
      return;
    }

    if (needsTtml && !remaining.has("richsync")) {
      try {
        const richsync: unknown = JSON.parse(await readFile(`${outputStem}.json`, "utf8"));
        await writeSidecar(ttmlPath, convertRichsyncToTTML(richsync), skipExisting);
      } catch (error) {
        reportError(file, "converting existing RichSync to TTML", error);
      }
    }
    if (remaining.size === 0) {
      console.error("  Skipping downloads: all lyric formats already exist");
      return;
    }
  }

  for (const isrc of new Set(isrcs)) {
    const track = await requestMusixmatch("track", isrc, file);
    if (track === undefined) continue;

    let metadata: TrackMetadata;
    try {
      metadata = parseTrackMetadata(track);
    } catch (error) {
      reportError(file, `track metadata (${isrc})`, error);
      continue;
    }

    for (const format of remaining.values()) {
      const available = metadata[format.flag];
      if (available !== true && available !== 1) continue;

      const contents = await requestMusixmatch(format.command, isrc, file);
      if (contents === undefined) continue;
      try {
        const outputPath = `${outputStem}${format.extension}`;
        if (format.command === "richsync") {
          const richsync: unknown = JSON.parse(contents);
          const saved = await writeSidecar(outputPath, contents, skipExisting);
          if (skipExisting) remaining.delete(format.command);
          if (needsTtml) {
            const data: unknown = saved ? richsync : JSON.parse(await readFile(outputPath, "utf8"));
            await writeSidecar(ttmlPath, convertRichsyncToTTML(data), skipExisting);
          }
        } else {
          await writeSidecar(outputPath, contents, skipExisting);
        }
        remaining.delete(format.command);
      } catch (error) {
        reportError(file, `saving ${format.command} (${isrc})`, error);
      }
    }
    if (remaining.size === 0) break;
  }
}

async function main(args: string[]) {
  const usage =
    "Usage: node lyrics-retrieval/main.ts [--skip-existing] <source> [destination]\n\n" +
    "Fetch lyrics for FLAC files by ISRC. Without a destination, write sidecars next to the FLACs.\n" +
    "  --skip-existing  Keep existing sidecars and only download missing formats.";
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { help: { type: "boolean", short: "h" }, "skip-existing": { type: "boolean" } },
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage);
    process.exitCode = 2;
    return;
  }

  const { values, positionals } = parsed;
  const [sourceArg, destinationArg] = positionals;
  if (values.help) {
    console.log(usage);
    return;
  }
  if (!sourceArg || positionals.length > 2) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }

  const source = resolve(sourceArg);
  const destination = resolve(destinationArg ?? source);
  const skipExisting = values["skip-existing"] ?? false;
  try {
    console.error(`Scanning ${source}...`);
    const files = await findFlacPaths(source);
    for (const [index, path] of files.entries()) {
      const name = relative(source, path);
      console.error(`[${index + 1}/${files.length}] ${name}`);
      let isrcs: string[];
      try {
        if (!(await stat(path)).isFile()) continue;
        isrcs = await readIsrcs(path);
      } catch (error) {
        reportError(name, "cannot read ISRC", error);
        continue;
      }
      if (isrcs.length === 0) {
        console.error(`  Skipping ${name}: no ISRC tag`);
        continue;
      }

      const outputStem = join(destination, name).slice(0, -flacExtension.length);
      await retrieveLyrics(name, outputStem, isrcs, skipExisting);
    }
  } catch (error) {
    reportError(source, "lyrics retrieval failed", error);
  }
}

await main(process.argv.slice(2));
