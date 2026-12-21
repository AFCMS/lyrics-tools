import { expect, test } from "vitest";

import { parseLrc } from "./lrc.ts";
import { parseTtmlTime } from "./ttml-time.ts";

test("keeps plain lines and enhanced timing in the same file", () => {
  const cues = parseLrc(`[00:03.00]Plain line
[00:01.00]<00:01.00>Word <00:01.50>by <00:02.00>word<00:02.75>
[00:04.00]`);

  expect(cues).toEqual([
    {
      start: 1000,
      end: 2750,
      text: "Word by word",
      tokens: [
        { text: "Word ", offset: 0 },
        { text: "by ", offset: 500 },
        { text: "word", offset: 1000 },
      ],
    },
    { start: 3000, end: 4000, text: "Plain line", tokens: [] },
  ]);
});

test("applies offsets without dropping repeated or already-active lines", () => {
  const cues = parseLrc("[offset:+200]\r\n[00:00.00][00:05.00]Refrain\r\n[00:06.00]");
  expect(cues.map(({ start, end }) => [start, end])).toEqual([
    [-200, 4800],
    [4800, 5800],
  ]);
  expect(parseLrc("untimed text")).toEqual([]);
});

test("interprets TTML frame and tick values using the document rates", () => {
  const rates = { frames: 25, ticks: 50, subframes: 2 };
  expect(parseTtmlTime("00:00:02:12.1", rates)).toBe(2500);
  expect(parseTtmlTime("75t", rates)).toBe(1500);
  expect(parseTtmlTime("750ms", rates)).toBe(750);
  expect(parseTtmlTime("00:01:02.345", rates)).toBe(62_345);
});
