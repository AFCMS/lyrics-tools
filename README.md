# Lyrics Tools

Preview synced lyrics alongside a local audio or video file. Files are read in the browser and are not uploaded.

```sh
pnpm install
pnpm dev
```

Open or drop a media file and a separate lyrics file. The player supports LRC, Enhanced LRC, and TTML. Press Play to preview them together, or select a lyric cue to jump directly to it. Enhanced LRC and timed TTML spans highlight as playback reaches them. Media codecs depend on the browser.

The lyric parsers are adapted with permission from [Oktomusic's lyrics package](https://github.com/oktomusic/oktomusic/tree/68eeee9e15619d8abed85d31660246d77d34e192/packages/lyrics).

Based on:

- Vite 8
- React 19
- Oxlint
- Oxfmt
- Vitest
- GitHub Actions
- TailwindCSS 4
- PNPM 12

Focus on:

- Security by default (supply chain, web security, etc.)
- Performance by default
- Latest technologies
- Easy VSCode configuration
- LLMs friendly
- Deterministic code style (Oxlint + Oxfmt)

## Cloudflare Deployment

Settings -> Build configuration

Deploy command:

```bash
pnpx wrangler deploy
```

Version command:

```bash
pnpx wrangler versions upload
```

Settings -> Variables and secrets

```properties
NODE_VERSION=26
PNPM_VERSION=12
```
