import { useEffect, useRef } from "react";

import type { LyricCue } from "./lyrics/model.ts";
import { formatClock } from "./usePlayback.ts";

interface CueSheetProps {
  cues?: LyricCue[];
  activeCues: LyricCue[];
  seekable: boolean;
  onSeek: (seconds: number) => void;
}

export function CueSheet({ cues, activeCues, seekable, onSeek }: CueSheetProps) {
  const list = useRef<HTMLOListElement>(null);
  const leadCue = activeCues[0];

  useEffect(() => {
    const scroller = list.current;
    if (!scroller || !leadCue) return;
    const active = scroller.querySelector('[aria-current="true"]');
    if (!active) return;
    const row = active.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    if (row.top < viewport.top || row.bottom > viewport.bottom) {
      scroller.scrollTop += row.top - viewport.top - (viewport.height - row.height) / 2;
    }
  }, [leadCue]);

  return (
    <section className="cue-sheet" aria-labelledby="cue-title">
      <div className="section-heading">
        <h2 id="cue-title">Lyric cues</h2>
        {cues && (
          <span className="cue-count">
            {cues.length} {cues.length === 1 ? "line" : "lines"}
          </span>
        )}
      </div>
      <div className="cue-card">
        {cues ? (
          // Safari drops the list semantics when the markers are hidden.
          // oxlint-disable-next-line jsx-a11y/no-redundant-roles
          <ol className="cue-list" ref={list} role="list">
            {cues.map((cue, index) => (
              <li key={index}>
                <button
                  type="button"
                  className="cue-row"
                  aria-current={activeCues.includes(cue) || undefined}
                  disabled={!seekable}
                  onClick={() => onSeek(cue.start / 1000)}
                >
                  <span className="cue-time">{formatClock(cue.start / 1000, true)}</span>
                  <span className="cue-text">{cue.text}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <div className="cue-empty">
            <span className="empty-icon" aria-hidden="true">
              <span className="sheet-icon" />
            </span>
            <h3>No lyrics loaded</h3>
            <p>Open a timed lyrics file to see its lines here.</p>
          </div>
        )}
        <div className="cue-footer">Select a lyric line to jump to its timestamp.</div>
      </div>
    </section>
  );
}
