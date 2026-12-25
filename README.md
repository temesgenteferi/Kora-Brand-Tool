# KORA asset generator

Make KORA brand textures from any image, in the browser. Two styles from the chosen brand direction:

- **Pixel & grain**: the image averaged into blocks, a few tones, then broken into grain. Or flat tints, which also export as SVG.
- **Dither**: one-colour dots in four patterns: Atkinson, Floyd–Steinberg, ordered or random.

All in the brand colour pairs, light or dark, at any of the brand formats.

Switch **Output** to **Motion** and the still becomes the last frame of a motion:

- **Reveal**: large blocks (or dots) resolve step by step to the still. The K2 move, for case study reveals.
- **Live grain**: the finished image with grain re-scattering 12 times a second. Loops seamlessly, for backgrounds.

Images never leave your computer: everything runs in the page, and the heavy drawing runs in a Web Worker so the sliders stay smooth.

## Use it

- The left box is how it looks, the box under the preview is how it comes out.
- **Image**: your own (drop, choose or paste) or the K symbol, with zoom, contrast and softness. Drag the preview, or use the arrow keys, to move it; double-click to centre it.
- **Style**: Grain, Flat or Dither. **Colour**: on dark grounds, photos flip so they never print as negatives.
- **Output**: the format, and Still or Motion.
- **Copy image** puts the PNG on the clipboard, ready to paste into Figma or slides. **Download PNG** at 1×, 2× or 3× (1440, 2880 or 4320 px wide), or **SVG** for flat tints.
- In Motion, play or scrub the preview, then download **MP4** (slides, social), **WebM** (smaller, for the web) or **PNG frames** as a ZIP (After Effects, Premiere). Motion renders up to 2× (2880 px wide).
- **Copy link** shares the exact settings. Your own image is never part of it.

After one visit it also works offline, and it can be installed as an app from the browser.

## Run it locally

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # type check and build to dist/
npm run preview  # serve the built site
```

## Deploy

Pushing to `main` builds and publishes to GitHub Pages through `.github/workflows/deploy.yml`.
In the repository, set **Settings → Pages → Source** to **GitHub Actions** once.

## Change the brand

All brand values live in [`src/brand/kora.json`](src/brand/kora.json): name, symbol path, colour pairs and formats.
Copy it for another brand and point the import in `src/types.ts` at the new file.

## Code

| File | What it does |
|---|---|
| `src/render/core.ts` | The styles and the SVG export (plus an optional symbol tile, off in this tool). Plain functions on a canvas |
| `src/render/motion.ts` | What each moment of a motion looks like (block size, grain seed) |
| `src/render/export.ts` | MP4 and WebM through the browser's video encoder (Mediabunny), PNG frames as a ZIP (fflate) |
| `src/render/worker.ts` | Runs the core off the main thread |
| `src/render/client.ts` | Talks to the worker, or runs the core on the page where workers can't draw |
| `src/main.ts` | The controls, preview, downloads and drag and drop |
| `src/state.ts` | Settings in the link and in local storage |
| `public/sw.js` | Offline support |

Stack: Vite, TypeScript, Canvas 2D and OffscreenCanvas, WebCodecs for video. No UI framework, no server.
Video needs a browser with WebCodecs: Chrome, Edge, or Safari 26 and later.
