import { useEffect, useRef, useState } from "react";

interface MediaSource {
  file: File;
  url: string;
  audio: boolean;
}

const audioExtension = /\.(aac|aif|aiff|flac|m4a|mp3|oga|opus|wav|weba)$/i;

export function formatClock(seconds: number, precision = false) {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const whole = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(whole / 60) % 60;
  const hours = Math.floor(whole / 3600);
  const clock = `${String(minutes).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
  const fraction = String(Math.floor((milliseconds % 1000) / 10)).padStart(2, "0");
  return `${hours ? `${hours}:` : ""}${clock}${precision ? `.${fraction}` : ""}`;
}

export function usePlayback() {
  const element = useRef<HTMLMediaElement | null>(null);
  const objectUrl = useRef<string | null>(null);
  const [source, setSource] = useState<MediaSource | null>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hasVideo, setHasVideo] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");

  function bindElement(media: HTMLMediaElement | null) {
    element.current = media;
  }

  useEffect(() => {
    return () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    };
  }, []);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    function tick() {
      const media = element.current;
      if (!media || media.paused) return;
      setTime(media.currentTime);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, source]);

  function load(file: File) {
    const url = URL.createObjectURL(file);
    element.current?.pause();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = url;
    setTime(0);
    setDuration(0);
    setPlaying(false);
    setHasVideo(false);
    setError("");
    setSource({
      file,
      url,
      audio: file.type.startsWith("audio/") || audioExtension.test(file.name),
    });
  }

  function readDuration(media: HTMLMediaElement) {
    setDuration(Number.isFinite(media.duration) ? media.duration : 0);
  }

  function ready(media: HTMLMediaElement) {
    media.playbackRate = speed;
    media.muted = muted;
    setHasVideo(media instanceof HTMLVideoElement && media.videoWidth > 0);
    readDuration(media);
  }

  function seek(target: number) {
    const media = element.current;
    if (!media || !duration) return;
    media.currentTime = Math.max(0, Math.min(target, duration));
    setTime(media.currentTime);
  }

  function syncTime(media: HTMLMediaElement) {
    setTime(media.currentTime);
    setPlaying(!media.paused && !media.ended);
  }

  async function togglePlayback() {
    const media = element.current;
    if (!media) return;
    if (!media.paused) {
      media.pause();
      return;
    }
    try {
      setError("");
      await media.play();
    } catch (reason) {
      if (
        media === element.current &&
        !(reason instanceof DOMException && reason.name === "AbortError")
      ) {
        setError("Playback could not start. Try opening the file again.");
      }
    }
  }

  function changeSpeed(value: number) {
    if (element.current) element.current.playbackRate = value;
    setSpeed(value);
  }

  function toggleMuted() {
    if (element.current) element.current.muted = !muted;
    setMuted(!muted);
  }

  function fail() {
    setPlaying(false);
    setDuration(0);
    setTime(0);
    setHasVideo(false);
    setError(
      "This media file can’t be played. Try a file your browser supports, such as MP3 or MP4.",
    );
  }

  return {
    bindElement,
    source,
    time,
    duration,
    playing,
    hasVideo,
    speed,
    muted,
    error,
    load,
    readDuration,
    ready,
    seek,
    syncTime,
    togglePlayback,
    changeSpeed,
    toggleMuted,
    fail,
  };
}
