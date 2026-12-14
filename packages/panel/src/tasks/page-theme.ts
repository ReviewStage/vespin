import {
  PAGE_THEME_SCHEME,
  PAGE_THEME_VARIABLE,
  type PageTheme,
  type PageThemeVariable,
  pageThemeAskSchema,
  pageThemeMessage,
} from "@repo/features/page-theme";
import { drawnDark, onDrawnThemeChange } from "@repo/ui/appearance";
import { Schema } from "effect";
import { type RefObject, useEffect } from "react";
import { insetBeside, OUTLINE_ROOM, outlineRoomAt } from "./outline-edge.js";

export const PAGE_ROOM = {
  WORDS: "words",
  OWN: "own",
} as const;

export type PageRoom = (typeof PAGE_ROOM)[keyof typeof PAGE_ROOM];

const ROLE_OF: Readonly<Record<PageThemeVariable, string>> = {
  [PAGE_THEME_VARIABLE.BACKGROUND]: "--ui-color-ground",
  [PAGE_THEME_VARIABLE.FOREGROUND]: "--ui-color-text",
  [PAGE_THEME_VARIABLE.MUTED_FOREGROUND]: "--ui-color-text-muted",
  [PAGE_THEME_VARIABLE.SURFACE]: "--ui-color-surface",
  [PAGE_THEME_VARIABLE.WELL]: "--ui-color-well",
  [PAGE_THEME_VARIABLE.BORDER]: "--ui-color-border",
  [PAGE_THEME_VARIABLE.BORDER_STRONG]: "--ui-color-border-strong",
  [PAGE_THEME_VARIABLE.ACCENT]: "--ui-color-accent",
  [PAGE_THEME_VARIABLE.ACCENT_FOREGROUND]: "--ui-color-on-accent",
  [PAGE_THEME_VARIABLE.ACCENT_TEXT]: "--ui-color-accent-text",
  [PAGE_THEME_VARIABLE.SUCCESS]: "--ui-color-complete",
  [PAGE_THEME_VARIABLE.WARNING]: "--ui-color-attention",
  [PAGE_THEME_VARIABLE.DANGER]: "--ui-color-danger",
  [PAGE_THEME_VARIABLE.CHART_1]: "--ui-color-chart-1",
  [PAGE_THEME_VARIABLE.CHART_2]: "--ui-color-chart-2",
  [PAGE_THEME_VARIABLE.CHART_3]: "--ui-color-chart-3",
  [PAGE_THEME_VARIABLE.CHART_4]: "--ui-color-chart-4",
  [PAGE_THEME_VARIABLE.CHART_5]: "--ui-color-chart-5",
  [PAGE_THEME_VARIABLE.FONT_SANS]: "--ui-font-sans",
  [PAGE_THEME_VARIABLE.FONT_MONO]: "--ui-font-mono",
  [PAGE_THEME_VARIABLE.TEXT_SIZE]: "--ui-type-body-size",
  [PAGE_THEME_VARIABLE.TEXT_LEADING]: "--ui-type-body-leading",
  [PAGE_THEME_VARIABLE.RADIUS]: "--ui-card-radius",
  [PAGE_THEME_VARIABLE.READING_WIDTH]: "--ui-page-measure",
  [PAGE_THEME_VARIABLE.SCROLLBAR]: "--ui-color-scrollbar",
};

const isAsk = Schema.is(pageThemeAskSchema);

interface PageOutlineRoom {
  readonly outlined: boolean;
  readonly zoom: number;
}

const NO_OUTLINE_ROOM: PageOutlineRoom = { outlined: false, zoom: 1 };

function insetIn(
  room: PageRoom,
  drawn: CSSStyleDeclaration,
  outline: PageOutlineRoom,
): Pick<PageTheme, "inset" | "narrowInset"> {
  if (room === PAGE_ROOM.WORDS) return { inset: "", narrowInset: "" };

  const beside = outline.outlined
    ? outlineRoomAt(drawn.getPropertyValue(OUTLINE_ROOM).trim(), outline.zoom)
    : "";

  return {
    inset: insetBeside(drawn.getPropertyValue("--ui-page-inset").trim(), beside),
    narrowInset: insetBeside(drawn.getPropertyValue("--ui-page-inset-narrow").trim(), beside),
  };
}

function themeNow(room: PageRoom, outline: PageOutlineRoom): PageTheme {
  const drawn = getComputedStyle(document.documentElement);

  // SAFETY: ROLE_OF is a literal keyed by every PageThemeVariable, and by nothing else.
  const variables = Object.fromEntries(
    Object.entries(ROLE_OF).map(([variable, role]) => [
      variable,
      drawn.getPropertyValue(role).trim(),
    ]),
  ) as Record<PageThemeVariable, string>;

  return {
    scheme: drawnDark() ? PAGE_THEME_SCHEME.DARK : PAGE_THEME_SCHEME.LIGHT,
    variables,
    ...insetIn(room, drawn, outline),
  };
}

export function usePageTheme(
  frame: RefObject<HTMLIFrameElement | null>,
  room: PageRoom,
  { outlined, zoom }: PageOutlineRoom = NO_OUTLINE_ROOM,
): void {
  useEffect(() => {
    const send = () =>
      frame.current?.contentWindow?.postMessage(
        pageThemeMessage(themeNow(room, { outlined, zoom })),
        "*",
      );

    const hear = (event: MessageEvent) => {
      const framed = frame.current?.contentWindow;

      if (framed === null || framed === undefined || event.source !== framed) return;

      if (isAsk(event.data)) send();
    };

    window.addEventListener("message", hear);
    const stop = onDrawnThemeChange(send);
    send();

    return () => {
      window.removeEventListener("message", hear);
      stop();
    };
  }, [frame, room, outlined, zoom]);
}
