import { repositoryPathOf } from "./repository-path.ts";

/**
 * scroll-bar-guard.ts -- what the `scroll-names-bar` rule reads: the iOS
 * app's SwiftUI scrolls say whether the stack's bar follows them. A tab
 * root's large title collapses into the bar only while the bar follows the
 * page's scroll, which UIKit never finds on its own inside a hosting
 * controller, so a page scrolling through SwiftUI's `ScrollView` with no
 * word on the bar left the Activity feed's large title standing over its
 * cards (STAG-6580). Every vertical scroll goes through `@repo/ui-native`'s
 * `Scroll`, whose `bar` is required, and a `List` carries
 * `stackScrollEdge()`.
 */
export const SCROLL_BAR_GUARD_RULE = "vespin/scroll-names-bar";

/** The module the iOS app's SwiftUI views come from. */
export const SWIFT_UI_MODULE = "@expo/ui/swift-ui";

/** SwiftUI's scroll, which draws only through `Scroll` unless it runs sideways. */
export const SCROLL_VIEW = "ScrollView";

/** SwiftUI's list, which carries the modifier the bar follows it by. */
export const LIST_VIEW = "List";

/** The modifier that hands a scroll to the stack's bar. */
export const BAR_FOLLOWS_MODIFIER = "stackScrollEdge";

/** The one file that draws SwiftUI's vertical scroll, naming whether the bar follows it. */
const SCROLL_WRAPPER = "packages/ui-native/src/scroll.tsx";

/** Whether a linted file is watched: every file but the wrapper, since only `@repo/ui-native` may import SwiftUI's views at all. */
export function isScrollWatched(filename: string): boolean {
  return repositoryPathOf(filename) !== SCROLL_WRAPPER;
}
