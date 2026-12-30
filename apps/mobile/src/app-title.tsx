import type { ConnectAgent } from "@repo/features/write-via";
import { StackTitleMenu } from "@repo/ui-native";

export function appTitle(title: string, app: ConnectAgent) {
  return {
    title,
    headerTitle: () => (
      <StackTitleMenu
        title={title}
        menu={undefined}
        face={{ face: undefined, app, working: false }}
      />
    ),
  };
}
