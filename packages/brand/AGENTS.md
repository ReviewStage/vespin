# `@repo/brand`

The product's brand: the design sources, the generators that cut every
committed copy from them, and what those copies are.

- `assets/` holds the SVG and PNG sources and the cut artwork: icon, mark,
  logo, wordmark, avatar, banner, DMG background, social card, download
  button. `README.md` is the asset sheet.
- `scripts/` holds the two generators (`pnpm --filter @repo/brand generate`),
  the brand's color table both read (`brand-palette.mjs`), Geist's colors
  that table's roles name a step of (`geist.mjs`), and the DMG window layout
  the desktop's packaging reads.
- `src/` holds geometry and the generated mark art, brand palette, motion
  tokens, provider-mark paths, Lucide symbol templates, and a task's status
  and priority marks with their symbol templates the apps draw from; the templates are
  outlined by `scripts/lucide-symbols.mjs`, Lucide's from the `lucide-react`
  `@repo/ui` resolves and the status and priority marks from `scripts/task-status-marks.mjs`,
  which `@repo/ui`'s `TaskStatusMark` and `TaskPriorityMark` draw as SVG too.
  Every Lucide glyph's template is outlined only when the iOS app's catalog
  is written (`scripts/every-lucide-symbol.mjs`), never committed; only their
  names are.
  Each file type's icon and the rules naming a file's type are read from the
  window's file tree, `@pierre/trees` (`scripts/file-type-icons.mjs`), and
  each type's ink is `brand-palette.mjs`' `FILE_TYPE_INK`, which the panel's
  file type icon reads too.

Regenerate the generated files (under `src/generated/`, `assets/`, and
`@repo/ui`'s `src/tokens/geist.css`, `brand.css`, `identity.css`, `file-icon.css`, and
`motion-tokens.css`,
and `@repo/ui-native`'s `src/tokens/brand-colors.ts`, `identity-hues.ts`,
`lucide-symbols.ts`, `every-lucide-symbol.ts`, `file-icon-inks.ts`, `file-type-icons.ts`, and `task-status-symbols.ts`)
from the sources rather than hand-editing; `pnpm --filter @repo/brand check`
reports drift when run by hand, and `scripts/repository-checks.sh` runs the
surface generator's half of it.

This package draws nothing itself. `@repo/ui` is the shared React layer
that traces the generated artwork into the window (`ProductMark`), so the mark
and the glyphs have one implementation.
