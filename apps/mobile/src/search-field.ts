import {
  type HeldSearchField,
  heldSearchField,
  SEARCH_FIELD_STANDS,
  type SearchFieldStands,
} from "@repo/ui-native";
import { useEffectEvent, useLayoutEffect, useState } from "react";
import type { SearchBarCommands, SearchBarPlacement } from "react-native-screens";
import { useAppSidebar } from "./sidebar-shown.js";

export const TAB_ROOT_SEARCH = {
  allowToolbarIntegration: false,
  hideNavigationBar: false,
} as const;

export const SEARCH_FOCUS_PARAM = "focus";

export type SearchFieldRef = HeldSearchField<SearchBarCommands>;

export type ListSearchField = {
  readonly field: SearchFieldRef;
  readonly placement: SearchBarPlacement;
};

const PLACEMENT_OF = {
  [SEARCH_FIELD_STANDS.OPEN]: "stacked",
  [SEARCH_FIELD_STANDS.BEHIND_BUTTON]: "integratedButton",
} as const satisfies Record<SearchFieldStands, SearchBarPlacement>;

const IN_BAR: SearchBarPlacement = "integrated";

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

export function useRefilledSearchField(text: string): SearchFieldRef {
  const [field] = useState(() => heldSearchField<SearchBarCommands>(text));
  useStanding(field, text, SEARCH_FIELD_STANDS.OPEN, () => undefined);

  return field;
}

export function useListSearchField(
  search: string,
  setSearch: (search: string) => void,
): ListSearchField {
  const [field] = useState(() => heldSearchField<SearchBarCommands>(search));
  const appSidebar = useAppSidebar();

  const [startedEmpty] = useState(() => search === "");

  const stands: SearchFieldStands =
    startedEmpty && !appSidebar ? SEARCH_FIELD_STANDS.BEHIND_BUTTON : SEARCH_FIELD_STANDS.OPEN;

  useStanding(field, search, stands, setSearch);

  return { field, placement: appSidebar ? IN_BAR : PLACEMENT_OF[stands] };
}
