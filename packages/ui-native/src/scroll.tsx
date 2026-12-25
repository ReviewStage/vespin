import { ScrollView } from "@expo/ui/swift-ui";
import type { ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import { createContext, type ReactNode, useContext } from "react";
import { softTopEdge, stackScrollEdge } from "./interactions.js";

export const SCROLL_BAR = {
  FOLLOWS: "follows",
  APART: "apart",
} as const;

type ScrollBar = (typeof SCROLL_BAR)[keyof typeof SCROLL_BAR];

const InsidePageScrollContext = createContext(false);

export function InsidePageScroll({ children }: { readonly children: ReactNode }) {
  return <InsidePageScrollContext value>{children}</InsidePageScrollContext>;
}

export function useInsidePageScroll(): boolean {
  return useContext(InsidePageScrollContext);
}

export function Scroll({
  bar,
  modifiers = [],
  children,
}: {
  readonly bar: ScrollBar;
  readonly modifiers?: readonly ModifierConfig[] | undefined;
  readonly children: ReactNode;
}) {
  return (
    <ScrollView
      modifiers={
        bar === SCROLL_BAR.FOLLOWS
          ? [...modifiers, softTopEdge(), stackScrollEdge({ inline: true })]
          : [...modifiers, softTopEdge()]
      }
    >
      {children}
    </ScrollView>
  );
}
