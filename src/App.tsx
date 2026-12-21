import { useRef, useState } from "react";

import { CueSheet } from "./CueSheet.tsx";
import { FilePicker } from "./FilePicker.tsx";
import { parseLrc } from "./lyrics/lrc.ts";
import type { LyricCue } from "./lyrics/model.ts";
import { parseTtml } from "./lyrics/ttml.ts";
import { Preview } from "./Preview.tsx";
import { usePlayback } from "./usePlayback.ts";

interface LyricsFile {
  name: string;
  cues: LyricCue[];
}

function App() {
  const playback = usePlayback();
  const [lyrics, setLyrics] = useState<LyricsFile | null>(null);
  const [lyricsError, setLyricsError] = useState("");
  const latestLyricsFile = useRef(0);

  async function loadLyrics(file: File) {
    const request = ++latestLyricsFile.current;
    setLyricsError("");
    try {
      const source = (await file.text()).trimStart();
      const isTtml = /\.(ttml|xml|dfxp)$/i.test(file.name) || source.startsWith("<");
      const cues = isTtml ? parseTtml(source) : parseLrc(source);
      if (request !== latestLyricsFile.current) return;
      if (!cues.length) {
        setLyricsError("No timed lyrics found. Choose an LRC, Enhanced LRC, or TTML file.");
        return;
      }
      setLyrics({ name: file.name, cues });
    } catch {
      if (request === latestLyricsFile.current) {
        setLyricsError("Couldn’t read this lyrics file. Check its format and try again.");
      }
    }
  }

  const clock = playback.time * 1000;
  const activeCues = playback.duration
    ? (lyrics?.cues.filter((cue) => clock >= cue.start && clock < cue.end) ?? [])
    : [];

  return (
    <>
      <header className="top-bar">
        <div className="shell top-bar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            Lyrics Tools
          </div>
          <span className="file-privacy">Files stay on your device</span>
        </div>
      </header>
      <main className="shell workspace">
        <div className="intro">
          <h1>Lyrics preview</h1>
          <p>Play an audio or video file with synchronized lyrics.</p>
        </div>
        <div className="sources">
          <FilePicker
            kind="media"
            accept="audio/*,video/*,.aac,.flac,.m4a,.m4v,.mkv,.mov,.mp3,.mp4,.oga,.ogv,.opus,.wav,.webm"
            hint="Audio or video"
            name={playback.source?.file.name}
            error={playback.error}
            onFile={playback.load}
          />
          <FilePicker
            kind="lyrics"
            accept=".lrc,.elrc,.ttml,.dfxp,.xml"
            hint="LRC, Enhanced LRC, or TTML"
            name={lyrics?.name}
            error={lyricsError}
            onFile={(file) => void loadLyrics(file)}
          />
        </div>
        <div className="workspace-grid">
          <Preview playback={playback} activeCues={activeCues} hasLyrics={lyrics !== null} />
          <CueSheet
            cues={lyrics?.cues}
            activeCues={activeCues}
            seekable={playback.duration > 0}
            onSeek={playback.seek}
          />
        </div>
      </main>
    </>
  );
}

export default App;
