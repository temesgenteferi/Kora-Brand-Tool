# KORA asset generator

Make KORA brand textures from any image, in the browser. Two styles from the chosen brand direction:

- **Pixel & grain**: the image averaged into blocks, a few tones, then broken into grain. Or flat tints, which also export as SVG.
- **Dither**: one-colour dots by Atkinson, Floyd–Steinberg, ordered or random dithering.

Each can carry the K symbol tile on top, in the brand colour pairs, at any of the format presets.

Images never leave your computer: everything runs in the page, and the heavy drawing runs in a Web Worker so the sliders stay smooth.

## Use it

- **Start from** a preset, or choose a source: your own image (drop, choose or paste) or the K symbol.
- Adjust the crop, softness and contrast, then the style.
- **Download PNG** at 1×, 2× or 3× (1440, 2880 or 4320 px wide), or **SVG** for flat tints.
- **Copy link** shares the exact settings. **Save settings** keeps them as a file. Your own image is never part of either.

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

All brand values live in [`src/brand/kora.json`](src/brand/kora.json): name, symbol path, colour pairs, formats and presets.
Copy it for another brand and point the import in `src/types.ts` at the new file.

## Code

| File | What it does |
|---|---|
| `src/render/core.ts` | The styles, the symbol tile, and the SVG export. Plain functions on a canvas |
| `src/render/worker.ts` | Runs the core off the main thread |
| `src/render/client.ts` | Talks to the worker, or runs the core on the page where workers can't draw |
| `src/main.ts` | The controls, preview, downloads and drag and drop |
| `src/state.ts` | Settings in the link and in local storage |
| `public/sw.js` | Offline support |

Stack: Vite, TypeScript, Canvas 2D and OffscreenCanvas. No UI framework, no server.
