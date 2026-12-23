import type { BrowserLiveBox } from "@repo/features/browser-live-wire";

export function onPage(point: PixelPoint, viewport: PixelSize, page: PixelSize): PixelPoint {
  return {
    x: (Math.min(point.x, viewport.width) * page.width) / viewport.width,
    y: (Math.min(point.y, viewport.height) * page.height) / viewport.height,
  };
}

export function onPanel(box: BrowserLiveBox, viewport: PixelSize, page: PixelSize): BrowserLiveBox {
  const across = viewport.width / page.width;
  const down = viewport.height / page.height;

  return {
    x: box.x * across,
    y: box.y * down,
    width: box.width * across,
    height: box.height * down,
  };
}

export interface PixelSize {
  readonly width: number;
  readonly height: number;
}

export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}
