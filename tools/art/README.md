# 3D pictures

The pictures in `apps/web/public/art` are drawn from the scenes in this folder. Every object is built in `scenes.js` from the shapes in `kit.js` (the kit is shared with SampBidx, so the Samp applications look like one family). The application loads only the finished WebP files, never a 3D library, so pages stay light.

```bash
cd tools/art
npm install --no-save three@0.170 playwright   # once
CHROME=/path/to/chrome node render.mjs          # all pictures; or: node render.mjs prop-projects hero-site
```

`SAMPLES=6` gives a quick draft. Each picture is drawn dozens of times with moved lights and averaged, which gives the soft shadows. `CHROME` is optional when Playwright has its own Chromium.
