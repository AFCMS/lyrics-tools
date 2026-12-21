import type { LyricCue, LyricToken } from "./model.ts";

// Adapted from packages/lyrics/src/lrc.ts and lrc/time.ts in Oktomusic.
const timestamp = "(\\d+):(\\d{2})(?:[.:](\\d{1,3}))?";
const lineTag = new RegExp(`^\\[${timestamp}\\]`);
const wordTag = new RegExp(`<${timestamp}>`, "g");

function milliseconds([, minutes, seconds, fraction = ""]: RegExpExecArray) {
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + Number(fraction.padEnd(3, "0"));
}

function parseLine(text: string, start: number) {
  const words = [...text.matchAll(wordTag)];
  if (words.length === 0) return { text, tokens: [], lineEnd: undefined };

  const tokens: LyricToken[] = [{ text: text.slice(0, words[0].index), offset: 0 }];
  for (const [index, word] of words.entries()) {
    const wordText = text.slice(word.index + word[0].length, words[index + 1]?.index);
    if (wordText) tokens.push({ text: wordText, offset: milliseconds(word) - start });
  }
  const last = words.at(-1)!;
  const lineEnd =
    last.index + last[0].length === text.length ? milliseconds(last) - start : undefined;
  return {
    text: tokens
      .map((token) => token.text)
      .join("")
      .trim(),
    tokens: tokens.filter((token) => token.text),
    lineEnd,
  };
}

export function parseLrc(input: string): LyricCue[] {
  const offset = Number(/^\s*\[offset\s*:\s*([+-]?\d+)\s*\]/im.exec(input)?.[1] ?? 0);
  const lines = input.split(/\r\n?|\n/).flatMap((line) => {
    let remaining = line.trim();
    const starts: number[] = [];
    for (let match = lineTag.exec(remaining); match; match = lineTag.exec(remaining)) {
      starts.push(milliseconds(match));
      remaining = remaining.slice(match[0].length).trimStart();
    }
    if (starts.length === 0) return [];
    const parsed = parseLine(remaining, starts[0]);
    return starts.map((start) => ({ ...parsed, start: start - offset }));
  });
  lines.sort((a, b) => a.start - b.start);

  const cues: LyricCue[] = [];
  let nextStart = Infinity;
  for (let index = lines.length - 1; index >= 0; index--) {
    const { start, text, tokens, lineEnd } = lines[index];
    if (index + 1 < lines.length && lines[index + 1].start > start) {
      nextStart = lines[index + 1].start;
    }
    const lastWord = tokens.reduce((latest, token) => Math.max(latest, token.offset), 0);
    const estimatedEnd = start + Math.max(2000, text.length * 100, lastWord + 500);
    const end = Math.min(
      nextStart,
      lineEnd !== undefined && lineEnd > 0 ? start + lineEnd : Infinity,
    );
    const cueEnd = Number.isFinite(end) ? end : estimatedEnd;
    if (text && cueEnd > 0 && cueEnd > start) {
      cues.push({ start, end: cueEnd, text, tokens });
    }
  }

  return cues.reverse();
}
