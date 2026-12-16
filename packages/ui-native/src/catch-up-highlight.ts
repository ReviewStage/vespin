import { createContext, createElement, type ReactNode, useContext } from "react";
import { useColors } from "./tokens/colors.js";

export const CATCH_UP_HIGHLIGHT = {
  NONE: "none",
  PREPARING: "preparing",
  READY: "ready",
} as const;

export type CatchUpHighlight = (typeof CATCH_UP_HIGHLIGHT)[keyof typeof CATCH_UP_HIGHLIGHT];

const HIGHLIGHT_LEVEL = {
  [CATCH_UP_HIGHLIGHT.NONE]: 0,
  [CATCH_UP_HIGHLIGHT.PREPARING]: 1,
  [CATCH_UP_HIGHLIGHT.READY]: 2,
} as const satisfies Record<CatchUpHighlight, number>;

const CatchUpHighlightContext = createContext<CatchUpHighlight>(CATCH_UP_HIGHLIGHT.NONE);

export function CatchUpHighlightProvider({
  highlight,
  children,
}: {
  readonly highlight: CatchUpHighlight;
  readonly children: ReactNode;
}) {
  return createElement(CatchUpHighlightContext.Provider, { value: highlight }, children);
}

export function useCatchUpHighlight(): CatchUpHighlight {
  return useContext(CatchUpHighlightContext);
}

export function useHighlightFill(active: boolean) {
  const highlight = useCatchUpHighlight();
  const colors = useColors();

  if (!active || highlight === CATCH_UP_HIGHLIGHT.NONE) {
    return { fill: undefined, level: HIGHLIGHT_LEVEL[CATCH_UP_HIGHLIGHT.NONE] };
  }

  return {
    fill:
      highlight === CATCH_UP_HIGHLIGHT.READY
        ? colors.DECK_ACCENT_WASH_STRONG
        : colors.DECK_ACCENT_WASH,
    level: HIGHLIGHT_LEVEL[highlight],
  };
}
