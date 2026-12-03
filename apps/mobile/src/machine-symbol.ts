import { DEVICE_PLATFORM, type DevicePlatform } from "@repo/features/device-agent-wire";
import { GLYPH, type Glyph } from "@repo/ui-native";

export const PLATFORM_SYMBOL = {
  [DEVICE_PLATFORM.DARWIN]: GLYPH.MAC,
  [DEVICE_PLATFORM.LINUX]: GLYPH.HOST,
} as const satisfies Record<DevicePlatform, Glyph>;
