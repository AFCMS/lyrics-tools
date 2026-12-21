import type { LyricCue, LyricToken } from "./model.ts";
import { parseTtmlTime } from "./ttml-time.ts";
import type { TimingRates } from "./ttml-time.ts";

interface Interval {
  start: number;
  end: number;
}

// Adapted from packages/lyrics/src/ttml.ts in Oktomusic, using the browser's
// XML parser to preserve mixed text, inline spans, and line breaks in order.
export function parseTtml(input: string): LyricCue[] {
  const document = new DOMParser().parseFromString(input, "application/xml");
  const root = document.documentElement;
  if (
    !["tt", "ttml"].includes(root.localName) ||
    document.getElementsByTagNameNS(
      "http://www.mozilla.org/newlayout/xml/parsererror.xml",
      "parsererror",
    ).length
  ) {
    throw new Error("This file is not valid TTML.");
  }

  const parameterNamespace = "http://www.w3.org/ns/ttml#parameter";
  const parameter = (name: string) => root.getAttributeNS(parameterNamespace, name);
  const [numerator, denominator] = (parameter("frameRateMultiplier") ?? "").trim().split(/\s+/);
  const multiplier = Number(numerator) / Number(denominator);
  const frameRate = Number(parameter("frameRate")) || 30;
  const rates: TimingRates = {
    frames: frameRate * (Number.isFinite(multiplier) && multiplier > 0 ? multiplier : 1),
    subframes: Number(parameter("subFrameRate")) || 1,
    ticks: Number(parameter("tickRate")) || 1,
  };
  // Apple Music lyric TTML expresses child times on the media clock.
  const absolute =
    root.getAttributeNS("http://music.apple.com/lyric-ttml-internal", "timing") !== null;

  function interval(element: Element, parent: Interval): Interval {
    const begin = parseTtmlTime(element.getAttribute("begin"), rates);
    const end = parseTtmlTime(element.getAttribute("end"), rates);
    const duration = parseTtmlTime(element.getAttribute("dur"), rates);
    const base = absolute ? 0 : parent.start;
    const start = begin === undefined ? parent.start : base + begin;
    return {
      start: Math.max(parent.start, start),
      end: Math.min(
        parent.end,
        end === undefined ? Infinity : base + end,
        duration === undefined ? Infinity : start + duration,
      ),
    };
  }

  function readTokens(element: Element, timing: Interval, start: number, tokens: LyricToken[]) {
    for (const node of Array.from(element.childNodes)) {
      if (node instanceof Element) {
        if (node.localName === "br") tokens.push({ text: "\n", offset: timing.start - start });
        if (node.localName === "span") readTokens(node, interval(node, timing), start, tokens);
      } else if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
        const text = node.textContent?.replace(/[\t\r\n ]+/g, " ");
        if (text) tokens.push({ text, offset: timing.start - start });
      }
    }
  }

  const cues: LyricCue[] = [];
  function readCues(element: Element, parent: Interval) {
    const timing = interval(element, parent);
    if (timing.end <= timing.start) return;
    if (element.localName === "p") {
      const tokens: LyricToken[] = [];
      readTokens(element, timing, timing.start, tokens);
      const text = tokens
        .map((token) => token.text)
        .join("")
        .trim();
      if (text) {
        const lastWord = tokens.reduce((latest, token) => Math.max(latest, token.offset), 0);
        const end = Number.isFinite(timing.end)
          ? timing.end
          : timing.start + Math.max(2000, lastWord + 500);
        cues.push({ start: timing.start, end, text, tokens });
      }
      return;
    }

    for (const child of Array.from(element.children)) {
      if (["body", "div", "p"].includes(child.localName)) readCues(child, timing);
    }
  }

  readCues(root, { start: 0, end: Infinity });
  return cues.sort((a, b) => a.start - b.start);
}
