import { iosTabOfGroup } from "@repo/features/ios-app-links";
import { FailureNoticeBars, FrozenWhenHidden } from "@repo/ui-native";
import { useIsFocused, useRoute } from "expo-router";
import { useCallback, useEffect } from "react";
import { sinceLaunch } from "../../../../launch-phases.js";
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

  const onStage = useCallback(
    (stage: string) =>
      console.log(`[tab-diag] ${name} ${stage} ${Math.round(sinceLaunch() ?? -1)}`),
    [name],
  );

  useEffect(() => {
    onStage("layoutMounted");

    return () => onStage("layoutUnmounted");
  }, [onStage]);

  useEffect(() => {
    onStage(shown ? "focused" : "unfocused");
  }, [shown, onStage]);

  useEffect(() => {
    onStage(prepared ? "prepared" : "unprepared");
  }, [prepared, onStage]);

  return (
    <OwnTabContext value={iosTabOfGroup(name)}>
      <FailureNoticeBars inFront={shown} />
      <FrozenWhenHidden shown={shown} prepared={prepared} onPrepared={onPrepared} onStage={onStage}>
        <TabStack />
      </FrozenWhenHidden>
    </OwnTabContext>
  );
}
