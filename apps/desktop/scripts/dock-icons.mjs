/**
 * dock-icons.mjs -- The two Dock images a development run swaps with the theme, drawn from the app icon the packaged app ships.
 */

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// The Dock image's canvas and the tile on it, in pixels: Apple's macOS grid,
// an 824-unit tile on a 1024 canvas, which `dock-icon.ts`'s band reads too.
const DOCK_GRID = { CANVAS: 512, TILE: 412 };

// Each Dock image, the Icon Composer rendition the packaged app's
// `Assets.car` draws in that appearance, and the flat tile drawn where Icon
// Composer is not installed.
const DOCK_ICONS = [
  { file: "icon-light.png", rendition: "Default", flat: "icon-light-512.png" },
  { file: "icon-dark.png", rendition: "Dark", flat: "icon-dark-512.png" },
];

const ICON_COMPOSER_TOOL = [
  "Applications",
  "Icon Composer.app",
  "Contents",
  "Executables",
  "ictool",
];

// Icon Composer's command-line tool, from the selected Xcode 26 or later, or
// undefined off a Mac or with only the Command Line Tools selected.
function iconComposerTool() {
  if (process.platform !== "darwin") return undefined;
  const developer = spawnSync("xcode-select", ["--print-path"], { encoding: "utf8" });

  if (developer.status !== 0) return undefined;
  const tool = path.join(developer.stdout.trim(), "..", ...ICON_COMPOSER_TOOL);

  return fs.existsSync(tool) ? tool : undefined;
}

// Note that ictool draws the tile full bleed, with no Dock margin, so the tile
// is drawn at the grid's size and padded out to its canvas with transparency.
function renderDockIcon(tool, bundle, rendition, output) {
  const side = String(DOCK_GRID.TILE);
  const canvas = String(DOCK_GRID.CANVAS);

  execFileSync(
    tool,
    [
      bundle,
      ...["--export-image", "--output-file", output, "--platform", "macOS"],
      ...["--rendition", rendition, "--width", side, "--height", side, "--scale", "1"],
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  execFileSync("sips", ["--padToHeightWidth", canvas, canvas, output, "--out", output], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

/**
 * Writes the Dock's light and dark images into `outputDirectory`: Icon
 * Composer's Default and Dark renditions of `ios/Vespin.icon`, the bundle the
 * packaged app's icon is compiled from, so a development run's Dock wears the
 * production icon. Where Icon Composer is missing, it copies the flat tiles
 * instead, and says so on a Mac.
 */
export function writeDockIcons({ brandRoot, outputDirectory }) {
  const tool = iconComposerTool();
  const bundle = path.join(brandRoot, "ios", "Vespin.icon");

  if (tool === undefined && process.platform === "darwin") {
    process.stderr.write(
      "Icon Composer was not found (Xcode 26 or later), so the Dock wears the flat icon.\n",
    );
  }

  for (const { file, rendition, flat } of DOCK_ICONS) {
    const output = path.join(outputDirectory, file);

    if (tool === undefined) fs.copyFileSync(path.join(brandRoot, "icon", flat), output);
    else renderDockIcon(tool, bundle, rendition, output);
  }
}
