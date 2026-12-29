import { recentIcons } from "@repo/features/section-icon-model";
import type { TaskSectionIcon } from "@repo/features/task-section-wire";
import { VIEW_CHOICE_KEY, VIEW_CHOICE_LIST_BOUNDS } from "@repo/features/view-choice-wire";
import { SectionIconSheet } from "@repo/ui-native";
import { createContext, type ReactNode, useCallback, useContext, useState } from "react";
import { useToneMemory } from "../agents/emoji-tones.js";
import { useRecentChoice } from "../recent-choice.js";

const RECENT_REFUSED = "Couldn't keep the icon among Recent.";

const NO_ICONS: readonly TaskSectionIcon[] = [];

function withRecentIcon(
  held: readonly TaskSectionIcon[],
  picked: TaskSectionIcon,
): readonly TaskSectionIcon[] {
  return recentIcons(held, picked, VIEW_CHOICE_LIST_BOUNDS.RECENT);
}

export type SectionIconAsk = (
  icon: TaskSectionIcon | undefined,
  onPick: (icon: TaskSectionIcon | null) => void,
) => void;

const SectionIconAskContext = createContext<SectionIconAsk | undefined>(undefined);

type Asked = {
  readonly icon: TaskSectionIcon | undefined;
  readonly onPick: (icon: TaskSectionIcon | null) => void;
};

export function SectionIconAsking({ children }: { readonly children: ReactNode }) {
  const [asked, setAsked] = useState<Asked | undefined>(undefined);

  const { recent, keep } = useRecentChoice(
    VIEW_CHOICE_KEY.RECENT_SECTION_ICONS,
    NO_ICONS,
    RECENT_REFUSED,
    withRecentIcon,
  );

  const toneMemory = useToneMemory();

  const ask = useCallback<SectionIconAsk>((icon, onPick) => setAsked({ icon, onPick }), []);

  return (
    <SectionIconAskContext value={ask}>
      {children}
      <SectionIconSheet
        icon={asked?.icon}
        recent={recent}
        toneMemory={toneMemory}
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

export function useSectionIconAsk(): SectionIconAsk | undefined {
  return useContext(SectionIconAskContext);
}
