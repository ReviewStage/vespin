# `@repo/brand`

Everything the brand draws is generated from three files:
`scripts/keel-mark.mjs` (the mark), `scripts/generate-brand-assets.mjs` (the
wordmark, the layouts), and `scripts/brand-palette.mjs` (the colors).
Space, radius, and type for the web and iOS come from
`scripts/scale-tokens.mjs`. Change those, never an SVG or a generated file,
then run:

```sh
pnpm --filter @repo/brand generate          # the SVGs and generated modules
packages/brand/scripts/rasterize.sh         # the PNGs; needs rsvg-convert and ImageMagick
```

- The mark is static. It carries no motion.
- Under 32 pixels the mark takes its small cut, whose channel is wider.
- `SELECTION_FILL` is the light theme's darker accent in both themes: white reads
  on the dark theme's accent at only about 2:1.
- App Store Connect refuses an icon with an alpha channel, so
  `icon/icon-ios-1024.png` is opaque.

| Where it goes | File under `assets/` |
| --- | --- |
| A profile photo | `avatar/`, at 400 for X and LinkedIn |
| LinkedIn profile, X header, LinkedIn page, Bookface card, slide | `banner/`, at 4x1, 3x1, 6x1, 9x2, 16x9 |
| A partner's one-color icon | `mark/mark-monochrome.svg` |
| A header, doc, or deck | `logo/` |
| A link preview | `social/og-card.svg` |
