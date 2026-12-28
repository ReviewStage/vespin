import { Group } from "@expo/ui/swift-ui";
import { tint } from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { HostedRoom } from "./hosted-views.js";
import { RowHost } from "./row-host.js";
import { useColors } from "./tokens/colors.js";

export function Island({
  room,
  children,
}: {
  readonly room?: number | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <RowHost>
      <Group modifiers={[tint(colors.TEXT)]}>
        {room === undefined ? children : <HostedRoom width={room}>{children}</HostedRoom>}
      </Group>
    </RowHost>
  );
}
