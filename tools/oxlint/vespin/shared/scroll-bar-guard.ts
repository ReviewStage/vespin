import { repositoryPathOf } from "./repository-path.ts";

export const SCROLL_BAR_GUARD_RULE = "vespin/scroll-names-bar";

export const SWIFT_UI_MODULE = "@expo/ui/swift-ui";

export const SCROLL_VIEW = "ScrollView";

export const LIST_VIEW = "List";

export const BAR_FOLLOWS_MODIFIER = "stackScrollEdge";

const SCROLL_WRAPPER = "packages/ui-native/src/scroll.tsx";

export function isScrollWatched(filename: string): boolean {
  return repositoryPathOf(filename) !== SCROLL_WRAPPER;
}
