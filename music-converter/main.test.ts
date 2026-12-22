import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { expect, test } from "vitest";

const runCommand = promisify(execFile);
const hasFfmpeg = await runCommand("ffmpeg", ["-version"]).then(
  () => true,
  (error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return false;
    throw error;
  },
);

async function expectPictures(output: string, covers: string[]) {
  for (const [index, cover] of covers.entries()) {
    const { stdout } = await runCommand(
      "ffmpeg",
      ["-v", "error", "-i", output, "-map", `0:v:${index}`, "-c", "copy", "-f", "image2pipe", "-"],
      { encoding: "buffer", maxBuffer: 8 * 1024 * 1024 },
    );
    expect(stdout.equals(await readFile(cover))).toBe(true);
  }
}

test.skipIf(!hasFfmpeg)(
  "reports file progress and preserves covers that span Ogg pages",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "music-converter-test-"));
    try {
      const source = join(root, "flac");
      const destination = join(root, "opus");
      await mkdir(source);
      await writeFile(join(source, "lyrics.lrc"), "[00:00.00]Test\n");

      const front = join(root, "front.png");
      const back = join(root, "back.png");
      await runCommand("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=size=512x512,noise=alls=100:allf=u",
        "-frames:v",
        "1",
        front,
      ]);
      await runCommand("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=blue:size=64x64",
        "-frames:v",
        "1",
        back,
      ]);
      expect((await readFile(front)).length).toBeGreaterThan(128 * 1024);
      const multiCoverTrack = join(source, "track.flac");
      await runCommand("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=duration=2.5",
        "-i",
        front,
        "-i",
        back,
        "-map",
        "0:a",
        "-map",
        "1:v",
        "-map",
        "2:v",
        "-c:a",
        "flac",
        "-c:v",
        "copy",
        "-disposition:v",
        "attached_pic",
        "-metadata",
        "title=Artwork fixture",
        "-metadata:s:v:0",
        "comment=Cover (front)",
        "-metadata:s:v:1",
        "comment=Cover (back)",
        multiCoverTrack,
      ]);
      await runCommand("ffmpeg", [
        "-v",
        "error",
        "-i",
        multiCoverTrack,
        "-map",
        "0:a",
        "-map",
        "0:v:0",
        "-c",
        "copy",
        join(source, "single-cover.flac"),
      ]);

      const { stderr } = await runCommand(process.execPath, [
        fileURLToPath(new URL("./main.ts", import.meta.url)),
        source,
        destination,
      ]);
      expect(stderr).toMatch(/\[\d\/3\] Converting track\.flac/);
      expect(stderr).toMatch(/\[\d\/3\] Copying lyrics\.lrc/);
      expect(stderr).toContain("Done: 2 converted, 1 copied.");
      expect(await readFile(join(destination, "lyrics.lrc"), "utf8")).toBe("[00:00.00]Test\n");

      const output = join(destination, "track.opus");
      const singleCoverOutput = join(destination, "single-cover.opus");
      await expectPictures(output, [front, back]);
      await expectPictures(singleCoverOutput, [front]);
      const { stdout: metadata } = await runCommand("ffmpeg", [
        "-v",
        "error",
        "-i",
        singleCoverOutput,
        "-map_metadata",
        "0:s:a:0",
        "-f",
        "ffmetadata",
        "-",
      ]);
      expect(metadata).toContain("title=Artwork fixture");
      const { stdout: audio } = await runCommand(
        "ffmpeg",
        ["-v", "error", "-i", output, "-map", "0:a", "-f", "s16le", "-"],
        { encoding: "buffer" },
      );
      expect(audio.length).toBe(2.5 * 48_000 * 2);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  15_000,
);
