import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import type { MusixmatchRichsync } from "./musixmatch_richsync.ts";

// Format seconds to TTML clock time hh:mm:ss.mmm
function formatClockTime(sec: number): string {
  if (!Number.isFinite(sec)) throw new Error("Invalid RichSync timestamp");
  const sign = sec < 0 ? "-" : "";
  const totalMillis = Math.round(Math.abs(sec) * 1000);
  const hours = Math.floor(totalMillis / 3_600_000);
  const minutes = Math.floor((totalMillis % 3_600_000) / 60_000);
  const seconds = Math.floor((totalMillis % 60_000) / 1000);
  const millis = totalMillis % 1000;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  const mmm = String(millis).padStart(3, "0");
  return `${sign}${hh}:${mm}:${ss}.${mmm}`;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function convertRichsyncToTTML(data: unknown): string {
  if (!Array.isArray(data)) throw new Error("Invalid RichSync JSON: expected a top-level array");
  const lyrics = data as MusixmatchRichsync;
  const header =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<tt xmlns="http://www.w3.org/ns/ttml">\n` +
    `  <body>\n` +
    `    <div>\n`;

  const linesXml = lyrics
    .map((line, i) => {
      const pBegin = formatClockTime(line.ts);
      const pEnd = formatClockTime(line.te);
      const segments = line.l ?? [];
      const spans = segments
        .map((seg, index) => {
          // TTML span timing is relative to the parent paragraph's start.
          const begin = formatClockTime(seg.o);
          const end = formatClockTime(segments[index + 1]?.o ?? line.te - line.ts);
          const text = escapeXml(seg.c ?? "");
          return `<span begin="${begin}" end="${end}">${text}</span>`;
        })
        .join("");
      const content = spans || escapeXml(line.x ?? "");
      return `        <p xml:id="l${i}" begin="${pBegin}" end="${pEnd}">${content}</p>`;
    })
    .join("\n");

  const footer = `    </div>\n` + `  </body>\n` + `</tt>\n`;

  return header + linesXml + "\n" + footer;
}

function printUsage(exitCode = 0) {
  const cmd = path.basename(process.argv[1] ?? "musixmatch_ttml_converter.ts");
  console.log(
    [
      `Usage: node ${cmd} <input.json> [-o <output.ttml>]`,
      "",
      "Converts a Musixmatch richsync JSON file to TTML.",
      "",
      "Arguments:",
      "  <input.json>          Path to Musixmatch richsync JSON",
      "  -o, --out <file>      Optional output TTML path",
    ].join("\n"),
  );
  process.exit(exitCode);
}

function parseArgs(argv: string[]) {
  const out = { input: "", output: "" };
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    printUsage(argv.length === 0 ? 1 : 0);
  }

  // Simple parsing: first non-flag is input, support -o/--out
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-o" || a === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        console.error("Missing value for -o/--out");
        printUsage(1);
      }
      out.output = next;
      i++;
    } else if (!a.startsWith("-") && !out.input) {
      out.input = a;
    }
  }

  if (!out.input) {
    console.error("Error: missing <input.json>");
    printUsage(1);
  }

  out.input = path.resolve(out.input);
  if (!out.output) {
    const dir = path.dirname(out.input);
    const base = path.basename(out.input, path.extname(out.input));
    out.output = path.join(dir, `${base}.ttml`);
  } else {
    out.output = path.resolve(out.output);
  }

  return out;
}

if (import.meta.main) {
  try {
    const { input, output } = parseArgs(process.argv.slice(2));
    const richsync: unknown = JSON.parse(await readFile(input, "utf8"));
    await writeFile(output, convertRichsyncToTTML(richsync), "utf8");
    console.log(`Wrote TTML to: ${output}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
