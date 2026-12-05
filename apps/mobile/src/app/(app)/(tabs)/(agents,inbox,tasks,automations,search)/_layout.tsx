import { type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import { FailureNoticeBars, FrozenWhenHidden } from "@repo/ui-native";
import { useIsFocused, useRoute } from "expo-router";
import { useTabPrepared } from "../../../../tab-prepare.js";
import { OwnTabContext, useTabSelected } from "../../../../tab-route.js";
import { TabStack } from "../../../../tab-stack.js";

const PREPARED_TABS: ReadonlySet<IosTab> = new Set<IosTab>();

export const unstable_settings = {
  agents: { anchor: "agents" },
  inbox: { anchor: "inbox" },
  tasks: { anchor: "tasks" },
  automations: { anchor: "automations" },
  search: { anchor: "search" },
};

export default function TabStackLayout() {
  const { name } = useRoute();
  const tab = iosTabOfGroup(name);
  const shown = useIsFocused();
  const selected = useTabSelected();
  const { prepared, onPrepared } = useTabPrepared(
    selected,
    tab !== undefined && PREPARED_TABS.has(tab),
  );

  return (
    <OwnTabContext value={tab}>
      <FailureNoticeBars inFront={shown} />
      <FrozenWhenHidden shown={selected} prepared={prepared} onPrepared={onPrepared}>
        <TabStack />
      </FrozenWhenHidden>
    </OwnTabContext>
  );
}
