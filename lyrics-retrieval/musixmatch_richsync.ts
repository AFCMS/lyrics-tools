interface MusixmatchRichsyncLine {
  readonly ts: number; // start time (seconds)
  readonly te: number; // end time (seconds)
  readonly x?: string; // full line text
  readonly l?: ReadonlyArray<{
    readonly c: string;
    readonly o: number; // offset from line start (seconds)
  }>;
}

type MusixmatchRichsync = ReadonlyArray<MusixmatchRichsyncLine>;

export type { MusixmatchRichsync, MusixmatchRichsyncLine };
