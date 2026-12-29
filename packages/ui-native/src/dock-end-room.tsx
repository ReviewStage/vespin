import { Spacer } from "@expo/ui/swift-ui";
import {
  frame,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
} from "@expo/ui/swift-ui/modifiers";
import { useDockRoom } from "./glass-bar.js";

export function DockEndRoom() {
  const room = useDockRoom();

  if (room === 0) return null;

  return (
    <Spacer
      modifiers={[
        frame({ height: room }),
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        listRowSeparator("hidden"),
      ]}
    />
  );
}
