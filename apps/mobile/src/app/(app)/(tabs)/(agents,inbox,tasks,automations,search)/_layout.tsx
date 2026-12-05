import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { FailureNoticeBars, FrozenWhenHidden } from "@repo/ui-native";
import { useIsFocused, useRoute } from "expo-router";
import { useTabPrepared } from "../../../../tab-prepare.js";
import { OwnTabContext } from "../../../../tab-route.js";
import { TabStack } from "../../../../tab-stack.js";

export const unstable_settings = {
  agents: { anchor: "agents" },
  inbox: { anchor: "inbox" },
  tasks: { anchor: "tasks" },
  automations: { anchor: "automations" },
  search: { anchor: "search" },
};

export default function TabStackLayout() {
  const { name } = useRoute();
  const shown = useIsFocused();
  const { prepared, onPrepared } = useTabPrepared(shown);

  return (
    <OwnTabContext value={iosTabOfGroup(name)}>
      <FailureNoticeBars inFront={shown} />
      <FrozenWhenHidden shown={shown} prepared={prepared} onPrepared={onPrepared}>
        <TabStack />
      </FrozenWhenHidden>
    </OwnTabContext>
  );
}
