# Map fixture

One OpenStreetMap vector tile with its style, glyphs and sprites, so Storybook and the visual and
browser tests never call OpenFreeMap, and neither do the dev servers and Playwright with
`MAP_STYLE=fixture` (as CI sets it). A release build never contains it.

Made by `scripts/make-map-fixture.ts` on 2026-12-01 from the OpenFreeMap style "liberty"
(`source.json` names the style, the tile template and the glyph ranges). Do not edit the files by
hand.

## Area

One zoom 14 tile over Houten (`MAP_FIXTURE_TILE` in `src/components/map/base-map.ts`). The views of
stories stay at zoom 14 or more inside `MAP_FIXTURE_BOUNDS`. The source has `minzoom` and `maxzoom`
14, so MapLibre overzooms this tile and never asks for another one.

## Attribution and licences

- Map data © OpenStreetMap contributors, available under the Open Database License:
  <https://www.openstreetmap.org/copyright>.
- Tiles in the OpenMapTiles schema, served by OpenFreeMap.
- Style: OSM Liberty, which OpenFreeMap's style repository
  (<https://github.com/hyperknot/openfreemap-styles>) states as a fork of OSM Bright: code under
  BSD 3-Clause, design under CC BY 4.0. The repository itself is under the MIT License.
- Sprites: the Maki icon set, CC0 1.0 Universal, as that repository's `LICENSE.md` states.
- Glyphs: Noto Sans, SIL Open Font License, Version 1.1.

## Remaking it

```sh
node scripts/make-map-fixture.ts
pnpm screenshots:update
```

Then review the images and commit. A changed `OPENFREEMAP_STYLE_URL`, or a label that needs another
glyph range, means remaking it.
