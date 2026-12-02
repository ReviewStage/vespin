// scroll.tsx -- the one vertical scroll our views draw through SwiftUI, which names whether the stack's bar follows it: a page's own, so a tab root's large title collapses as it scrolls, or one apart from the bar, inside a sheet or another view's scroll.

import { ScrollView } from "@expo/ui/swift-ui";
import type { ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import { createContext, type ReactNode, useContext } from "react";
import { stackScrollEdge } from "./interactions.js";

/** Whether the stack's bar follows a scroll. */
export const SCROLL_BAR = {
  /**
   * A page's own scroll, such as a tab root's feed or a thread: the stack's
   * bar follows it, so a large title collapses into the bar as it scrolls,
   * as Mail's does, and an inline bar draws the system's scroll edge over
   * what scrolls under it, rather than either standing over it bare.
   */
  FOLLOWS: "follows",
  /**
   * A scroll that is not its page's own: inside a sheet, inside another
   * scroll, or held to a height of its own. Note that the bar must not
   * follow one, because the bar follows the last scroll handed to it, so
   * such a scroll would take it from the page's own.
   */
  APART: "apart",
} as const;

type ScrollBar = (typeof SCROLL_BAR)[keyof typeof SCROLL_BAR];

/** Whether a view stands inside a list or feed that already scrolls its page, so a scroll of its own stands apart from the bar. */
const InsidePageScrollContext = createContext(false);

/** Marks what it holds as standing inside its page's own scroll, as a list's empty state does. */
export function InsidePageScroll({ children }: { readonly children: ReactNode }) {
  return <InsidePageScrollContext value>{children}</InsidePageScrollContext>;
}

/** Whether the view calling it stands inside its page's own scroll. */
export function useInsidePageScroll(): boolean {
  return useContext(InsidePageScrollContext);
}

/**
 * SwiftUI's vertical scroll, the bar following it or not as `bar` says.
 * Note that every vertical scroll of ours goes through here, which
 * `vespin/scroll-names-bar` holds, because a page's scroll the bar did not
 * follow left the Activity feed's large title standing over its cards
 * (STAG-6580).
 */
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
          ? [...modifiers, stackScrollEdge({ inline: true })]
          : [...modifiers]
      }
    >
      {children}
    </ScrollView>
  );
}
