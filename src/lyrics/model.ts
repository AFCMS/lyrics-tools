// Based on the Oktomusic lyrics model. All times are in milliseconds.
export interface LyricToken {
  text: string;
  offset: number;
}

export interface LyricCue {
  start: number;
  end: number;
  text: string;
  tokens: LyricToken[];
}
