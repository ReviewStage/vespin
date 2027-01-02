import { StackSubtitle, useWindowSizeClass, WINDOW_SIZE_CLASS } from "@repo/ui-native";

import { Stack } from "expo-router";
import { memo, useMemo } from "react";
import { type ManagerViews, ManagerViewsSwitch } from "../agents/manager-views.js";
import { useAgentLabel } from "./inbox-screens.js";

export const ManagerViewBar = memo(function ManagerViewBar({
  agentId,
  words,
  views,
}: {
  readonly agentId: string;
  readonly words: string;
  readonly views: ManagerViews | undefined;
}) {
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const { name, face, harness } = useAgentLabel(agentId);

  const options = useMemo(
    () => ({ title: name, headerTitle: name, headerLargeTitleEnabled: false }),
    [name],
  );

  return (
    <>
      <Stack.Screen options={options} />
      <StackSubtitle
        words={words}
        leading={regular}
        face={{ title: name, face, harness, working: false }}
      />
      {views === undefined ? null : (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.View hidesSharedBackground>
            <ManagerViewsSwitch views={views} />
          </Stack.Toolbar.View>
        </Stack.Toolbar>
      )}
    </>
  );
});
