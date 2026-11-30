import { arrayReadingKnown, itemKind, literalsReadingUnknown } from "@repo/wire";
import { Effect, Schema as EffectSchema, Option } from "effect";
import { DEVICE_ARCH, DEVICE_PLATFORM, deviceMachineFields } from "./device-agent-wire.js";
import { RECORDING_FAILURE, RECORDING_LIMITS } from "./recording-wire.js";
import { MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";
import { wireUuidSchema } from "./service-wire.js";

/**
 * machine-command-wire.ts -- a command an agent asked to run on the developer's Mac, as the Mac takes it from the service and hands back what it came to.
 *
 * A command is of a kind (`MACHINE_COMMAND_KIND`): a shell command, or an
 * action on one app through the Mac's computer-use helper. An agent's `run_on_mac` call is queued on the service under the account
 * (`packages/service/src/agents/machine-command.ts`). A signed-in Mac with the
 * setting on holds `GET /api/mac-commands` open, naming in its `kinds`
 * query the kinds it runs beyond `shell`, and is answered with every
 * command of those kinds waiting for the account, each claimed for that
 * Mac as it goes; it runs a shell command in a login shell from the home
 * folder, or an action through its computer-use helper, asking the
 * developer first where its settings say to, and posts what it came to
 * (POST), or posts a refusal for a command it would not run. Every request
 * refuses a key it does not name, as every request frame on this wire does.
 */

export const MACHINE_COMMAND_BOUNDS = {
  /** How long a command runs before it is killed, when the agent names no time. */
  DEFAULT_TIMEOUT_SECONDS: 60,
  /**
   * The longest an agent may ask for: short enough that the voice's
   * ten-minute follow of a brain turn still hears the answer after the
   * queue, the grace, and the model.
   */
  MAX_TIMEOUT_SECONDS: 480,
  /** The most characters of a command the service queues. */
  MAX_COMMAND_CHARS: 100_000,
  /** The most characters of stdout or stderr a result carries; the Mac cuts each to this. */
  MAX_OUTPUT_CHARS: 20_000,
  /**
   * How long an ask stands from the moment the Mac shows it, before the
   * call is answered as not answered. The command's own time to run starts
   * once it is allowed, so a late Allow takes none of it.
   */
  ASK_SECONDS: 300,
  /**
   * The most an ask and the run after it may take together: the workspace
   * MCP function's duration (`WORKSPACE_MCP_FUNCTION`) less the service's
   * grace for the claim and the answer, and room for the store. A command
   * that may run long is asked for that much less (`machineAskSeconds`).
   */
  ASK_AND_RUN_SECONDS: 720,
  /**
   * The most bytes of one result's posted body: an app's window read at
   * every bound (`COMPUTER_BOUNDS`), under the 4.5 MB a function takes. A
   * Mac answers a result past it as not run rather than post it.
   */
  MAX_RESULT_BYTES: 4_000_000,
} as const;

/** How long the Mac's ask for a command that may run `timeoutSeconds` stands: `ASK_SECONDS`, less where the run would leave no room for it. */
export function machineAskSeconds(timeoutSeconds: number): number {
  return Math.min(
    MACHINE_COMMAND_BOUNDS.ASK_SECONDS,
    MACHINE_COMMAND_BOUNDS.ASK_AND_RUN_SECONDS - timeoutSeconds,
  );
}

/**
 * What a command asks the Mac to do. Every Mac that reads runs `shell`, an
 * older one that names no kinds among them; a newer one names the others
 * it runs in its read, and is handed only commands of the kinds it named.
 */
export const MACHINE_COMMAND_KIND = {
  /** A shell command, run in the login shell from the home folder (`run_on_mac`). */
  SHELL: "shell",
  /** One action on one app, run through the Mac's computer-use helper, after the developer allows the app. */
  COMPUTER: "computer",
  /** One app's icon, read through the Mac's computer-use helper, which asks nothing and launches nothing. */
  APP_ICON: "app-icon",
} as const;

export type MachineCommandKind = (typeof MACHINE_COMMAND_KIND)[keyof typeof MACHINE_COMMAND_KIND];

const MACHINE_COMMAND_KINDS: ReadonlySet<string> = new Set(Object.values(MACHINE_COMMAND_KIND));

function isMachineCommandKind(kind: string): kind is MachineCommandKind {
  return MACHINE_COMMAND_KINDS.has(kind);
}

/** The separator between the kinds a read names in its `kinds` query. */
const KIND_SEPARATOR = ",";

/** The kinds a Mac's read names, as its `kinds` query carries them; `shell` goes without saying. */
export function machineCommandKindsQuery(kinds: readonly MachineCommandKind[]): string {
  return kinds.join(KIND_SEPARATOR);
}

/**
 * The kinds a Mac's read may be handed: `shell`, which every Mac runs, and
 * each other kind its query names that this build knows. Note that a kind
 * it does not know is passed over rather than refused, so a newer Mac's
 * read is answered with what this service can queue.
 */
export function machineCommandKindsRead(query: string | undefined): readonly MachineCommandKind[] {
  const named = (query ?? "").split(KIND_SEPARATOR).map((kind) => kind.trim());

  return [...new Set([MACHINE_COMMAND_KIND.SHELL, ...named.filter(isMachineCommandKind)])];
}

const commandTimeout = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: MACHINE_COMMAND_BOUNDS.MAX_TIMEOUT_SECONDS }),
);

/** One shell command waiting for the Mac: its id, the shell text, and how long it may run. */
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

/** What an agent may do to an app through the Mac's computer-use helper, by the helper's own op names. */
export const COMPUTER_ACTION = {
  /** The running apps a person uses, each with its icon. */
  LIST_APPS: "list_apps",
  /** The app's frontmost window as numbered elements and screenshots. */
  GET_APP_STATE: "get_app_state",
  CLICK: "click",
  TYPE_TEXT: "type_text",
  PRESS_KEY: "press_key",
  SCROLL: "scroll",
  DRAG: "drag",
  SET_VALUE: "set_value",
  PERFORM_SECONDARY_ACTION: "perform_secondary_action",
  /** Starts recording the app's window as a video, the agent's cursor drawn over it. */
  RECORD: "record",
  /** Stops the recording and hands its video up (`machineCommandRecordingRequestSchema`). */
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
  /** The most characters of an app's name or bundle id. */
  MAX_APP_CHARS: 255,
  /** The most characters an action types or sets. */
  MAX_TEXT_CHARS: 10_000,
  /** The most characters of a key chord or an action's name. */
  MAX_KEY_CHARS: 64,
  /** The highest element number a state names: the helper numbers at most six hundred. */
  MAX_ELEMENT_INDEX: 9_999,
  /** The farthest a point may stand from a window's corner, in a screenshot's pixels. */
  MAX_COORDINATE: 100_000,
  /** The most a click repeats. */
  MAX_CLICKS: 3,
  /** The most pages a scroll moves. */
  MAX_PAGES: 20,
  /** The most screenshots one state carries: the model's copy and the one kept. */
  MAX_SHOTS: 2,
  /** A screenshot's longest edge, in pixels, at the least and the most. */
  MIN_SHOT_EDGE: 64,
  MAX_SHOT_EDGE: 4_096,
  /**
   * The most base64 characters of one screenshot: a 1.2 MB JPEG, which the
   * helper keeps a window under by stepping its quality, then its size, down.
   * Note that two at this bound, with the elements, the window's title, and
   * the icon at theirs, three bytes to a character where they are not
   * base64, come to under 3.9 MB, so a read at every bound posts under
   * `MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES`.
   */
  MAX_SHOT_CHARS: 1_600_000,
  /** The most base64 characters of an app's icon: a 64px PNG. */
  MAX_ICON_CHARS: 60_000,
  /** The most characters of a state's numbered elements. */
  MAX_ELEMENTS_CHARS: 200_000,
  /** The most apps a list carries. */
  MAX_APPS: 200,
  /**
   * The most base64 characters of every icon one post of a machine's
   * allowed apps carries together, under `MAC_COMMAND_BOUNDS.MAX_RESULT_BYTES`
   * with the names beside them; an app past it is posted by its name alone.
   */
  MAX_LOOKS_ICON_CHARS: 3_000_000,
} as const;

/**
 * What a recording of an app on the Mac is held to: the shared limits
 * (`recording-wire.ts`), and a video small enough that its base64 goes up
 * in one request a function takes, apart from the result, whose own bound
 * a window's read already fills.
 */
export const COMPUTER_RECORDING_BOUNDS = {
  MAX_SECONDS: RECORDING_LIMITS.MAX_SECONDS,
  MAX_BYTES: MAX_REQUEST_DATA_URL_BYTES,
  /** The base64 characters a video at that bound is spelled in: four for every three bytes. */
  MAX_BASE64_CHARS: 4 * Math.ceil(MAX_REQUEST_DATA_URL_BYTES / 3),
} as const;

/** An app as agents and the settings name it: by its bundle id, or its name where it has none. */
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

/** One screenshot a state asks for: its longest edge in pixels and its JPEG quality. */
const computerShotRequestSchema = EffectSchema.Struct({
  edge: EffectSchema.Int.check(
    EffectSchema.isBetween({
      minimum: COMPUTER_BOUNDS.MIN_SHOT_EDGE,
      maximum: COMPUTER_BOUNDS.MAX_SHOT_EDGE,
    }),
  ),
  quality: EffectSchema.Finite.check(EffectSchema.isBetween({ minimum: 0.1, maximum: 1 })),
});

/**
 * The one screenshot an action that can change its app's window asks to be
 * taken of it once the action has settled, for the people watching the
 * agent; none where the service asks for none. Note that a desktop from
 * before it drops the key on read, as an answer ignores one a newer service
 * added, and answers no picture.
 */
const settledShot = EffectSchema.optionalKey(computerShotRequestSchema);

/**
 * One action on one app, as the helper reads it. Note that its fields are
 * spelled as the helper's own (`element_index`, not `elementIndex`), so the
 * Mac hands an action to the helper as it came, and the model's tool, which
 * names them so too, hands its fields on as they came, a click's `target`
 * unwrapped.
 */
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

/**
 * One action waiting for the Mac: its id, the conversation of the agent that
 * asked, which the Mac's Allow once holds an app for, that agent where the
 * conversation is one, whose turn's end puts the agent's cursor away, the
 * action, and how long the developer may take to allow the app and the
 * action to run, together. Note that an older desktop ignores the agent, as
 * an answer ignores a key a newer service added, and its cursor fades on the
 * helper's own clock.
 */
const macComputerCommandSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: EffectSchema.Literal(MACHINE_COMMAND_KIND.COMPUTER),
  conversationId: wireUuidSchema,
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  action: macComputerActionSchema,
  timeoutSeconds: commandTimeout,
});

export type MacComputerCommand = typeof macComputerCommandSchema.Type;

/**
 * One app's icon a reader off the Mac asked for (`hosts.appIcon`), by its
 * bundle id, or its name where it has none: the one app asked for, never a
 * list. Note that no agent and no conversation stand behind it.
 */
const macAppIconCommandSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  kind: EffectSchema.Literal(MACHINE_COMMAND_KIND.APP_ICON),
  app: appName,
  timeoutSeconds: commandTimeout,
});

export type MacAppIconCommand = typeof macAppIconCommandSchema.Type;

/** One command waiting for the Mac, of a kind the service queues. */
export const machineCommandSchema = EffectSchema.Union([
  macShellCommandSchema,
  macComputerCommandSchema,
  macAppIconCommandSchema,
]);

/**
 * What a computer command asks, as the queue keeps it in the text a shell
 * command's command stands in: its conversation, its agent, and its action, as JSON.
 */
const storedComputerRequestSchema = EffectSchema.fromJsonString(
  EffectSchema.Struct({
    conversationId: wireUuidSchema,
    agentId: EffectSchema.optionalKey(wireUuidSchema),
    action: macComputerActionSchema,
  }),
);

const decodeStoredComputerRequest = EffectSchema.decodeUnknownOption(storedComputerRequestSchema);
const encodeStoredComputerRequest = EffectSchema.encodeSync(storedComputerRequestSchema);

/** A command as the queue keeps it: its kind, and what it asks as one text, a shell command's own or a computer request's JSON. */
export interface StoredMachineCommand {
  readonly id: string;
  readonly kind: MachineCommandKind;
  readonly command: string;
  readonly timeoutSeconds: number;
}

/** What a command asks, as the queue keeps it: a shell command's text, an icon's app, or a computer request's JSON. */
export function storedMachineCommandText(command: MachineCommand): string {
  if (command.kind === MACHINE_COMMAND_KIND.SHELL) return command.command;

  if (command.kind === MACHINE_COMMAND_KIND.APP_ICON) return command.app;
  const { conversationId, agentId, action } = command;

  return encodeStoredComputerRequest(
    agentId === undefined ? { conversationId, action } : { conversationId, agentId, action },
  );
}

/** A command the queue kept, read back; none where a computer request no longer reads, which no Mac could run. */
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

/**
 * A kind this build does not know, as a newer service wrote one: read as
 * the kind's name alone, so the Mac refuses that command rather than the
 * whole read. A kind this build knows is refused here, because a known one
 * that fails its own shape is a broken read and not a newer one.
 */
const unknownMachineCommandKindSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((kind) => !isMachineCommandKind(kind)),
).pipe(EffectSchema.brand("UnknownMachineCommandKind"));

/**
 * A shell command as the Mac reads one: with its kind, or without one, as
 * a service from before kinds wrote it, which claimed the command before it
 * answered and so must not have it dropped.
 */
const macShellCommandReadSchema = macShellCommandSchema.mapFields((fields) => ({
  ...fields,
  kind: itemKind(
    fields.kind.pipe(
      EffectSchema.withDecodingDefaultKey(Effect.succeed(MACHINE_COMMAND_KIND.SHELL)),
    ),
  ),
}));

/**
 * An action on an app as the Mac reads one: an action of an op, or naming a
 * word, this build does not know is a command it cannot run, which a list
 * leaves out rather than read as another action.
 */
const macComputerCommandReadSchema = macComputerCommandSchema.mapFields((fields) => ({
  ...fields,
  kind: itemKind(fields.kind),
  action: itemKind(fields.action),
}));

/** A command as the Mac reads one: one of a kind this build knows, or the id and kind alone of one it does not. */
const machineCommandReadSchema = EffectSchema.Union([
  macShellCommandReadSchema,
  macComputerCommandReadSchema,
  macAppIconCommandSchema.mapFields((fields) => ({ ...fields, kind: itemKind(fields.kind) })),
  EffectSchema.Struct({ id: wireUuidSchema, kind: unknownMachineCommandKindSchema }),
]);

export type MachineCommandRead = typeof machineCommandReadSchema.Type;

/**
 * Whether a command the Mac read is a shell command. Note that this is
 * read off the kind alone, which TypeScript cannot narrow on by itself,
 * because an unknown kind is any text but a known one.
 */
export function isMacShellCommand(command: MachineCommandRead): command is MacShellCommand {
  return command.kind === MACHINE_COMMAND_KIND.SHELL;
}

/** Whether a command the Mac read is an action on an app, read off its kind as `isMacShellCommand` reads its. */
export function isMacComputerCommand(command: MachineCommandRead): command is MacComputerCommand {
  return command.kind === MACHINE_COMMAND_KIND.COMPUTER;
}

/** Whether a command the Mac read asks for one app's icon, read off its kind as `isMacShellCommand` reads its. */
export function isMacAppIconCommand(command: MachineCommandRead): command is MacAppIconCommand {
  return command.kind === MACHINE_COMMAND_KIND.APP_ICON;
}

/** The commands claimed for this Mac (GET), none where nothing came while the read was held. */
export const machineCommandsAnswerSchema = EffectSchema.Struct({
  /** A command of a kind this build does not know reads as its id and kind, to refuse; one whose action it does not know is left out. */
  commands: arrayReadingKnown(machineCommandReadSchema),
});

const output = EffectSchema.String.check(
  EffectSchema.isMaxLength(MACHINE_COMMAND_BOUNDS.MAX_OUTPUT_CHARS),
);

/**
 * What a shell command did: its exit code, null where it never exited on
 * its own (killed at its timeout, or never started), what it printed,
 * whether either stream was cut, and whether the timeout killed it.
 */
const macShellResultSchema = EffectSchema.Struct({
  exitCode: EffectSchema.NullOr(EffectSchema.Int),
  stdout: output,
  stderr: output,
  truncated: EffectSchema.Boolean,
  timedOut: EffectSchema.Boolean,
});

export type MacShellResult = typeof macShellResultSchema.Type;

/** The two grants macOS holds against the app for computer use: capturing other apps' windows, and reading and posting input to them. */
export const COMPUTER_PERMISSION = {
  SCREEN_RECORDING: "screen_recording",
  ACCESSIBILITY: "accessibility",
} as const;

export type ComputerPermission = (typeof COMPUTER_PERMISSION)[keyof typeof COMPUTER_PERMISSION];

/** Each grant as macOS's Privacy & Security names it. */
const COMPUTER_PERMISSION_NAME = {
  [COMPUTER_PERMISSION.SCREEN_RECORDING]: "Screen Recording",
  [COMPUTER_PERMISSION.ACCESSIBILITY]: "Accessibility",
} as const satisfies Record<ComputerPermission, string>;

/** Grants as words, as macOS names them: "Screen Recording", or "Screen Recording and Accessibility". */
export function computerPermissionsNamed(permissions: readonly ComputerPermission[]): string {
  return permissions.map((permission) => COMPUTER_PERMISSION_NAME[permission]).join(" and ");
}

/**
 * How a call that ran nothing came to run nothing, as data beside the
 * words the model reads, so the transcript names each case in its own
 * words: the developer's answer to an ask, no answer to it in time, or no
 * word back from the machine at all. A refusal of another kind names none.
 */
export const MACHINE_REFUSAL = {
  /** The developer denied the ask. */
  DECLINED: "declined",
  /** No one answered the ask before it closed. */
  UNANSWERED: "unanswered",
  /** The machine never said what the command came to, so it may or may not have run. */
  NO_ANSWER: "no-answer",
} as const;

export type MachineRefusal = (typeof MACHINE_REFUSAL)[keyof typeof MACHINE_REFUSAL];

export const machineRefusalSchema = EffectSchema.Literals(Object.values(MACHINE_REFUSAL));

/**
 * A command the Mac would not run, such as one of a kind it cannot run, and
 * why, in words the agent can act on; for an action refused because the Mac
 * lacks a grant it needs, those grants too, so the transcript can offer the
 * place they are turned on; and for an ask that was declined or went
 * unanswered, which (`outcome`). Note that a service older than `outcome`
 * refuses the key, which the service, deployed first, never is.
 */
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

/** One app as the helper names it: its name, its bundle id, its icon as a 64px PNG, and whether agents are refused it. */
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

/** One screenshot of a window, as base64 JPEG, at the size the state asked for. */
const computerShotSchema = EffectSchema.Struct({
  width: pixels,
  height: pixels,
  jpeg: EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_SHOT_CHARS)),
});

export type ComputerShot = typeof computerShotSchema.Type;

/**
 * A recording stopped: how long it ran, the size of its video, and its
 * bytes, which went up apart from the result
 * (`machineCommandRecordingRequestSchema`).
 */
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

/** A share of a window's width or height from its top left: 0 at its left or top edge, 1 at its right or bottom. */
const windowShare = EffectSchema.Finite.check(EffectSchema.isBetween({ minimum: 0, maximum: 1 }));

/**
 * Where the agent's cursor stands on the Mac once an action lands, or as a
 * read leaves it, as a share of the window the app's last read captured, so
 * it lands on the same spot of that read's picture at any size it is drawn.
 */
const computerCursorSchema = EffectSchema.Struct({
  xFraction: windowShare,
  yFraction: windowShare,
});

export type ComputerCursor = typeof computerCursorSchema.Type;

/** What an action came to: the apps listed, an app's window read, the action done on its app, or a recording stopped, or why it came to no video. */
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
  // Note that an action names the app it acted on, as the Mac described it before asking, so its row wears the app's icon, and carries the window as it settled where the action asked for it and the helper could take it.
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

/** What an action on an app came to, under a key of its own so it is never read as a shell result. */
const macComputerResultSchema = EffectSchema.Struct({ computer: computerOutcomeSchema });

export type MacComputerResult = typeof macComputerResultSchema.Type;

/**
 * One app's icon as the Mac drew it, a 64px PNG in base64, under a key of
 * its own so it is never read as another kind's result; none where the Mac
 * holds no such app.
 */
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

export type MacAppIconResult = typeof macAppIconResultSchema.Type;

/** What a command came to: what a shell command or an action did, an app's icon, or why the Mac ran nothing. */
export const machineCommandResultSchema = EffectSchema.Union([
  macShellResultSchema,
  macComputerResultSchema,
  macAppIconResultSchema,
  machineCommandRefusalSchema,
]);

export type MachineCommandResult = typeof machineCommandResultSchema.Type;

/** One command's result, posted by the Mac that claimed it (POST). */
export const machineCommandSettleRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  result: machineCommandResultSchema,
});

/**
 * A stopped recording's video, posted by the Mac that claimed its command
 * before it posts the result (POST): an H.264 MP4 whose index stands ahead
 * of its media, as base64, kept beside the command until its call reads it.
 */
export const machineCommandRecordingRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  mp4: EffectSchema.String.check(
    EffectSchema.isMinLength(1),
    EffectSchema.isMaxLength(COMPUTER_RECORDING_BOUNDS.MAX_BASE64_CHARS),
  ),
});

/** A video the service kept (POST). */
export const machineCommandRecordingAnswerSchema = EffectSchema.Struct({
  kept: EffectSchema.Literal(true),
});

/** A result the service kept (POST). */
export const machineCommandSettledAnswerSchema = EffectSchema.Struct({
  settled: EffectSchema.Literal(true),
});

/**
 * Whether an agent's command runs on a Mac: never, after the developer
 * allows it, or always. The Mac's own setting and the service's copy for
 * its device name the same three. Note that the order is the menu's, from
 * least freedom to most.
 */
export const MACHINE_COMMAND_MODE = {
  /** The Mac takes no commands. */
  NEVER: "never",
  /** Each command is shown to the developer first, and runs only once they allow it. */
  ASK: "ask",
  /** Any command from any of the account's agents runs without asking. */
  ALWAYS: "always",
} as const;

export type MachineCommandMode = (typeof MACHINE_COMMAND_MODE)[keyof typeof MACHINE_COMMAND_MODE];

export const MACHINE_COMMAND_MODE_LIST: readonly MachineCommandMode[] =
  Object.values(MACHINE_COMMAND_MODE);

export const machineCommandModeSchema = EffectSchema.Literals(MACHINE_COMMAND_MODE_LIST);

/**
 * Why a call reached no machine, as its refusal names it beside the words
 * the model reads (`why`), so the transcript can say it in its own words
 * and offer the machines that could take it (`others`). Note that a
 * refusal the Mac itself answers, as a developer's Deny, names none.
 */
export const MACHINE_UNREACHED = {
  /** The machine has not listened lately: off, asleep, or not running the app. */
  OFFLINE: "offline",
  /** The machine's owner does not let this task's or Manager's agents use their machines. */
  NOT_LET: "not-let",
  /** The machine is set to Never, so it runs no terminal command. */
  COMMANDS_NEVER: "commands-never",
  /** The machine's switch that lets agents use its apps is off, so it takes no computer use. */
  APPS_OFF: "apps-off",
  /** The agent's default machine was removed, or its owner no longer lets the task's agents use it. */
  DEFAULT_GONE: "default-gone",
  /** The call named a machine this task's agents may not use. */
  UNKNOWN_MACHINE: "unknown-machine",
  /** The call named no machine, its agent picked none, and its owner has no default machine. */
  NO_MACHINE: "no-machine",
  /** A terminal command for the machine a local agent runs on itself. No longer sent; kept for the transcripts and released clients that still read it. */
  OWN_SHELL: "own-shell",
} as const;

export type MachineUnreached = (typeof MACHINE_UNREACHED)[keyof typeof MACHINE_UNREACHED];

/**
 * One command the Mac heard of over Realtime, claimed by its id (POST), as
 * the device it joined as, where it did: a device claims what was queued
 * for it or for none, a Mac naming none only what was queued for none.
 */
export const machineCommandClaimRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  deviceId: EffectSchema.optionalKey(wireUuidSchema),
});

/** The command claimed for this Mac, to run; `not-found` where another Mac took it, its call withdrew it, or it waited too long. */
export const machineCommandClaimAnswerSchema = EffectSchema.Struct({
  /** A command of a kind this build does not know reads as its id and kind, as the waiting list reads it, to refuse. */
  command: machineCommandReadSchema,
});

/** That the service counts this Mac listening now, for the kinds it named (POST). */
export const machineCommandListeningAnswerSchema = EffectSchema.Struct({
  listening: EffectSchema.Literal(true),
});

/**
 * A machine's own say over agents' terminal commands and computer use, as
 * the service keeps it for the device: how commands run there, the same
 * three modes its own setting names, the apps agents use there without
 * asking, by bundle id, or by name where an app has none, and whether
 * agents may use its apps at all, its own switch beside the mode. Note
 * that the switch is absent from a desktop older than it, whose join and
 * writes leave the service's as it stands, and from a service older than
 * it, or one that holds none for the device yet.
 */
export const machineDeviceSettingsSchema = EffectSchema.Struct({
  commandMode: machineCommandModeSchema,
  alwaysAllowedApps: EffectSchema.Array(appName).check(
    EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APPS),
  ),
  computerUse: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MachineDeviceSettings = typeof machineDeviceSettingsSchema.Type;

/**
 * This Mac joining as the device its commands are claimed by (POST): the
 * id it keeps for the account, and its name, platform and architecture,
 * which create the device under the account where the account never had
 * the id, which machine it runs on as its host names one
 * (`deviceMachineFields`), so two installs on one Mac can be told for one,
 * and its own settings as it holds them, which the service keeps
 * only where it holds none for the device yet, so a machine carries them up
 * once and reads the service's from then on.
 */
export const machineDeviceJoinRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  name: EffectSchema.String.check(EffectSchema.isMinLength(1), EffectSchema.isMaxLength(200)),
  platform: EffectSchema.Literals(Object.values(DEVICE_PLATFORM)),
  arch: EffectSchema.Literals(Object.values(DEVICE_ARCH)),
  ...deviceMachineFields,
  settings: machineDeviceSettingsSchema,
});

export type MachineDeviceJoinRequest = typeof machineDeviceJoinRequestSchema.Type;

/** The device's settings as the service keeps them once it joined; `not-found` where another account holds the id. */
export const machineDeviceJoinAnswerSchema = EffectSchema.Struct({
  settings: EffectSchema.Struct({
    ...machineDeviceSettingsSchema.fields,
    /** A mode this build does not know reads as Ask, which runs nothing the developer has not allowed. */
    commandMode: literalsReadingUnknown(MACHINE_COMMAND_MODE_LIST, MACHINE_COMMAND_MODE.ASK),
  }),
});

/** The device's settings as the member changed them on it (POST); `not-found` where the account holds no such device. */
export const machineDeviceSettingsRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  settings: machineDeviceSettingsSchema,
});

/**
 * An app a machine always allows, as the machine names and draws it: by the
 * bundle id it is allowed by, or its name where it has none, its display
 * name, and its icon as a 64px PNG in base64 where the machine drew one.
 */
export const allowedAppLookSchema = EffectSchema.Struct({
  app: appName,
  name: appName,
  iconPng: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_ICON_CHARS)),
  ),
});

export type AllowedAppLook = typeof allowedAppLookSchema.Type;

/**
 * How the device names and draws the apps it always allows, as it holds
 * them now (POST), so a window off the machine lists them by name and icon;
 * `not-found` where the account holds no such device. Each post stands for
 * every app the device allows, so one it no longer allows goes with it.
 */
export const machineDeviceAppLooksRequestSchema = EffectSchema.Struct({
  deviceId: wireUuidSchema,
  looks: EffectSchema.Array(allowedAppLookSchema).check(
    EffectSchema.isMaxLength(COMPUTER_BOUNDS.MAX_APPS),
  ),
});

/** That the service keeps the device's settings as written (POST). */
export const machineDeviceSettingsAnswerSchema = EffectSchema.Struct({
  saved: EffectSchema.Literal(true),
});
