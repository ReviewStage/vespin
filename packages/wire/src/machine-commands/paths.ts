export const MACHINE_COMMAND_PATH = {
  ALL: "/api/mac-commands",
  CLAIM: "/api/mac-commands/claim",
  LISTENING: "/api/mac-commands/listening",
  DEVICE: "/api/mac-commands/device",
  DEVICE_SETTINGS: "/api/mac-commands/device/settings",
  DEVICE_APP_LOOKS: "/api/mac-commands/device/app-looks",
  RECORDING: "/api/mac-commands/recording",
  ASK: "/api/mac-commands/asks",
  ASK_CLOSE: "/api/mac-commands/asks/close",
  ASK_LAPSE: "/api/mac-commands/asks/lapse",
} as const;
