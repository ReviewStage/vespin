import { SHARE_SOURCE_KIND, type ShareSource } from "@repo/ui";
import { useEffect, useState } from "react";

const SCREEN = { WIDTH: 480, HEIGHT: 300, FPS: 15 } as const;

const INK = {
  PAGE: "#f5f5f7",
  BAR: "#e3e3e8",
  ROW: "#d6d6de",
  BUTTON: "#3d5ac8",
  TEXT: "#1d1d1f",
} as const;

function paintWindow(pen: CanvasRenderingContext2D, at: number): void {
  pen.fillStyle = INK.PAGE;
  pen.fillRect(0, 0, SCREEN.WIDTH, SCREEN.HEIGHT);
  pen.fillStyle = INK.BAR;
  pen.fillRect(0, 0, SCREEN.WIDTH, 36);
  pen.fillStyle = INK.TEXT;
  pen.font = "600 20px sans-serif";
  pen.fillText("Preview", 24, 80);
  pen.fillStyle = INK.ROW;
  pen.fillRect(24, 100, 432, 24);
  pen.fillRect(24, 136, 360, 24);
  pen.fillRect(24, 172, 400, 24);
  pen.fillStyle = INK.BUTTON;
  pen.fillRect(24, 224, 120 + (at % 2), 40);
}

interface StandIn {
  readonly stream: MediaStream;
  readonly stop: () => void;
  users: number;
}

let standIn: StandIn | undefined;

function paintStandIn(): StandIn | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = SCREEN.WIDTH;
  canvas.height = SCREEN.HEIGHT;
  const pen = canvas.getContext("2d");

  if (pen === null) return undefined;
  paintWindow(pen, 0);
  const stream = canvas.captureStream(SCREEN.FPS);

  let at = 0;

  const timer = window.setInterval(() => {
    at += 1;
    paintWindow(pen, at);
  }, 1000 / SCREEN.FPS);

  return {
    stream,
    users: 0,
    stop: () => {
      window.clearInterval(timer);

      for (const track of stream.getTracks()) track.stop();
    },
  };
}

export function useStandInWindow(): MediaStream | undefined {
  const [stream, setStream] = useState<MediaStream | undefined>(undefined);

  useEffect(() => {
    standIn ??= paintStandIn();
    const held = standIn;

    if (held === undefined) return undefined;
    held.users += 1;
    setStream(held.stream);

    return () => {
      held.users -= 1;

      if (held.users > 0) return;
      held.stop();
      standIn = undefined;
    };
  }, []);

  return stream;
}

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

function appIcon(fill: string): string {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="${fill}"/></svg>`,
  )}`;
}

export const SHARED_WINDOW_NAME = "Safari";

export const SHARE_SOURCES: readonly ShareSource[] = [
  {
    id: "window:1",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Safari — Preview",
    thumbnail: picture("#f5f5f7", "#e3e3e8", ["#d6d6de", "#d6d6de", "#3d5ac8"]),
    icon: appIcon("#3d8af7"),
  },
  {
    id: "window:2",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Simulator — iPhone 18 Pro",
    thumbnail: picture("#ffffff", "#f2f2f7", ["#c7c7cc", "#e5e5ea", "#e5e5ea"]),
    icon: appIcon("#8e8e93"),
  },
  {
    id: "window:3",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Terminal — pnpm dev",
    thumbnail: picture("#1e1e1e", "#2d2d2d", ["#5f5f5f", "#4a4a4a", "#5f5f5f"]),
    icon: appIcon("#2d2d2d"),
  },
  {
    id: "window:4",
    kind: SHARE_SOURCE_KIND.WINDOW,
    name: "Notes",
    thumbnail: picture("#fffbe6", "#f5edc7", ["#d9cf9f", "#e6dcae", "#d9cf9f"]),
    icon: appIcon("#f5c400"),
  },
  {
    id: "window:5",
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
  {
    id: "display:2",
    kind: SHARE_SOURCE_KIND.DISPLAY,
    name: "Studio Display",
    thumbnail: picture("#8a7fc0", "#e3e3e8", ["#f5f5f7"]),
  },
];
