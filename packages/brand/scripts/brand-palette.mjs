// brand-palette.mjs -- the brand's colors, the one table both generators read.
//
// generate-surface-shared.mjs writes these onto @repo/ui's roles (brand.css)
// and as plain values (BRAND_PALETTE); generate-brand-assets.mjs draws the
// icons, the cards, and the buttons in them.

// The brand's colors: every --ui-color-* role a change of brand changes,
// in the light theme and the dark, for the desktop and the site alike. The
// roles a brand leaves alone (the fills and edges drawn as alphas of the ink,
// shadows, the chart hues, find's yellows) stay in @repo/ui's palettes.css,
// but for the identity hues below and the strong fill (`FILL_STRONG`, the
// member's own message), which the iOS app draws too. Each entry is one brand; `BRAND` names the one the product
// wears, so a rebrand is a new entry and that one name, and a second theme
// is a second entry the generator writes under a selector of its own.
//
// Copper: warm graphite neutrals and one copper accent at 60 degrees of
// OKLCH hue, held there in the dark rather than lightened toward peach. Every
// ink holds its contrast pair on the grounds it is drawn on, which
// @repo/ui's brand-contrast.test.ts asserts.
//
// Note that there is one copper, and it means you: the brand, what you can
// act on, and what waits on you (attention) are the same ink, so attention
// names the accent's values rather than a second copper a step away. Work
// under way is the one status that would otherwise share it, so it is a blue
// of its own at 250 degrees, at the other status inks' lightness, and a
// running agent reads apart from one that needs you.
import { GEIST_BLACK, GEIST_WHITE, geistTheme } from "./geist.mjs";

const COPPER = {
  LIGHT: { FILL: "#a7611b", INK: "#8e5323" },
  DARK: { FILL: "#cf7b26", INK: "#f19a4b" },
};

// The product's avatar as GitHub shows the App's bot, cut as
// assets/avatar/avatar-dark.svg: copper on the night tile. It is a picture
// of something else's, so it is the same in either theme, and the window
// draws it from these where it shows how a commit reads on GitHub.
const AVATAR = { TILE: "#171412", INK: COPPER.DARK.FILL };

// Geist (geist.mjs): every role names a step of Geist's, its grays and
// backgrounds for the grounds and the words and its amber-900 for the one
// accent: a burnt orange in the light theme and an orange in the dark. Each
// role takes the step Geist names for it: background-100 the ground and
// background-200 the frame and the wells, gray-100 to 300 a control's rest,
// hover, and press, gray-400 and 500 its edges (gray-300 a chip's in the
// dark, as soft as a card's border there), gray-900 the secondary
// words and gray-1000 the primary. A status ink is its scale's 900, Geist's
// accessible text step. Attention shares the accent, as copper's did, and so
// does a start, which copper drew in a yellow Geist has no scale for; work
// under way is Geist's blue, as it was copper's.
//
// A card (the surface) is the ground's own background-100 in the light
// theme, standing off it by Geist's card shadow, and gray-100 in the dark,
// where a shadow falls black on black, so it stands off the ground by its
// fill.
//
// Note that words on the dark fill are the light theme's gray-1000, since
// white reads on that orange at under 2:1, and attention's fill and its
// words are the accent's, so one orange means the same in every place it is
// drawn. The one fill a theme's words can't be chosen for is a selection the
// system draws, an iPad sidebar's selected row, whose words the system draws
// white: its fill (SELECTION_FILL) is the light theme's burnt orange in both
// themes, as copper's attention fill was the light copper.
const GEIST_LIGHT = geistTheme("LIGHT");
const GEIST_DARK = geistTheme("DARK");

const BRAND_PALETTES = {
  COPPER: {
    LIGHT: {
      GROUND: "#fffcfa",
      SURFACE: "#ffffff",
      OVERLAY: "#ffffff",
      SIDEBAR: "#f5f2f0",
      SIDEBAR_INK: "#575553",
      WELL: "#f9f6f4",
      CODE_GROUND: "#ffffff",
      CHIP: "#ffffff",
      CHIP_HOVER: "#f8f5f3",
      CHIP_SELECTED: "#f0edeb",
      CHIP_EDGE: "#e1dedc",
      CHIP_EDGE_STRONG: "#b1aeac",
      FILL_STRONG: "#0000000f",
      INK: "#080706",
      TEXT: "#171614",
      TEXT_BODY: "#282624",
      TEXT_MUTED: "#64615f",
      ACTION_FILL: "#64615f",
      ACCENT: COPPER.LIGHT.FILL,
      ON_ACCENT: "#ffffff",
      ON_ACCENT_MUTED: "#ffffff",
      ACCENT_TEXT: COPPER.LIGHT.INK,
      FOCUS_RING: COPPER.LIGHT.FILL,
      SWITCH_ON: COPPER.LIGHT.FILL,
      DANGER: "#e23242",
      DANGER_TEXT: "#b42e36",
      DANGER_FILL: "#db3643",
      ATTENTION: COPPER.LIGHT.INK,
      ATTENTION_FILL: COPPER.LIGHT.FILL,
      SELECTION_FILL: COPPER.LIGHT.FILL,
      WORKING: "#1666aa",
      STARTING: "#8a6a00",
      COMPLETE: "#067040",
      MERGED: "#744caf",
      AVATAR_TILE: AVATAR.TILE,
      AVATAR_INK: AVATAR.INK,
    },
    DARK: {
      GROUND: "#0f0d0b",
      SURFACE: "#120f0d",
      OVERLAY: "#171412",
      SIDEBAR: "#060504",
      SIDEBAR_INK: "#a5a19e",
      WELL: "#090706",
      CODE_GROUND: "#090706",
      CHIP: "#181513",
      CHIP_HOVER: "#1f1c1a",
      CHIP_SELECTED: "#262321",
      CHIP_EDGE: "#221f1d",
      CHIP_EDGE_STRONG: "#383532",
      FILL_STRONG: "#ffffff17",
      INK: "#fffdfc",
      TEXT: "#f4f1ef",
      TEXT_BODY: "#e0dddb",
      TEXT_MUTED: "#96918d",
      ACTION_FILL: "#4a4744",
      ACCENT: COPPER.DARK.FILL,
      ON_ACCENT: "#120f0d",
      ON_ACCENT_MUTED: "#120f0d",
      ACCENT_TEXT: COPPER.DARK.INK,
      FOCUS_RING: COPPER.DARK.FILL,
      SWITCH_ON: COPPER.DARK.FILL,
      DANGER: "#fb817f",
      DANGER_TEXT: "#fe908d",
      DANGER_FILL: "#db3643",
      ATTENTION: COPPER.DARK.INK,
      // White words sit on attention's fill in either theme, and the dark
      // accent is too light to hold them, so the fill is the light one.
      ATTENTION_FILL: COPPER.LIGHT.FILL,
      // The system draws a selected row's words white on its selection, so the
      // selection's fill is the light one too, as attention's is.
      SELECTION_FILL: COPPER.LIGHT.FILL,
      WORKING: "#76bafe",
      STARTING: "#f2c94c",
      COMPLETE: "#56d089",
      MERGED: "#c29fff",
      AVATAR_TILE: AVATAR.TILE,
      AVATAR_INK: AVATAR.INK,
    },
  },
  GEIST: {
    LIGHT: {
      GROUND: GEIST_LIGHT.BACKGROUND[100],
      SURFACE: GEIST_LIGHT.BACKGROUND[100],
      OVERLAY: GEIST_LIGHT.BACKGROUND[100],
      SIDEBAR: GEIST_LIGHT.BACKGROUND[200],
      SIDEBAR_INK: GEIST_LIGHT.GRAY[900],
      WELL: GEIST_LIGHT.BACKGROUND[200],
      CODE_GROUND: GEIST_LIGHT.BACKGROUND[200],
      CHIP: GEIST_LIGHT.BACKGROUND[100],
      CHIP_HOVER: GEIST_LIGHT.GRAY[100],
      CHIP_SELECTED: GEIST_LIGHT.GRAY[200],
      CHIP_EDGE: GEIST_LIGHT.GRAY[400],
      CHIP_EDGE_STRONG: GEIST_LIGHT.GRAY[500],
      FILL_STRONG: GEIST_LIGHT.GRAY_ALPHA[200],
      INK: GEIST_BLACK,
      TEXT: GEIST_LIGHT.GRAY[1000],
      TEXT_BODY: GEIST_LIGHT.GRAY[1000],
      TEXT_MUTED: GEIST_LIGHT.GRAY[900],
      ACTION_FILL: GEIST_LIGHT.GRAY[900],
      ACCENT: GEIST_LIGHT.AMBER[900],
      ON_ACCENT: GEIST_WHITE,
      ON_ACCENT_MUTED: GEIST_WHITE,
      ACCENT_TEXT: GEIST_LIGHT.AMBER[900],
      FOCUS_RING: GEIST_LIGHT.AMBER[900],
      SWITCH_ON: GEIST_LIGHT.AMBER[900],
      DANGER: GEIST_LIGHT.RED[900],
      DANGER_TEXT: GEIST_LIGHT.RED[900],
      DANGER_FILL: GEIST_LIGHT.RED[900],
      ATTENTION: GEIST_LIGHT.AMBER[900],
      ATTENTION_FILL: GEIST_LIGHT.AMBER[900],
      SELECTION_FILL: GEIST_LIGHT.AMBER[900],
      WORKING: GEIST_LIGHT.BLUE[900],
      STARTING: GEIST_LIGHT.AMBER[900],
      COMPLETE: GEIST_LIGHT.GREEN[900],
      MERGED: GEIST_LIGHT.PURPLE[900],
      AVATAR_TILE: AVATAR.TILE,
      AVATAR_INK: AVATAR.INK,
    },
    DARK: {
      GROUND: GEIST_DARK.BACKGROUND[100],
      SURFACE: GEIST_DARK.GRAY[100],
      OVERLAY: GEIST_DARK.GRAY[100],
      SIDEBAR: GEIST_DARK.BACKGROUND[200],
      SIDEBAR_INK: GEIST_DARK.GRAY[900],
      WELL: GEIST_DARK.BACKGROUND[200],
      CODE_GROUND: GEIST_DARK.BACKGROUND[200],
      CHIP: GEIST_DARK.GRAY[100],
      CHIP_HOVER: GEIST_DARK.GRAY[200],
      CHIP_SELECTED: GEIST_DARK.GRAY[300],
      CHIP_EDGE: GEIST_DARK.GRAY[300],
      CHIP_EDGE_STRONG: GEIST_DARK.GRAY[500],
      FILL_STRONG: GEIST_DARK.GRAY_ALPHA[200],
      INK: GEIST_WHITE,
      TEXT: GEIST_DARK.GRAY[1000],
      TEXT_BODY: GEIST_DARK.GRAY[1000],
      TEXT_MUTED: GEIST_DARK.GRAY[900],
      ACTION_FILL: GEIST_DARK.GRAY[500],
      ACCENT: GEIST_DARK.AMBER[900],
      ON_ACCENT: GEIST_LIGHT.GRAY[1000],
      ON_ACCENT_MUTED: GEIST_LIGHT.GRAY[1000],
      ACCENT_TEXT: GEIST_DARK.AMBER[900],
      FOCUS_RING: GEIST_DARK.AMBER[900],
      SWITCH_ON: GEIST_DARK.AMBER[900],
      DANGER: GEIST_DARK.RED[900],
      DANGER_TEXT: GEIST_DARK.RED[900],
      DANGER_FILL: GEIST_DARK.RED[800],
      ATTENTION: GEIST_DARK.AMBER[900],
      ATTENTION_FILL: GEIST_DARK.AMBER[900],
      // The system draws a selected row's words white on its selection, which
      // reads on the dark orange at about 2:1, so the selection's fill is the
      // light theme's burnt orange, where white reads at about 5.6:1.
      SELECTION_FILL: GEIST_LIGHT.AMBER[900],
      WORKING: GEIST_DARK.BLUE[900],
      STARTING: GEIST_DARK.AMBER[900],
      COMPLETE: GEIST_DARK.GREEN[900],
      MERGED: GEIST_DARK.PURPLE[900],
      AVATAR_TILE: AVATAR.TILE,
      AVATAR_INK: AVATAR.INK,
    },
  },
};

// The brand the window, the site, and the iOS app wear.
export const BRAND = BRAND_PALETTES.GEIST;

// The brand the cut artwork wears: the icon, the mark, the cards, and the
// DMG's ground, which generate-brand-assets.mjs draws. Note that it stays
// copper while Geist is tried on the surfaces, so the trial redraws no
// committed artwork.
export const ARTWORK_BRAND = BRAND_PALETTES.COPPER;

// A person's disc and a workspace's tile: six muted hues read off an id
// (@repo/features/workspace-tile's identityHue, from 1), each holding its
// white letter at AA on either ground. None is copper, so no one's disc reads
// as attention's beside a row. No brand changes them, but the window
// (identity.css) and the iOS app (identity-hues.ts) both draw them, so they
// are written from here rather than kept twice.
export const IDENTITY = {
  LIGHT: ["#4a5fc0", "#23766f", "#237293", "#a8435f", "#6a4fbd", "#3f7434"],
  DARK: ["#4f63b8", "#2b7f78", "#2a7899", "#a24a63", "#6c55b3", "#477a3a"],
  // The letter's ink on every hue.
  ON: "#ffffff",
};

// A Manager's face (@repo/ui's ManagerFace): the soft fills a React Kawaii
// character's body, or an emoji's disc, is drawn in, one to each of
// @repo/features/manager-face's MANAGER_FACE_COLOR. Each wears a section
// icon's hue (FILE_ICON's ink of the same word) soft enough to hold the
// character's near-black features: most were mixed from that ink toward white
// as color-mix(in oklab, <ink> 58%, white) mixes it, before yellow's, teal's,
// and orange's inks were darkened for contrast, and are kept, since a face
// needs no contrast of its own and wears a hairline in the light (manager-face.css).
// Pink's light fill leans to rose (oklch hue 350), not the ink's 8, so it no
// longer reads as red's beside it. Peach, no longer offered, takes orange's
// fills. Each is its light fill, then its dark.
export const MANAGER_FACE = {
  YELLOW: ["#e7ce8d", "#ffe7a5"],
  GREEN: ["#8ac893", "#a7e3ad"],
  BLUE: ["#86b9e9", "#aad3ff"],
  PINK: ["#e88eb9", "#ffabbc"],
  PURPLE: ["#ce8fdc", "#e9abf5"],
  PEACH: ["#eab08a", "#ffcba3"],
  RED: ["#f08f89", "#ffaba3"],
  ORANGE: ["#eab08a", "#ffcba3"],
  TEAL: ["#8ecbd0", "#ace5ea"],
  GRAY: ["#b6b6ba", "#cfcfd1"],
};

// A file's type icon in the file tree's own palette (`@pierre/trees`), which
// its shadow root keeps to itself, said again for a file drawn outside the
// tree, and the colors a sidebar section's glyph may wear (the panel's
// section icon picker). The window (file-icon.css) and the iOS app
// (file-icon-inks.ts) both draw them, so they are written from here rather
// than kept twice. Each is its light ink, then its dark. A section's colors'
// light inks (@repo/features/task-section-wire's TASK_SECTION_ICON_COLOR) hold
// WCAG 1.4.11's 3:1 on white and on iOS's grouped ground, #f2f2f7.
export const FILE_ICON = {
  GRAY: ["#84848a", "#adadb1"],
  RED: ["#d52c36", "#ff6762"],
  VERMILION: ["#ff8c5b", "#d5512f"],
  ORANGE: ["#d07427", "#ffa359"],
  YELLOW: ["#aa870d", "#ffd452"],
  GREEN: ["#199f43", "#5ecc71"],
  TEAL: ["#169aa4", "#64d1db"],
  CYAN: ["#1ca1c7", "#68cdf2"],
  BLUE: ["#1a85d4", "#69b1ff"],
  INDIGO: ["#693acf", "#9d6afb"],
  PURPLE: ["#a631be", "#d568ea"],
  PINK: ["#d32a61", "#ff678d"],
  MAUVE: ["#594c5b", "#79697b"],
};

// Each file type's ink in the FILE_ICON palette, by the type the file tree
// resolves a name to (`@pierre/trees`' complete set): Pierre's own color for
// it in that set's stylesheet. A type Pierre colors nowhere is left out, and
// takes the muted ink. The window (@repo/panel's file-type-icon.tsx) and the
// iOS app (@repo/ui-native's file-type-look.ts) both read it.
export const FILE_TYPE_INK = {
  default: "GRAY",
  text: "GRAY",
  npm: "RED",
  postcss: "RED",
  ruby: "RED",
  svelte: "RED",
  yml: "RED",
  git: "VERMILION",
  claude: "ORANGE",
  html: "ORANGE",
  json: "ORANGE",
  rust: "ORANGE",
  svg: "ORANGE",
  swift: "ORANGE",
  zig: "ORANGE",
  zip: "ORANGE",
  babel: "YELLOW",
  browserslist: "YELLOW",
  javascript: "YELLOW",
  bash: "GREEN",
  markdown: "GREEN",
  svgo: "GREEN",
  vue: "GREEN",
  mcp: "TEAL",
  prettier: "TEAL",
  table: "TEAL",
  go: "CYAN",
  oxc: "CYAN",
  react: "CYAN",
  tailwind: "CYAN",
  biome: "BLUE",
  c: "BLUE",
  cpp: "BLUE",
  docker: "BLUE",
  python: "BLUE",
  typescript: "BLUE",
  vscode: "BLUE",
  webpack: "BLUE",
  bootstrap: "INDIGO",
  css: "INDIGO",
  eslint: "INDIGO",
  terraform: "INDIGO",
  wasm: "INDIGO",
  astro: "PURPLE",
  database: "PURPLE",
  vite: "PURPLE",
  graphql: "PINK",
  image: "PINK",
  sass: "PINK",
  bun: "MAUVE",
};
