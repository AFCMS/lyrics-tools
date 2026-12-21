// Adapted from packages/lyrics/src/ttml/time.ts in Oktomusic.
export interface TimingRates {
  frames: number;
  subframes: number;
  ticks: number;
}

export function parseTtmlTime(value: string | null, rates: TimingRates): number | undefined {
  const time = value?.trim().replace(",", ".");
  if (!time) return undefined;

  const offset = /^(\d+(?:\.\d+)?)(ms|s|m|h|f|t)?$/i.exec(time);
  if (offset) {
    const units = {
      ms: 1,
      s: 1000,
      m: 60_000,
      h: 3_600_000,
      f: 1000 / rates.frames,
      t: 1000 / rates.ticks,
    };
    const unit = (offset[2]?.toLowerCase() ?? "s") as keyof typeof units;
    return Number(offset[1]) * units[unit];
  }

  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{2}(?:\.\d+)?)(?::(\d{2})(?:\.(\d+))?)?$/.exec(time);
  if (!clock) return undefined;
  const [, hours = "0", minutes, seconds, frames = "0", subframes = "0"] = clock;
  return (
    Number(hours) * 3_600_000 +
    Number(minutes) * 60_000 +
    Number(seconds) * 1000 +
    ((Number(frames) + Number(subframes) / rates.subframes) * 1000) / rates.frames
  );
}
