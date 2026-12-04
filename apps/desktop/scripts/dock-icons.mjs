import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const DOCK_GRID = { CANVAS: 512, TILE: 412 };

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

function iconComposerTool() {
  if (process.platform !== "darwin") return undefined;
  const developer = spawnSync("xcode-select", ["--print-path"], { encoding: "utf8" });

  if (developer.status !== 0) return undefined;
  const tool = path.join(developer.stdout.trim(), "..", ...ICON_COMPOSER_TOOL);

  return fs.existsSync(tool) ? tool : undefined;
}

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
    const copyFlat = () => fs.copyFileSync(path.join(brandRoot, "icon", flat), output);

    if (tool === undefined) {
      copyFlat();
      continue;
    }

    try {
      renderDockIcon(tool, bundle, rendition, output);
    } catch (error) {
      process.stderr.write(
        `Icon Composer could not draw the ${rendition} Dock icon, so it wears the flat icon: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      copyFlat();
    }
  }
}
