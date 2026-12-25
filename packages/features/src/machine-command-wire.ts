import { arrayReadingKnown, itemKind, literalsReadingUnknown, readingUnknownAs } from "@repo/wire";
import { Effect, Schema as EffectSchema, Option } from "effect";
import { deviceMachineFields, machineSignUpFields } from "./device-agent-wire.js";
import { RECORDING_FAILURE, RECORDING_LIMITS } from "./recording-wire.js";
import { MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";
import { wireUuidSchema } from "./service-wire.js";

export const MACHINE_COMMAND_BOUNDS = {
  DEFAULT_TIMEOUT_SECONDS: 60,
  MAX_TIMEOUT_SECONDS: 480,
  MAX_COMMAND_CHARS: 100_000,
  MAX_OUTPUT_CHARS: 20_000,
  ASK_SECONDS: 300,
  ASK_AND_RUN_SECONDS: 720,
  MAX_RESULT_BYTES: 4_000_000,
} as const;

export function machineAskSeconds(timeoutSeconds: number): number {
  return Math.min(
    MACHINE_COMMAND_BOUNDS.ASK_SECONDS,
    MACHINE_COMMAND_BOUNDS.ASK_AND_RUN_SECONDS - timeoutSeconds,
  );
}

export const MACHINE_COMMAND_KIND = {
  SHELL: "shell",
  COMPUTER: "computer",
  APP_ICON: "app-icon",
} as const;

export type MachineCommandKind = (typeof MACHINE_COMMAND_KIND)[keyof typeof MACHINE_COMMAND_KIND];

const MACHINE_COMMAND_KINDS: ReadonlySet<string> = new Set(Object.values(MACHINE_COMMAND_KIND));

function isMachineCommandKind(kind: string): kind is MachineCommandKind {
  return MACHINE_COMMAND_KINDS.has(kind);
}

const KIND_SEPARATOR = ",";

export function machineCommandKindsQuery(kinds: readonly MachineCommandKind[]): string {
  return kinds.join(KIND_SEPARATOR);
}

export function machineCommandKindsRead(query: string | undefined): readonly MachineCommandKind[] {
  const named = (query ?? "").split(KIND_SEPARATOR).map((kind) => kind.trim());

  return [...new Set([MACHINE_COMMAND_KIND.SHELL, ...named.filter(isMachineCommandKind)])];
}

const commandTimeout = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: MACHINE_COMMAND_BOUNDS.MAX_TIMEOUT_SECONDS }),
);

const macShellCommandSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: EffectSchema.Literal(MACHINE_COMMAND_KIND.SHELL),
  command: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_COMMAND_CHARS),
  ),
  timeoutSeconds: commandTimeout,
});

export type MacShellCommand = typeof macShellCommandSchema.Type;

export const COMPUTER_ACTION = {
  LIST_APPS: "list_apps",
  GET_APP_STATE: "get_app_state",
  CLICK: "click",
  TYPE_TEXT: "type_text",
  PRESS_KEY: "press_key",
  SCROLL: "scroll",
  DRAG: "drag",
  SET_VALUE: "set_value",
  PERFORM_SECONDARY_ACTION: "perform_secondary_action",
  RECORD: "record",
  MARK: "mark",
  STOP_RECORDING: "stop_recording",
} as const;

export type ComputerAction = (typeof COMPUTER_ACTION)[keyof typeof COMPUTER_ACTION];

export const COMPUTER_MOUSE_BUTTON = { LEFT: "left", RIGHT: "right", MIDDLE: "middle" } as const;

export const COMPUTER_SCROLL_DIRECTION = {
  UP: "up",
  DOWN: "down",
  LEFT: "left",
  RIGHT: "right",
} as const;

export const COMPUTER_BOUNDS = {
  MAX_APP_CHARS: 255,
  MAX_TEXT_CHARS: 10_000,
  MAX_KEY_CHARS: 64,
  MAX_ELEMENT_INDEX: 9_999,
  MAX_COORDINATE: 100_000,
  MAX_CLICKS: 3,
  MAX_PAGES: 20,
  MAX_SHOTS: 2,
  MIN_SHOT_EDGE: 64,
  MAX_SHOT_EDGE: 4_096,
  MAX_SHOT_CHARS: 1_600_000,
  MAX_ICON_CHARS: 60_000,
  MAX_ELEMENTS_CHARS: 200_000,
  MAX_APPS: 200,
  MAX_LOOKS_ICON_CHARS: 3_000_000,
} as const;

export const COMPUTER_RECORDING_BOUNDS = {
  MAX_SECONDS: RECORDING_LIMITS.MAX_SECONDS,
  MAX_BYTES: MAX_REQUEST_DATA_URL_BYTES,
  MAX_BASE64_CHARS: 4 * Math.ceil(MAX_REQUEST_DATA_URL_BYTES / 3),
} as const;

export const appName = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APP_CHARS),
);

const elementIndex = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 0, maximum: COMPUTER_BOUNDS.MAX_ELEMENT_INDEX }),
);

const coordinate = EffectSchema.Finite.check(
  EffectSchema.isBetween({
    minimum: -COMPUTER_BOUNDS.MAX_COORDINATE,
    maximum: COMPUTER_BOUNDS.MAX_COORDINATE,
  }),
);

const typed = EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_TEXT_CHARS));

const keyName = EffectSchema.String.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_KEY_CHARS),
);

const computerShotRequestSchema = EffectSchema.Struct({
  edge: EffectSchema.Int.check(
    EffectSchema.isBetween({
      minimum: COMPUTER_BOUNDS.MIN_SHOT_EDGE,
      maximum: COMPUTER_BOUNDS.MAX_SHOT_EDGE,
    }),
  ),
  quality: EffectSchema.Finite.check(EffectSchema.isBetween({ minimum: 0.1, maximum: 1 })),
});

const settledShot = EffectSchema.optionalKey(computerShotRequestSchema);

export const macComputerActionSchema = EffectSchema.Union([
  EffectSchema.Struct({ op: EffectSchema.Literal(COMPUTER_ACTION.LIST_APPS) }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.GET_APP_STATE),
    app: appName,
    shots: EffectSchema.Array(computerShotRequestSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_SHOTS),
    ),
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.CLICK),
    app: appName,
    shot: settledShot,
    element_index: EffectSchema.optionalKey(elementIndex),
    x: EffectSchema.optionalKey(coordinate),
    y: EffectSchema.optionalKey(coordinate),
    click_count: EffectSchema.optionalKey(
      EffectSchema.Int.check(
        EffectSchema.isBetween({ minimum: 1, maximum: COMPUTER_BOUNDS.MAX_CLICKS }),
      ),
    ),
    mouse_button: EffectSchema.optionalKey(
      EffectSchema.Literals(Object.values(COMPUTER_MOUSE_BUTTON)),
    ),
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.TYPE_TEXT),
    app: appName,
    shot: settledShot,
    text: typed.check(EffectSchema.isMinLength(1)),
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.PRESS_KEY),
    app: appName,
    shot: settledShot,
    key: keyName,
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.SCROLL),
    app: appName,
    shot: settledShot,
    element_index: EffectSchema.optionalKey(elementIndex),
    direction: EffectSchema.optionalKey(
      EffectSchema.Literals(Object.values(COMPUTER_SCROLL_DIRECTION)),
    ),
    pages: EffectSchema.optionalKey(
      EffectSchema.Finite.check(
        EffectSchema.isBetween({ minimum: 0, maximum: COMPUTER_BOUNDS.MAX_PAGES }),
      ),
    ),
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.DRAG),
    app: appName,
    shot: settledShot,
    from_x: coordinate,
    from_y: coordinate,
    to_x: coordinate,
    to_y: coordinate,
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.SET_VALUE),
    app: appName,
    shot: settledShot,
    element_index: elementIndex,
    value: typed,
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.PERFORM_SECONDARY_ACTION),
    app: appName,
    shot: settledShot,
    element_index: elementIndex,
    action: keyName,
  }),
  EffectSchema.Struct({
    op: EffectSchema.Literal(COMPUTER_ACTION.RECORD),
    app: appName,
    max_seconds: EffectSchema.Int.check(
      EffectSchema.isBetween({ minimum: 1, maximum: COMPUTER_RECORDING_BOUNDS.MAX_SECONDS }),
    ),
    max_bytes: EffectSchema.Int.check(
      EffectSchema.isBetween({ minimum: 1, maximum: COMPUTER_RECORDING_BOUNDS.MAX_BYTES }),
    ),
  }),
  EffectSchema.Struct({ op: EffectSchema.Literal(COMPUTER_ACTION.STOP_RECORDING) }),
]);

export type MacComputerAction = typeof macComputerActionSchema.Type;

const macComputerCommandSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: EffectSchema.Literal(MACHINE_COMMAND_KIND.COMPUTER),
  conversationId: wireUuidSchema,
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  action: macComputerActionSchema,
  timeoutSeconds: commandTimeout,
});

export type MacComputerCommand = typeof macComputerCommandSchema.Type;

const macAppIconCommandSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: EffectSchema.Literal(MACHINE_COMMAND_KIND.APP_ICON),
  app: appName,
  timeoutSeconds: commandTimeout,
});

export type MacAppIconCommand = typeof macAppIconCommandSchema.Type;

export const machineCommandSchema = EffectSchema.Union([
  macShellCommandSchema,
  macComputerCommandSchema,
  macAppIconCommandSchema,
]);

const storedComputerRequestSchema = EffectSchema.fromJsonString(
  EffectSchema.Struct({
    conversationId: wireUuidSchema,
    agentId: EffectSchema.optionalKey(wireUuidSchema),
    action: macComputerActionSchema,
  }),
);

const decodeStoredComputerRequest = EffectSchema.decodeUnknownOption(storedComputerRequestSchema);
const encodeStoredComputerRequest = EffectSchema.encodeSync(storedComputerRequestSchema);

export interface StoredMachineCommand {
  readonly id: string;
  readonly kind: MachineCommandKind;
  readonly command: string;
  readonly timeoutSeconds: number;
}

export function storedMachineCommandText(command: MachineCommand): string {
  if (command.kind === MACHINE_COMMAND_KIND.SHELL) return command.command;

  if (command.kind === MACHINE_COMMAND_KIND.APP_ICON) return command.app;
  const { conversationId, agentId, action } = command;

  return encodeStoredComputerRequest(
    agentId === undefined ? { conversationId, action } : { conversationId, agentId, action },
  );
}

export function machineCommandOfStored(stored: StoredMachineCommand): MachineCommand | undefined {
  const { id, kind, command, timeoutSeconds } = stored;

  if (kind === MACHINE_COMMAND_KIND.SHELL) return { id, kind, command, timeoutSeconds };

  if (kind === MACHINE_COMMAND_KIND.APP_ICON) return { id, kind, app: command, timeoutSeconds };

  return Option.match(decodeStoredComputerRequest(command), {
    onNone: () => undefined,
    onSome: ({ conversationId, agentId, action }) =>
      agentId === undefined
        ? { id, kind, conversationId, action, timeoutSeconds }
        : { id, kind, conversationId, agentId, action, timeoutSeconds },
  });
}

export type MachineCommand = typeof machineCommandSchema.Type;

const unknownMachineCommandKindSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((kind) => !isMachineCommandKind(kind)),
).pipe(EffectSchema.brand("UnknownMachineCommandKind"));

const macShellCommandReadSchema = macShellCommandSchema.mapFields((fields) => ({
  ...fields,
  kind: itemKind(
    fields.kind.pipe(
      EffectSchema.withDecodingDefaultKey(Effect.succeed(MACHINE_COMMAND_KIND.SHELL)),
    ),
  ),
}));

const macComputerCommandReadSchema = macComputerCommandSchema.mapFields((fields) => ({
  ...fields,
  kind: itemKind(fields.kind),
  action: itemKind(fields.action),
}));

const machineCommandReadSchema = EffectSchema.Union([
  macShellCommandReadSchema,
  macComputerCommandReadSchema,
  macAppIconCommandSchema.mapFields((fields) => ({ ...fields, kind: itemKind(fields.kind) })),
  EffectSchema.Struct({ id: wireUuidSchema, kind: unknownMachineCommandKindSchema }),
]);

export type MachineCommandRead = typeof machineCommandReadSchema.Type;

export function isMacShellCommand(command: MachineCommandRead): command is MacShellCommand {
  return command.kind === MACHINE_COMMAND_KIND.SHELL;
}

export function isMacComputerCommand(command: MachineCommandRead): command is MacComputerCommand {
  return command.kind === MACHINE_COMMAND_KIND.COMPUTER;
}

export function isMacAppIconCommand(command: MachineCommandRead): command is MacAppIconCommand {
  return command.kind === MACHINE_COMMAND_KIND.APP_ICON;
}

export const machineCommandsAnswerSchema = EffectSchema.Struct({
  commands: arrayReadingKnown(machineCommandReadSchema),
});

const output = EffectSchema.String.check(
  EffectSchema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_OUTPUT_CHARS),
);

const macShellResultSchema = EffectSchema.Struct({
  exitCode: EffectSchema.NullOr(EffectSchema.Int),
  stdout: output,
  stderr: output,
  truncated: EffectSchema.Boolean,
  timedOut: EffectSchema.Boolean,
});

export type MacShellResult = typeof macShellResultSchema.Type;

export const COMPUTER_PERMISSION = {
  SCREEN_RECORDING: "screen_recording",
  ACCESSIBILITY: "accessibility",
} as const;

export type ComputerPermission = (typeof COMPUTER_PERMISSION)[keyof typeof COMPUTER_PERMISSION];

const COMPUTER_PERMISSION_NAME = {
  [COMPUTER_PERMISSION.SCREEN_RECORDING]: "Screen Recording",
  [COMPUTER_PERMISSION.ACCESSIBILITY]: "Accessibility",
} as const satisfies Record<ComputerPermission, string>;

export function computerPermissionsNamed(permissions: readonly ComputerPermission[]): string {
  return permissions.map((permission) => COMPUTER_PERMISSION_NAME[permission]).join(" and ");
}

export const MACHINE_REFUSAL = {
  DECLINED: "declined",
  UNANSWERED: "unanswered",
  NO_ANSWER: "no-answer",
} as const;

export type MachineRefusal = (typeof MACHINE_REFUSAL)[keyof typeof MACHINE_REFUSAL];

export const machineRefusalSchema = EffectSchema.Literals(Object.values(MACHINE_REFUSAL));

const machineCommandRefusalSchema = EffectSchema.Struct({
  refused: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_OUTPUT_CHARS),
  ),
  outcome: EffectSchema.optionalKey(machineRefusalSchema),
  missingPermissions: EffectSchema.optionalKey(
    EffectSchema.Array(EffectSchema.Literals(Object.values(COMPUTER_PERMISSION))).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(Object.values(COMPUTER_PERMISSION).length),
    ),
  ),
});

export type MachineCommandRefusal = typeof machineCommandRefusalSchema.Type;

const computerAppSchema = EffectSchema.Struct({
  name: appName,
  bundleId: EffectSchema.optionalKey(appName),
  iconPng: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS)),
  ),
  refused: EffectSchema.Boolean,
});

export type ComputerApp = typeof computerAppSchema.Type;

const pixels = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: COMPUTER_BOUNDS.MAX_SHOT_EDGE }),
);

const computerShotSchema = EffectSchema.Struct({
  width: pixels,
  height: pixels,
  jpeg: EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_SHOT_CHARS)),
});

export type ComputerShot = typeof computerShotSchema.Type;

const computerRecordedSchema = EffectSchema.Struct({
  seconds: EffectSchema.Finite.check(
    EffectSchema.isBetween({ minimum: 0, maximum: COMPUTER_RECORDING_BOUNDS.MAX_SECONDS + 1 }),
  ),
  width: pixels,
  height: pixels,
  byteCount: EffectSchema.Int.check(
    EffectSchema.isBetween({ minimum: 1, maximum: COMPUTER_RECORDING_BOUNDS.MAX_BYTES }),
  ),
});

const windowShare = EffectSchema.Finite.check(EffectSchema.isBetween({ minimum: 0, maximum: 1 }));

const computerCursorSchema = EffectSchema.Struct({
  xFraction: windowShare,
  yFraction: windowShare,
});

export type ComputerCursor = typeof computerCursorSchema.Type;

const computerOutcomeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    apps: EffectSchema.Array(computerAppSchema).check(
      EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APPS),
    ),
  }),
  EffectSchema.Struct({
    app: computerAppSchema,
    window: EffectSchema.Struct({
      title: EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_TEXT_CHARS)),
      x: EffectSchema.Finite,
      y: EffectSchema.Finite,
      width: EffectSchema.Finite,
      height: EffectSchema.Finite,
    }),
    elements: EffectSchema.String.check(
      EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ELEMENTS_CHARS),
    ),
    truncated: EffectSchema.Boolean,
    shots: EffectSchema.Array(computerShotSchema).check(
      EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_SHOTS),
    ),
    cursor: EffectSchema.optionalKey(computerCursorSchema),
  }),
  EffectSchema.Struct({
    done: keyName,
    app: EffectSchema.optionalKey(computerAppSchema),
    cursor: EffectSchema.optionalKey(computerCursorSchema),
    shot: EffectSchema.optionalKey(computerShotSchema),
  }),
  EffectSchema.Struct({ recorded: computerRecordedSchema }),
  EffectSchema.Struct({ unrecorded: EffectSchema.Literals(Object.values(RECORDING_FAILURE)) }),
]);

export type ComputerOutcome = typeof computerOutcomeSchema.Type;

const macComputerResultSchema = EffectSchema.Struct({ computer: computerOutcomeSchema });

export type MacComputerResult = typeof macComputerResultSchema.Type;

const macAppIconResultSchema = EffectSchema.Struct({
  appIcon: EffectSchema.Struct({
    iconPng: EffectSchema.optionalKey(
      EffectSchema.String.check(
        EffectSchema.isMinLength(1),
        EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS),
      ),
    ),
  }),
});

export const machineCommandResultSchema = EffectSchema.Union([
  macShellResultSchema,
  macComputerResultSchema,
  macAppIconResultSchema,
  machineCommandRefusalSchema,
]);

export type MachineCommandResult = typeof machineCommandResultSchema.Type;

export const machineCommandSettleRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  result: machineCommandResultSchema,
});

export const machineCommandRecordingRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  mp4: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(COMPUTER_RECORDING_BOUNDS.MAX_BASE64_CHARS),
  ),
});

export const machineCommandRecordingAnswerSchema = EffectSchema.Struct({
  kept: EffectSchema.Literal(true),
});

export const machineCommandSettledAnswerSchema = EffectSchema.Struct({
  settled: EffectSchema.Literal(true),
});

export const MACHINE_COMMAND_MODE = {
  NEVER: "never",
  ASK: "ask",
  ALWAYS: "always",
} as const;

export type MachineCommandMode = (typeof MACHINE_COMMAND_MODE)[keyof typeof MACHINE_COMMAND_MODE];

export const MACHINE_COMMAND_MODE_LIST: readonly MachineCommandMode[] =
  Object.values(MACHINE_COMMAND_MODE);

export const machineCommandModeSchema = EffectSchema.Literals(MACHINE_COMMAND_MODE_LIST);

export const MACHINE_USAGE_BOUNDS = { MIN_PERCENT: 0, MAX_PERCENT: 100 } as const;

const usagePercent = EffectSchema.Int.check(
  EffectSchema.isBetween({
    minimum: MACHINE_USAGE_BOUNDS.MIN_PERCENT,
    maximum: MACHINE_USAGE_BOUNDS.MAX_PERCENT,
  }),
);

export const machineUsageSchema = EffectSchema.Struct({
  cpu: usagePercent,
  memory: usagePercent,
});

export type MachineUsage = typeof machineUsageSchema.Type;

export const MACHINE_UNREACHED = {
  OFFLINE: "offline",
  NO_COMMANDS: "no-commands",
  NOT_LET: "not-let",
  COMMANDS_NEVER: "commands-never",
  APPS_OFF: "apps-off",
  DEFAULT_GONE: "default-gone",
  UNKNOWN_MACHINE: "unknown-machine",
  NO_MACHINE: "no-machine",
  NO_MAC: "no-mac",
  OWN_SHELL: "own-shell",
} as const;

export type MachineUnreached = (typeof MACHINE_UNREACHED)[keyof typeof MACHINE_UNREACHED];

export const machineCommandClaimRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  deviceId: EffectSchema.optionalKey(wireUuidSchema),
});

export const machineCommandClaimAnswerSchema = EffectSchema.Struct({
  command: readingUnknownAs(EffectSchema.NullOr(machineCommandReadSchema), null),
});

export const machineCommandListeningAnswerSchema = EffectSchema.Struct({
  listening: EffectSchema.Literal(true),
});

export const machineDeviceSettingsSchema = EffectSchema.Struct({
  commandMode: machineCommandModeSchema,
  alwaysAllowedApps: EffectSchema.Array(appName).check(
    EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APPS),
  ),
  computerUse: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MachineDeviceSettings = typeof machineDeviceSettingsSchema.Type;

export const machineDeviceJoinRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  ...machineSignUpFields,
  ...deviceMachineFields,
  settings: machineDeviceSettingsSchema,
});

export type MachineDeviceJoinRequest = typeof machineDeviceJoinRequestSchema.Type;

export const machineDeviceJoinAnswerSchema = EffectSchema.Struct({
  settings: EffectSchema.Struct({
    ...machineDeviceSettingsSchema.fields,
    commandMode: literalsReadingUnknown(MACHINE_COMMAND_MODE_LIST, MACHINE_COMMAND_MODE.ASK),
  }),
});

export const machineDeviceSettingsRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  settings: machineDeviceSettingsSchema,
});

export const allowedAppLookSchema = EffectSchema.Struct({
  app: appName,
  name: appName,
  iconPng: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS)),
  ),
});

export type AllowedAppLook = typeof allowedAppLookSchema.Type;

export const machineDeviceAppLooksRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  looks: EffectSchema.Array(allowedAppLookSchema).check(
    EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APPS),
  ),
});

export const machineDeviceSettingsAnswerSchema = EffectSchema.Struct({
  saved: EffectSchema.Literal(true),
});
