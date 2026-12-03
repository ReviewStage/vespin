import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { FailureNoticeBars } from "@repo/ui-native";
import { useIsFocused, useRoute } from "expo-router";
import { OwnTabContext } from "../../../../tab-route.js";
import { TabStack } from "../../../../tab-stack.js";

export const unstable_settings = {
  inbox: { anchor: "inbox" },
  tasks: { anchor: "tasks" },
  search: { anchor: "search" },
  automations: { anchor: "automations" },
  dms: { anchor: "dms" },
};

export default function TabStackLayout() {
  const { name } = useRoute();
  const shown = useIsFocused();

  return (
    <OwnTabContext value={iosTabOfGroup(name)}>
      <FailureNoticeBars inFront={shown} />
      <TabStack />
    </OwnTabContext>
  );
}
