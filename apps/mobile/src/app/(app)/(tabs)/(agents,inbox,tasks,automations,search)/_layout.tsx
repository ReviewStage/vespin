import { IOS_TAB, iosTabOfGroup } from "@repo/features/ios-app-links";
import { FailureNoticeBars, FrozenWhenHidden } from "@repo/ui-native";
import { useIsFocused, useRoute } from "expo-router";
import { RouterKeptWhileHidden } from "../../../../router-kept-while-hidden.js";
import { useTabPrepared } from "../../../../tab-prepare.js";
import { OwnTabContext, useTabSelected } from "../../../../tab-route.js";
import { TabStack } from "../../../../tab-stack.js";

export const unstable_settings = {
  agents: { anchor: "agents" },
  inbox: { anchor: "inbox" },
  tasks: { anchor: "tasks" },
  automations: { anchor: "automations" },
  more: { anchor: "more" },
  search: { anchor: "search" },
};

export default function TabStackLayout() {
  const { name } = useRoute();
  const tab = iosTabOfGroup(name);
  const shown = useIsFocused();
  const selected = useTabSelected();
  const { prepared, onPrepared } = useTabPrepared(selected, tab !== IOS_TAB.SEARCH);

  return (
    <OwnTabContext value={tab}>
      <FailureNoticeBars inFront={shown} />
      <RouterKeptWhileHidden hidden={!selected}>
        <FrozenWhenHidden shown={selected} prepared={prepared} onPrepared={onPrepared}>
          <TabStack />
        </FrozenWhenHidden>
      </RouterKeptWhileHidden>
    </OwnTabContext>
  );
}
