import { SHARE_SOURCE_KIND, type ShareSource } from "@repo/ui";

function picture(background: string, bar: string, rows: readonly string[]): string {
  const lines = rows
    .map(
      (fill, at) =>
        `<rect x="12" y="${30 + at * 16}" width="${120 - at * 18}" height="8" rx="2" fill="${fill}"/>`,
    )
    .join("");

  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="${background}"/><rect width="160" height="14" fill="${bar}"/>${lines}</svg>`,
  )}`;
}

export const SHARE_SOURCES: readonly ShareSource[] = [
  {
    id: "window:1",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Safari — Preview",
    thumbnail: picture("#f5f5f7", "#e3e3e8", ["#d6d6de", "#d6d6de", "#3d5ac8"]),
  },
  {
    id: "window:2",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Terminal — pnpm dev",
    thumbnail: picture("#1e1e1e", "#2d2d2d", ["#5f5f5f", "#4a4a4a", "#5f5f5f"]),
  },
  {
    id: "window:3",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Untitled window with a very long name that does not fit",
    thumbnail: undefined,
  },
  {
    id: "display:1",
    kind: SHARE_SOURCE_KIND.DISPLAY,
    name: "Built-in Retina Display",
    thumbnail: picture("#6a8fc7", "#e3e3e8", ["#f5f5f7", "#f5f5f7"]),
  },
];
