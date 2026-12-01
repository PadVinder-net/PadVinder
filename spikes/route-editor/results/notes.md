# Notes

- No person drew by hand in this run: every result comes from `scripts/check-editor.ts`, which moves
  and clicks the real mouse in Chromium (headless, 1100×750, zoom 16, each click centered).
- The script moves the mouse before every click, so both editors computed their preview leg on each
  move; no console error came from it. How the preview feels to a person is not judged here.
- The snap mode's straight legs do not behave as its README suggests: a click far from the network
  still routes to the nearest network coordinate (196.8 m away in `straight-leg`). Its source falls
  back to a straight leg only when that nearest coordinate lies within `pointerDistance` of the
  previous point.
- MapLibre 6 needs `setWorkerUrl` under Vite's dev server (`src/main.tsx`), and Node's `fetch`
  refuses port 4190 ("bad port"), so the spike runs on 4195.
- The S box holds a cemetery, the N348 and part of a neighborhood: enough for dead ends, an
  unconnected path and a 200 m gap without streets.
