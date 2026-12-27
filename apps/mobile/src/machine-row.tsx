import { DEVICE_STANDING } from "@repo/features/agent-wire";
import type { DevicePlatform } from "@repo/features/device-agent-wire";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import {
  DEVICE_STANDING_TONE,
  type HostStanding,
  MACHINE_STANDING_WORDS,
} from "@repo/features/machines-settings-words";
import { NoteRow } from "@repo/ui-native";
import { PLATFORM_SYMBOL } from "./machine-symbol.js";

export function MachineRow({
  label,
  platform,
  standing,
  onPress,
}: {
  readonly label: string;
  readonly platform: DevicePlatform;
  readonly standing: HostStanding;
  readonly onPress?: (() => void) | undefined;
}) {
  const words = MACHINE_STANDING_WORDS[standing];
  const dotSaysIt = standing === DEVICE_STANDING.ONLINE || standing === DEVICE_STANDING.OFFLINE;

  return (
    <NoteRow
      symbol={PLATFORM_SYMBOL[platform]}
      status={{ tone: DEVICE_STANDING_TONE[standing], words }}
      words={label}
      detail={DEVICE_PLATFORM_NAME[platform]}
      line={dotSaysIt ? undefined : words}
      onPress={onPress}
    />
  );
}
