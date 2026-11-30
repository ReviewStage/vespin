/**
 * section-icon-ask.tsx -- where a sidebar section's icon is changed: the icon picker a screen stands for its sections' headers, which a header's Change icon asks for by the section it heads, and the icons the account picked last, which its Recent offers.
 *
 * A header stands inside a SwiftUI list, where no sheet can stand, so the
 * screen listing it stands one picker (`SectionIconAsking`) and its headers
 * ask it through `useSectionIconAsk`, as a Manager's row asks for its face
 * (`face-ask.tsx`). The icons picked last are one of the account's view
 * choices (`VIEW_CHOICE_KEY.RECENT_SECTION_ICONS`, read through
 * `../recent-choice.ts`), each glyph in the color it was picked in, newest
 * first, as the panel's section icon picker keeps them, so every device
 * offers the same Recent.
 */

import { recentIcons } from "@repo/features/section-icon-model";
import type { TaskSectionIcon } from "@repo/features/task-section-wire";
import { VIEW_CHOICE_KEY, VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { SectionIconSheet } from "@repo/ui-native";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { useRecentChoice } from "../recent-choice.js";

/** What a Recent that did not keep says in the failure notice. */
const RECENT_REFUSED = "Couldn't keep the icon among Recent.";

/** No icon picked yet, one list for every draw. */
const NO_ICONS: readonly TaskSectionIcon[] = [];

/** `picked` at the head of the icons picked last, at most as many as the account keeps. */
function withRecentIcon(
  held: readonly TaskSectionIcon[],
  picked: TaskSectionIcon,
): readonly TaskSectionIcon[] {
  return recentIcons(held, picked, VIEW_CHOICE_LIST_BOUNDS.RECENT);
}

/** Opens the icon picker over a section: the icon it wears, and what hears the icon picked, or null for Remove. */
export type SectionIconAsk = (
  icon: TaskSectionIcon | undefined,
  onPick: (icon: TaskSectionIcon | null) => void,
) => void;

/** The picker the screen stands for its headers; none outside one. */
const SectionIconAskContext = createContext<SectionIconAsk | undefined>(undefined);

/** The section the picker stands over: the icon it wore as it opened, and what hears the pick. */
type Asked = {
  readonly icon: TaskSectionIcon | undefined;
  readonly onPick: (icon: TaskSectionIcon | null) => void;
};

/**
 * The screen's section icon picker, which a header under it opens over its
 * section (`useSectionIconAsk`), a tap changing the icon at once, as the
 * panel's picker does, and keeping it among the account's Recent.
 */
export function SectionIconAsking({ children }: { readonly children: ReactNode }) {
  const [asked, setAsked] = useState<Asked | undefined>(undefined);

  const { recent, keep } = useRecentChoice(
    VIEW_CHOICE_KEY.RECENT_SECTION_ICONS,
    NO_ICONS,
    RECENT_REFUSED,
    withRecentIcon,
  );

  const ask = useCallback<SectionIconAsk>((icon, onPick) => setAsked({ icon, onPick }), []);

  return (
    <SectionIconAskContext value={ask}>
      {children}
      <SectionIconSheet
        icon={asked?.icon}
        recent={recent}
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onPick={(picked) => {
          if (picked !== null) keep(picked);
          asked?.onPick(picked);
        }}
      />
    </SectionIconAskContext>
  );
}

/** What opens the screen's section icon picker; none on a screen that stands none. */
export function useSectionIconAsk(): SectionIconAsk | undefined {
  return useContext(SectionIconAskContext);
}
