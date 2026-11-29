// search-field.ts -- the Stack's search field refilled with a tab's words when it stands again, so a rotation or a fold that swaps a tab's layout keeps what was typed, and a list's words never stand under an empty field.

import {
  type HeldSearchField,
  heldSearchField,
  SEARCH_FIELD_STANDS,
  type SearchFieldStands,
} from "@repo/ui-native";
import { useEffectEvent, useLayoutEffect, useState } from "react";
import type { SearchBarCommands, SearchBarPlacement } from "react-native-screens";

/**
 * How a tab root's search field stands in its compact bar, the Inbox's,
 * Tasks' and Automations': behind the bar's own round button, never moved
 * into a toolbar, and with the bar kept standing while one searches. Note
 * that the bar is kept (`hideNavigationBar`), because iOS 26, left to hide it
 * by context while its field stood in the bar itself, half-hid the large
 * title under it: Tasks' title fell to the screen's edge, out of line with
 * its rows, and the Inbox's band stood blank. Kept, the title holds its
 * large-title inset in search as outside it.
 */
export const TAB_ROOT_SEARCH = {
  allowToolbarIntegration: false,
  hideNavigationBar: false,
} as const;

/** The param code opens Search with to have its field focused, such as ⌘F, since the system activates the field only when its tab is tapped. */
export const SEARCH_FOCUS_PARAM = "focus";

/** The Stack's search field, held by a tab: its ref, and a focus asked of it, which waits for the field to stand where it doesn't yet. */
export type SearchFieldRef = HeldSearchField<SearchBarCommands>;

/** A list's search field: the ref the Stack's search bar takes, and where it stands in a compact bar. */
export type ListSearchField = {
  readonly field: SearchFieldRef;
  readonly placement: SearchBarPlacement;
};

/** Where each of the model's stands puts the system's field in a compact bar. */
const PLACEMENT_OF = {
  [SEARCH_FIELD_STANDS.OPEN]: "stacked",
  [SEARCH_FIELD_STANDS.BEHIND_BUTTON]: "integratedButton",
} as const satisfies Record<SearchFieldStands, SearchBarPlacement>;

/**
 * Tells `field` the screen stands each time its effects run: as it mounts,
 * and again as it comes back in front after resting under pages pushed over
 * it. Note that a screen covered by two pages rests in React's Activity
 * (`tab-stack.tsx`), which takes its effects down, the Stack's search bar
 * declared by them among them, so the system's field is taken down with it
 * and built anew, empty, as the screen stands again (`heldSearchField`).
 */
function useStanding(
  field: SearchFieldRef,
  words: string,
  stands: SearchFieldStands,
  setWords: (words: string) => void,
) {
  const stand = useEffectEvent(() => {
    const kept = field.stand(words, stands);

    if (kept !== words) setWords(kept);
  });

  useLayoutEffect(() => stand(), []);
}

/**
 * A ref for the Stack's search field that refills it, as it first stands,
 * with the words the tab already holds, and again as the screen comes back
 * in front after resting. Note that a tab's root screen holds its words
 * above the swap between its stack and split layouts, so they outlive a
 * rotation or a fold; the system's field starts empty each time it is
 * drawn, so it is told them once rather than left blank over a filtered
 * list. It refills as the field is attached rather than in an effect,
 * because expo-router may attach the field after the screen's own effects
 * ran, which is why a focus asked before then waits for it too.
 */
export function useRefilledSearchField(text: string): SearchFieldRef {
  const [field] = useState(() => heldSearchField<SearchBarCommands>(text));
  useStanding(field, text, SEARCH_FIELD_STANDS.OPEN, () => undefined);

  return field;
}

/**
 * A list's search field in a compact bar: its ref, refilled as
 * `useRefilledSearchField`'s is, and where it stands, behind the bar's
 * search button, as the Inbox and Tasks keep it, or open under the title
 * when the list mounts holding words, as after a turn or a fold that
 * swapped its layout. Note that a field behind its button never shows the
 * words it is refilled with, so a list mounting with words stands its field
 * open, and a list whose field stands behind its button drops its words as
 * it comes back in front after resting, rather than stand filtered under
 * the empty field built in its place with nothing to clear its words by.
 * Where it stands is read once as the list mounts, so the field never moves
 * while one types or clears it.
 */
export function useListSearchField(
  search: string,
  setSearch: (search: string) => void,
): ListSearchField {
  const [field] = useState(() => heldSearchField<SearchBarCommands>(search));

  const [stands] = useState<SearchFieldStands>(() =>
    search === "" ? SEARCH_FIELD_STANDS.BEHIND_BUTTON : SEARCH_FIELD_STANDS.OPEN,
  );

  useStanding(field, search, stands, setSearch);

  return { field, placement: PLACEMENT_OF[stands] };
}
