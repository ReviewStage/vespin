import { on } from "node:events";
import path from "node:path";
import type { DevBuildBadge } from "@repo/settings/dev-build";
import { app, BrowserWindow, type NativeImage, nativeImage, nativeTheme } from "electron";

const DOCK_ICON_FILES = {
  LIGHT: "icon-light.png",
  DARK: "icon-dark.png",
} as const;

const BAND = {
  CANVAS: 1024,
  TILE_EDGE: 100,
  TILE_SIDE: 824,
  TOP: 780,
  BASELINE: 884,
  FONT_SIZE: 96,
  PIXELS: 512,
} as const;

function escapeMarkup(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function bandedTilePage(tile: NativeImage, badge: DevBuildBadge): string {
  const { CANVAS, TILE_EDGE, TILE_SIDE, TOP, BASELINE, FONT_SIZE, PIXELS } = BAND;
  const image = `<image href="${tile.toDataURL()}" width="${CANVAS}" height="${CANVAS}"/>`;

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS} ${CANVAS}" width="${PIXELS}" height="${PIXELS}" style="display:block">`,
    `<defs><mask id="tile" mask-type="alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="${CANVAS}" height="${CANVAS}">${image}</mask></defs>`,
    image,
    `<g mask="url(#tile)"><rect x="${TILE_EDGE}" y="${TOP}" width="${TILE_SIDE}" height="${TILE_EDGE + TILE_SIDE - TOP}" fill="${escapeMarkup(badge.color)}"/>`,
    `<text x="${CANVAS / 2}" y="${BASELINE}" text-anchor="middle" font-family="-apple-system, system-ui, sans-serif" font-weight="700" font-size="${FONT_SIZE}" fill="#ffffff">${escapeMarkup(badge.label)}</text></g>`,
    "</svg>",
  ].join("");

  const page = `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`;

  return `data:text/html;charset=utf-8,${encodeURIComponent(page)}`;
}

const PAINT_TIMEOUT_MS = 5_000;

const ALPHA_CHANNEL = 3;

const BGRA_BYTES = 4;

function isBlank(image: NativeImage): boolean {
  if (image.isEmpty()) return true;
  const pixels = image.toBitmap();

  for (let alpha = ALPHA_CHANNEL; alpha < pixels.length; alpha += BGRA_BYTES) {
    if (pixels[alpha] !== 0) return false;
  }

  return true;
}

async function paintOffscreen(page: string): Promise<NativeImage> {
  const window = new BrowserWindow({
    show: false,
    width: BAND.PIXELS,
    height: BAND.PIXELS,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true, javascript: false, sandbox: true },
  });

  const deadline = new AbortController();
  let timer: NodeJS.Timeout | undefined;

  try {
    const frames = on(window.webContents, "paint", { signal: deadline.signal });

    await window.loadURL(page);
    timer = setTimeout(() => deadline.abort(), PAINT_TIMEOUT_MS);
    window.webContents.invalidate();

    // SAFETY: Electron emits `paint` with the event, the dirty rectangle, and the frame's image.
    for await (const [, , image] of frames as AsyncIterable<[unknown, unknown, NativeImage]>) {
      if (!isBlank(image)) return image;
    }

    throw new Error("the paint events ended before a frame held the band");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`no frame held the band within ${PAINT_TIMEOUT_MS} ms`);
    }

    throw error;
  } finally {
    clearTimeout(timer);
    window.destroy();
  }
}

function plainTileFile(iconDirectory: string): string {
  const file = nativeTheme.shouldUseDarkColors ? DOCK_ICON_FILES.DARK : DOCK_ICON_FILES.LIGHT;

  return path.join(iconDirectory, file);
}

async function drawDockIcon(
  iconDirectory: string,
  badge: DevBuildBadge | undefined,
  report: (message: string) => void,
  latest: () => boolean,
): Promise<void> {
  if (!app.dock) return;
  const file = plainTileFile(iconDirectory);
  const tile = nativeImage.createFromPath(file);

  if (isBlank(tile)) {
    report(`the Dock tile ${file} is missing or blank, so the Dock keeps its own icon`);

    return;
  }

  app.dock.setIcon(tile);

  if (badge === undefined) return;

  try {
    const banded = await paintOffscreen(bandedTilePage(tile, badge));

    if (latest()) app.dock.setIcon(banded);
  } catch (error) {
    report(
      `the Dock band could not be drawn: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function followDockIcon(
  iconDirectory: string,
  badge: DevBuildBadge | undefined,
  report: (message: string) => void,
): (badge: DevBuildBadge | undefined) => void {
  let band = badge;
  let draws = 0;

  const draw = (): void => {
    draws += 1;
    const mine = draws;
    void drawDockIcon(iconDirectory, band, report, () => mine === draws);
  };

  draw();
  nativeTheme.on("updated", draw);

  return (next) => {
    band = next;
    draw();
  };
}
