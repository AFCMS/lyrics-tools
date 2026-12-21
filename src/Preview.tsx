import type { CSSProperties, SyntheticEvent } from "react";

import type { LyricCue } from "./lyrics/model.ts";
import { formatClock } from "./usePlayback.ts";
import type { usePlayback } from "./usePlayback.ts";

const waveform = [
  8, 12, 16, 11, 24, 34, 18, 30, 50, 37, 62, 42, 30, 55, 87, 72, 48, 77, 100, 63, 35, 54, 72, 44,
  66, 94, 68, 51, 79, 58, 34, 49, 65, 36, 25, 47, 34, 17, 26, 19, 12, 16, 8,
];

interface PreviewProps {
  playback: ReturnType<typeof usePlayback>;
  activeCues: LyricCue[];
  hasLyrics: boolean;
}

export function Preview({ playback, activeCues, hasLyrics }: PreviewProps) {
  const { source, hasVideo, time, duration, playing, speed, muted, error } = playback;
  const mediaProps = {
    src: source?.url,
    preload: "metadata",
    ref: playback.bindElement,
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) =>
      playback.ready(event.currentTarget),
    onDurationChange: (event: SyntheticEvent<HTMLMediaElement>) =>
      playback.readDuration(event.currentTarget),
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) =>
      playback.syncTime(event.currentTarget),
    onSeeking: (event: SyntheticEvent<HTMLMediaElement>) => playback.syncTime(event.currentTarget),
    onSeeked: (event: SyntheticEvent<HTMLMediaElement>) => playback.syncTime(event.currentTarget),
    onPlay: (event: SyntheticEvent<HTMLMediaElement>) => playback.syncTime(event.currentTarget),
    onPause: (event: SyntheticEvent<HTMLMediaElement>) => playback.syncTime(event.currentTarget),
    onEnded: (event: SyntheticEvent<HTMLMediaElement>) => playback.syncTime(event.currentTarget),
    onError: playback.fail,
  } as const;
  const canPlay = duration > 0;
  const showEmpty = activeCues.length === 0;
  const progress = duration ? (time / duration) * 100 : 0;

  return (
    <section className="preview" aria-labelledby="preview-title">
      <div className="section-heading">
        <h2 id="preview-title">Preview</h2>
        <span className="playback-state" data-playing={playing}>
          {playing ? "Playing" : canPlay ? "Paused" : source && !error ? "Loading" : "No media"}
        </span>
      </div>
      <div className="preview-card">
        <div className="stage" data-video={hasVideo}>
          {source &&
            (source.audio ? (
              // Synchronized lyrics are displayed on the stage below.
              // oxlint-disable-next-line jsx-a11y/media-has-caption
              <audio key={source.url} {...mediaProps} />
            ) : (
              // The preview below renders the synchronized text from the separate lyric file.
              // oxlint-disable-next-line jsx-a11y/media-has-caption
              <video
                key={source.url}
                {...mediaProps}
                width="960"
                height="540"
                playsInline
                hidden={!hasVideo}
              />
            ))}
          {!hasVideo && (
            <div className="stage-art" aria-hidden="true">
              <div className="waveform" data-background={!showEmpty}>
                {waveform.map((height, index) => (
                  <i key={index} style={{ "--height": `${height}%` } as CSSProperties} />
                ))}
              </div>
            </div>
          )}
          {showEmpty && !hasVideo && (
            <div className="stage-message">
              {!source || (error && !canPlay) ? (
                <>
                  <h3>No media to preview</h3>
                  <p>Open or drop an audio or video file above.</p>
                </>
              ) : canPlay && !hasLyrics ? (
                <>
                  <h3>Ready to play</h3>
                  <p>Add a lyrics file to preview it in sync.</p>
                </>
              ) : canPlay ? (
                <p>No lyrics at this timestamp.</p>
              ) : (
                <p>Loading media…</p>
              )}
            </div>
          )}
          {!showEmpty && (
            <div className="caption">
              {activeCues.map((cue, index) => (
                <p key={index}>
                  {cue.tokens.length
                    ? cue.tokens.map((token, tokenIndex) => (
                        <span key={tokenIndex} data-sung={time * 1000 >= cue.start + token.offset}>
                          {token.text}
                        </span>
                      ))
                    : cue.text}
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="transport">
          <div className="scrubber">
            <span>{formatClock(time)}</span>
            <input
              type="range"
              aria-label="Playback position"
              aria-valuetext={`${formatClock(time, true)} of ${formatClock(duration)}`}
              min={0}
              max={duration || 1}
              step="any"
              value={Math.min(time, duration)}
              style={{ "--progress": `${progress}%` } as CSSProperties}
              disabled={!canPlay}
              onChange={(event) => playback.seek(event.currentTarget.valueAsNumber)}
            />
            <span>{formatClock(duration)}</span>
          </div>
          <div className="transport-controls">
            <div className="speed-control">
              <select
                aria-label="Playback speed"
                value={speed}
                disabled={!canPlay}
                onChange={(event) => playback.changeSpeed(Number(event.currentTarget.value))}
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </div>
            <div className="skip-controls">
              <button
                type="button"
                aria-label="Back 5 seconds"
                disabled={!canPlay}
                onClick={() => playback.seek(time - 5)}
              >
                −5s
              </button>
              <button
                className="play-button"
                type="button"
                aria-label={playing ? "Pause" : "Play"}
                disabled={!canPlay}
                onClick={() => void playback.togglePlayback()}
              >
                <span aria-hidden="true" className={playing ? "pause-icon" : "play-icon"} />
              </button>
              <button
                type="button"
                aria-label="Forward 5 seconds"
                disabled={!canPlay}
                onClick={() => playback.seek(time + 5)}
              >
                +5s
              </button>
            </div>
            <button
              type="button"
              className="mute-button"
              disabled={!canPlay}
              onClick={playback.toggleMuted}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
