import type { DatabaseServices } from "@repo/database/core/query";
import { desktopDriverOf } from "@repo/database/models/agent-desktop-drivers";
import {
  appendRecordingMark,
  clearRecordingSession,
  startRecordingSession,
  takeRecordingSessionMarks,
} from "@repo/database/models/agent-recording-sessions";
import { readAgentHeaderOfConversation } from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  CONVERSATION_MEDIA_TYPE,
  PICTURE_OMISSION,
} from "@repo/features/conversation-picture-wire";
import {
  COMPUTER_ACTION,
  COMPUTER_BOUNDS,
  COMPUTER_MOUSE_BUTTON,
  COMPUTER_RECORDING_BOUNDS,
  COMPUTER_SCROLL_DIRECTION,
  type ComputerAction,
  type ComputerApp,
  type ComputerCursor,
  type ComputerOutcome,
  type ComputerShot,
  MACHINE_COMMAND_KIND,
  type MacComputerAction,
  macComputerActionSchema,
} from "@repo/features/machine-command-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import {
  RECORDING_FAILURE,
  RECORDING_LIMITS,
  RECORDING_MARK_KIND,
  type RecordingFailure,
  type RecordingMark,
  type RecordingMarkInput,
  recordingCaptionSchema,
  recordingMarkInputSchema,
  recordingMarkNoteSchema,
} from "@repo/features/recording-wire";
import { mp4Dimensions, webmDimensions } from "@repo/features/video-signature";
import { isRecord, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Data, DateTime, Effect, Option, Predicate, Result, Schema } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { type KeptPictureNote, keepPictureNote } from "../storage/attachment-keeps.js";
import { reserveAttachmentUpload, withAttachmentUploads } from "../storage/attachment-uploads.js";
import { RECORDING_START_EXIT } from "./browser/sandbox-recorder.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { COMMAND_DESCRIPTION } from "./command-description.js";
import { createElementsSnapshotCache } from "./computer-elements-diff.js";
import {
  DESKTOP_BUTTON_EDGE,
  DESKTOP_ELECTRON_FLAGS,
  DESKTOP_REFUSAL,
  type DesktopPoint,
  DesktopRefused,
  type DesktopUnreachable,
  type DesktopWindow,
  SANDBOX_DESKTOP,
  SandboxDesktop,
  type SandboxDesktopService,
} from "./desktop/sandbox-desktop.js";
import {
  askMachine,
  MACHINE_COMMAND_STATUS,
  MACHINE_INPUT,
  type MachineCommandAnswer,
  machineCommandNotRun,
  routedCall,
  SLACK_TEAMMATE_MACHINE_REFUSAL,
} from "./machine-command.js";
import { keepRecording, RECORDING_WORDS, recordingTooLarge } from "./recording-keep.js";
import { clampRecordingMarks } from "./recording-marks.js";
import { heardSlackTeammateOrUnread } from "./slack-teammate-turn.js";

const COMPUTER_TOOL_TIMEOUT_SECONDS = 120;
const MAC_RECORDING_MAX_SECONDS = 120;
const ELEMENTS_SNAPSHOTS = createElementsSnapshotCache();

const COMPUTER_SHOTS = {
  MODEL: { edge: 1280, quality: 0.7 },
  KEPT: { edge: 2560, quality: 0.8 },
} as const;

const SETTLING_ACTIONS: ReadonlySet<string> = new Set([
  COMPUTER_ACTION.CLICK,
  COMPUTER_ACTION.TYPE_TEXT,
  COMPUTER_ACTION.PRESS_KEY,
  COMPUTER_ACTION.SCROLL,
  COMPUTER_ACTION.DRAG,
  COMPUTER_ACTION.SET_VALUE,
  COMPUTER_ACTION.PERFORM_SECONDARY_ACTION,
]);

const elementIndexValue = Schema.Int.check(
  Schema.isBetween({ minimum: 0, maximum: COMPUTER_BOUNDS.MAX_ELEMENT_INDEX }),
);

const coordinateValue = (words: string) =>
  describeWire(
    Schema.Finite.check(
      Schema.isBetween({
        minimum: -COMPUTER_BOUNDS.MAX_COORDINATE,
        maximum: COMPUTER_BOUNDS.MAX_COORDINATE,
      }),
    ),
    words,
  );

const coordinate = (words: string) => Schema.optionalKey(coordinateValue(words));

const coordinatePoint = Schema.Finite.check(
  Schema.isBetween({
    minimum: -COMPUTER_BOUNDS.MAX_COORDINATE,
    maximum: COMPUTER_BOUNDS.MAX_COORDINATE,
  }),
);

const clickTarget = describeWire(
  Schema.Union([
    Schema.Struct({ element_index: elementIndexValue }),
    Schema.Struct({ x: coordinatePoint, y: coordinatePoint }),
  ]),
  "Where click presses: {element_index} for an element by the number the app's last " +
    "get_app_state gave it, or {x, y} for a point in the pixels of its last screenshot.",
);

const COMPUTER_MACHINE = { SANDBOX: "sandbox" } as const;

const SANDBOX_DISPLAY = `:${SANDBOX_DESKTOP.DISPLAY}`;

const MACHINE_DEFAULT =
  "this agent's machine a member picked in its composer, else the Mac you run on, else the " +
  "default Mac of your task's assignee.";

const COMPUTER_MACHINE_INPUT = describeWire(
  MACHINE_INPUT,
  `Where to act: "${COMPUTER_MACHINE.SANDBOX}" for your own cloud sandbox's desktop, or a ` +
    "Mac by its id or its name, as list_machines lists them. Leave it out for the default: " +
    `your sandbox's desktop where you run in one, else ${MACHINE_DEFAULT}`,
);

const MAC_COMPUTER_MACHINE_INPUT = describeWire(
  MACHINE_INPUT,
  "Where to act: a Mac by its id or its name, as list_machines lists them. Leave it out for " +
    `the default: ${MACHINE_DEFAULT}`,
);

const COMPUTER_FIELDS = {
  action: describeWire(
    Schema.Literals(Object.values(COMPUTER_ACTION)),
    "What to do, with only the fields it takes, as each field's own words name them; a call " +
      "naming another is refused. " +
      "get_app_state reads an app's window; record films it as a video, mark annotates the " +
      "running recording, and stop_recording stops and keeps it, with an optional caption.",
  ),
  app: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(COMPUTER_BOUNDS.MAX_APP_CHARS)),
      'The app, by its name or bundle id, such as "Simulator" or "com.apple.iphonesimulator". ' +
        "Every action but list_apps, mark, and stop_recording names one.",
    ),
  ),
  target: Schema.optionalKey(clickTarget),
  element_index: Schema.optionalKey(
    describeWire(
      elementIndexValue,
      "The element set_value or perform_secondary_action acts on, or scroll optionally does, " +
        "by the number the app's last get_app_state gave it.",
    ),
  ),
  click_count: Schema.optionalKey(
    describeWire(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: COMPUTER_BOUNDS.MAX_CLICKS })),
      "How many times click presses, 2 for a double-click; 1 when left out.",
    ),
  ),
  mouse_button: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(COMPUTER_MOUSE_BUTTON)),
      "Which button click presses; left when left out.",
    ),
  ),
  text: Schema.optionalKey(
    describeWire(
      Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(COMPUTER_BOUNDS.MAX_TEXT_CHARS),
      ),
      `What type_text types into the app's focused element, or the one-line label (at most ${RECORDING_LIMITS.MARK_TEXT_MAX_CHARS} characters) for mark.`,
    ),
  ),
  kind: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(RECORDING_MARK_KIND)),
      'For mark: "chapter" for a section title, or "step" for a single action.',
    ),
  ),
  note: Schema.optionalKey(recordingMarkNoteSchema),
  key: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(COMPUTER_BOUNDS.MAX_KEY_CHARS)),
      'What press_key presses, xdotool-style, such as "Return", "Tab", or "super+c".',
    ),
  ),
  direction: Schema.optionalKey(
    describeWire(
      Schema.Literals(Object.values(COMPUTER_SCROLL_DIRECTION)),
      "Which way scroll moves; down when left out.",
    ),
  ),
  pages: Schema.optionalKey(
    describeWire(
      Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: COMPUTER_BOUNDS.MAX_PAGES })),
      "How far scroll moves, in pages; 1 when left out.",
    ),
  ),
  from_x: coordinate("Where drag starts, in the last screenshot's pixels."),
  from_y: coordinate("Where drag starts, in the last screenshot's pixels."),
  to_x: coordinate("Where drag ends, in the last screenshot's pixels."),
  to_y: coordinate("Where drag ends, in the last screenshot's pixels."),
  value: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMaxLength(COMPUTER_BOUNDS.MAX_TEXT_CHARS)),
      "What set_value sets a settable element to.",
    ),
  ),
  secondary_action: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(COMPUTER_BOUNDS.MAX_KEY_CHARS)),
      "Which of the element's secondary actions perform_secondary_action performs, as its " +
        'state names them, such as "AXShowMenu".',
    ),
  ),
  caption: Schema.optionalKey(recordingCaptionSchema),
  full: Schema.optionalKey(
    describeWire(
      Schema.Boolean,
      "For get_app_state: pass true to return the full accessibility tree instead of a diff from the previous read.",
    ),
  ),
  description: COMMAND_DESCRIPTION,
};

const COMPUTER_INPUT = Schema.Struct({
  ...COMPUTER_FIELDS,
  machine: Schema.optionalKey(COMPUTER_MACHINE_INPUT),
});

const MAC_COMPUTER_INPUT = Schema.Struct({
  ...COMPUTER_FIELDS,
  machine: Schema.optionalKey(MAC_COMPUTER_MACHINE_INPUT),
});

type ComputerInput = typeof COMPUTER_INPUT.Type;

type ActionField = Exclude<keyof ComputerInput, "action" | "description" | "machine">;

interface ActionFields {
  readonly needs: readonly ActionField[];
  readonly may: readonly ActionField[];
}

const ACTION_FIELDS = {
  [COMPUTER_ACTION.LIST_APPS]: { needs: [], may: [] },
  [COMPUTER_ACTION.GET_APP_STATE]: { needs: ["app"], may: ["full"] },
  [COMPUTER_ACTION.CLICK]: { needs: ["app", "target"], may: ["click_count", "mouse_button"] },
  [COMPUTER_ACTION.TYPE_TEXT]: { needs: ["app", "text"], may: [] },
  [COMPUTER_ACTION.PRESS_KEY]: { needs: ["app", "key"], may: [] },
  [COMPUTER_ACTION.SCROLL]: { needs: ["app"], may: ["element_index", "direction", "pages"] },
  [COMPUTER_ACTION.DRAG]: { needs: ["app", "from_x", "from_y", "to_x", "to_y"], may: [] },
  [COMPUTER_ACTION.SET_VALUE]: { needs: ["app", "element_index", "value"], may: [] },
  [COMPUTER_ACTION.PERFORM_SECONDARY_ACTION]: {
    needs: ["app", "element_index", "secondary_action"],
    may: [],
  },
  [COMPUTER_ACTION.RECORD]: { needs: ["app"], may: [] },
  [COMPUTER_ACTION.MARK]: { needs: ["kind", "text"], may: ["note"] },
  [COMPUTER_ACTION.STOP_RECORDING]: { needs: [], may: ["caption"] },
} as const satisfies Record<ComputerAction, ActionFields>;

const isActionField = (key: string): key is ActionField =>
  key !== "action" && key !== "description" && key !== "machine" && key in COMPUTER_INPUT.fields;

const isComputerAction = Schema.is(Schema.Literals(Object.values(COMPUTER_ACTION)));

const readInput = readEither(COMPUTER_INPUT);
const readAction = readEither(macComputerActionSchema);
const readMarkInput = readEither(recordingMarkInputSchema);

function fieldWords(field: ActionField): string {
  return field === "target" ? "`target` ({element_index} or {x, y})" : `\`${field}\``;
}

function listed(fields: readonly ActionField[]): string {
  const words = fields.map(fieldWords);
  const last = words.pop();

  if (last === undefined) return "";

  if (words.length === 0) return last;

  return `${words.join(", ")}${words.length > 1 ? "," : ""} and ${last}`;
}

function takes(action: ComputerAction): string {
  const { needs, may }: ActionFields = ACTION_FIELDS[action];

  if (needs.length === 0 && may.length === 0) return `${action} takes no other field.`;

  if (may.length === 0) return `${action} takes ${listed(needs)}.`;

  if (needs.length === 0) return `${action} may take ${listed(may)}.`;

  return `${action} takes ${listed(needs)}, and may take ${listed(may)}.`;
}

const NAME_AN_ACTION =
  `Not run: name the \`action\`, one of ${Object.values(COMPUTER_ACTION).join(", ")}, ` +
  "with only the fields that action takes.";

function unreadable(input: UnparsedWireValue, path: readonly (string | number)[]): string {
  const [field] = path;
  const action = isRecord(input) ? input.action : undefined;

  if (field === undefined || field === "action" || !isComputerAction(action)) return NAME_AN_ACTION;
  const named = String(field);

  const why =
    named in COMPUTER_INPUT.fields
      ? `\`${path.join(".")}\` is not a value it takes`
      : `computer has no field \`${named}\``;

  return `Not run: ${why}. ${takes(action)}`;
}

function misfit(input: ComputerInput): string | undefined {
  const { needs, may }: ActionFields = ACTION_FIELDS[input.action];
  const missing = needs.filter((field) => input[field] === undefined);

  const extra = Object.keys(input)
    .filter(isActionField)
    .filter((field) => !needs.includes(field) && !may.includes(field));

  if (missing.length === 0 && extra.length === 0) return undefined;

  const why = [
    missing.length === 0 ? undefined : `${input.action} needs ${listed(missing)}`,
    extra.length === 0 ? undefined : `${input.action} takes no ${listed(extra)}`,
  ].filter(Predicate.isNotUndefined);

  return `Not run: ${why.join(", and ")}. ${takes(input.action)}`;
}

const COMPUTER_TOOL_REFUSAL = {
  UNAVAILABLE: "Not run: the developer's Mac could not be found. The call may be made again.",
  NO_SANDBOX:
    "Not run: you run in no cloud sandbox, so you have no desktop of your own; leave " +
    "`machine` out, or name a Mac.",
  ELEMENTS:
    "Not run: your sandbox's desktop numbers no elements, so it takes no element_index, " +
    "set_value, or perform_secondary_action. Act on a point instead, by its x and y in the " +
    "pixels of the app's last get_app_state screenshot.",
  NO_WINDOW: "list_apps lists the desktop's windows by id, class, and title.",
  AGAIN: "The call may be made again.",
  DRIVEN:
    "Not run: a member is driving your sandbox's desktop from its Desktop tab. Wait until " +
    "they hand it back, then call again, or ask them what they need. list_apps and " +
    "stop_recording still run.",
  UNCHECKED:
    "Not run: whether a member is driving your sandbox's desktop could not be read. " +
    "The call may be made again.",
} as const;

const COMPUTER_WORDS = {
  ACTS:
    "It reads the window as a screenshot and acts on it. Start with list_apps or get_app_state, and read the app again after you act: a " +
    "click answers that it was sent, not that the app took it. ",
  SANDBOX:
    `Your sandbox's desktop (machine "${COMPUTER_MACHINE.SANDBOX}", the default) is the Linux ` +
    `display ${SANDBOX_DISPLAY}, started on your first call. Launch apps on it yourself from ` +
    `your shell with DISPLAY=${SANDBOX_DISPLAY}, and an Electron app with ` +
    `${DESKTOP_ELECTRON_FLAGS.join(" ")}; list_apps lists its windows, and \`app\` names one by ` +
    "its id, class, or title. It works by points in the pixels of the app's last screenshot " +
    "alone: element numbers, set_value, and perform_secondary_action are refused " +
    "there, and record films the whole display, the named app brought to the front. ",
  MAC_ELEMENTS:
    "get_app_state also numbers the window's elements, which change as it does: act on an " +
    "element by its number from the app's last get_app_state rather than on a point, since an " +
    "app in the background, a browser above all, may drop a click at a point. An app not " +
    "running is opened behind the developer's windows. " +
    "Their Mac asks them the first time an agent uses each app, and where they decline the " +
    "call answers `not-run`; agents are never offered terminals, password managers, System " +
    `Settings, or ${PRODUCT_NAME}. `,
  RECORD_INTRO:
    "To show the developer a flow you drove, the iOS Simulator on their Mac above all, ",
  RECORD_FULL:
    "record it: record starts a video of the app's window, your cursor drawn on it, " +
    `up to ${COMPUTER_RECORDING_BOUNDS.MAX_SECONDS} seconds and across calls, mark annotates ` +
    "it, and stop_recording stops it and keeps it in your transcript, where it plays. ",
  RECORD_AS_BROWSER:
    "record it as with browser: here record films the app's window, your cursor drawn on it, " +
    `up to ${COMPUTER_RECORDING_BOUNDS.MAX_SECONDS} seconds. `,
  RECORD_STOP:
    "It stops by itself once its time runs out, and stop_recording still keeps it then; name " +
    "in its machine the id record's answer named, where it named one.",
  RECORD_PATH:
    " Its answer names the path the video stays at on your machine until your next recording, " +
    "by which you can post it to a thread, or says why it has none.",
} as const;

function macLastWords(browser: boolean): string {
  return (
    "Reach for their Mac last, after an integration's tools" +
    `${browser ? ", run_on_mac, and browser for localhost and public pages" : " and run_on_mac"}: ` +
    "use it for what only " +
    "an app's window there shows or takes, such as a page in their own signed-in browser. "
  );
}

const MAC_COMPUTER_TOOL = {
  name: AGENT_TOOL.COMPUTER,
  description:
    "See and use one app's window on the developer's own Mac, in the background while they " +
    "keep working. " +
    COMPUTER_WORDS.ACTS +
    COMPUTER_WORDS.MAC_ELEMENTS +
    macLastWords(false) +
    COMPUTER_WORDS.RECORD_INTRO +
    COMPUTER_WORDS.RECORD_FULL +
    COMPUTER_WORDS.RECORD_STOP +
    COMPUTER_WORDS.RECORD_PATH,
  inputSchema: MAC_COMPUTER_INPUT,
} as const;

function sandboxComputerToolOf(browser: boolean) {
  return {
    name: AGENT_TOOL.COMPUTER,
    description:
      "See and use one app's window, on your own cloud sandbox's desktop or the developer's " +
      "own Mac. " +
      COMPUTER_WORDS.ACTS +
      COMPUTER_WORDS.SANDBOX +
      "On the developer's Mac, it works in the background while they keep working, and " +
      COMPUTER_WORDS.MAC_ELEMENTS +
      macLastWords(browser) +
      COMPUTER_WORDS.RECORD_INTRO +
      (browser
        ? COMPUTER_WORDS.RECORD_AS_BROWSER + COMPUTER_WORDS.RECORD_STOP
        : COMPUTER_WORDS.RECORD_FULL + COMPUTER_WORDS.RECORD_STOP + COMPUTER_WORDS.RECORD_PATH),
    inputSchema: COMPUTER_INPUT,
  } as const;
}

export const COMPUTER_TOOL = sandboxComputerToolOf(false);

const SANDBOX_COMPUTER_TOOL = sandboxComputerToolOf(true);

export function computerToolOf(standing: { readonly sandbox: boolean; readonly browser: boolean }) {
  if (!standing.sandbox) return MAC_COMPUTER_TOOL;

  return standing.browser ? SANDBOX_COMPUTER_TOOL : COMPUTER_TOOL;
}

function markInputOf(input: ComputerInput): Result.Result<RecordingMarkInput, string> {
  const refused = misfit(input);

  if (refused !== undefined) return Result.fail(refused);

  if (input.kind === undefined || input.text === undefined) {
    return Result.fail(`Not run: ${takes(COMPUTER_ACTION.MARK)}`);
  }

  const read = readMarkInput({
    kind: input.kind,
    text: input.text,
    ...(input.note === undefined ? undefined : { note: input.note }),
  });

  if (Result.isSuccess(read)) return Result.succeed(read.success);

  return Result.fail(
    input.kind === RECORDING_MARK_KIND.CHAPTER && input.note !== undefined
      ? "Not run: chapter marks take no `note`; only step marks take `note`."
      : `Not run: mark takes \`kind\` ("chapter" or "step"), one-line \`text\` of at most ${RECORDING_LIMITS.MARK_TEXT_MAX_CHARS} characters, and optionally \`note\` for step marks.`,
  );
}

function actionOf(input: ComputerInput): Result.Result<MacComputerAction, string> {
  const refused = misfit(input);

  if (refused !== undefined) return Result.fail(refused);

  const {
    action,
    secondary_action,
    target,
    caption: _caption,
    full: _full,
    description: _description,
    machine: _machine,
    ...fields
  } = input;

  const read = readAction({
    op: action,
    ...fields,
    ...target,
    ...(secondary_action === undefined ? undefined : { action: secondary_action }),
    ...(action === COMPUTER_ACTION.GET_APP_STATE
      ? { shots: [COMPUTER_SHOTS.MODEL, COMPUTER_SHOTS.KEPT] }
      : undefined),
    ...(SETTLING_ACTIONS.has(action) ? { shot: COMPUTER_SHOTS.KEPT } : undefined),
    ...(action === COMPUTER_ACTION.RECORD
      ? {
          max_seconds: MAC_RECORDING_MAX_SECONDS,
          max_bytes: COMPUTER_RECORDING_BOUNDS.MAX_BYTES,
        }
      : undefined),
  });

  return Result.isSuccess(read)
    ? Result.succeed(read.success)
    : Result.fail(`Not run: ${takes(action)}`);
}

function kept(
  transcript: ConversationTarget,
  base64: string,
): Effect.Effect<KeptPictureNote, never, DatabaseServices> {
  return keptBytes(transcript, new Uint8Array(Buffer.from(base64, "base64")));
}

function keptBytes(
  transcript: ConversationTarget,
  bytes: Uint8Array,
): Effect.Effect<KeptPictureNote, never, DatabaseServices> {
  return keepPictureNote(transcript, bytes).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(
      (): KeptPictureNote => ({ omitted: PICTURE_OMISSION.LIMIT, byteCount: bytes.byteLength }),
    ),
  );
}

const SHOWN_MEDIA_TYPE = "image/jpeg";

type ComputerRan = { readonly status: typeof MACHINE_COMMAND_STATUS.RAN } & object;

function namedApp(
  transcript: ConversationTarget,
  app: ComputerApp,
): Effect.Effect<object, never, DatabaseServices> {
  const { iconPng, ...named } = app;

  if (iconPng === undefined) return Effect.succeed(named);

  return Effect.map(kept(transcript, iconPng), (icon) => ({ ...named, icon }));
}

type ActedOutcome = Exclude<
  ComputerOutcome,
  { readonly recorded: unknown } | { readonly unrecorded: unknown }
>;

function cursorOf(outcome: { readonly cursor?: ComputerCursor }): object | undefined {
  return outcome.cursor === undefined ? undefined : { cursor: outcome.cursor };
}

function watchedOf(
  transcript: ConversationTarget,
  shot: ComputerShot | undefined,
): Effect.Effect<object | undefined, never, DatabaseServices> {
  if (shot === undefined || shot.jpeg === "") return Effect.succeed(undefined);

  return Effect.map(kept(transcript, shot.jpeg), (note) =>
    "picture" in note ? { watched: { kept: note } } : undefined,
  );
}

interface ElementsDiffContext {
  readonly scope: string;
  readonly machineId: string;
  readonly full: boolean;
  readonly nowMs: number;
}

function answeredOutcome(
  transcript: ConversationTarget,
  outcome: ActedOutcome,
  diffContext: ElementsDiffContext,
): Effect.Effect<ComputerRan, never, DatabaseServices> {
  const ran = { status: MACHINE_COMMAND_STATUS.RAN };

  if ("done" in outcome) {
    const acted = outcome.app;

    const done =
      outcome.done === COMPUTER_ACTION.RECORD
        ? { done: outcome.done, maxSeconds: MAC_RECORDING_MAX_SECONDS }
        : { done: outcome.done, ...cursorOf(outcome) };

    return Effect.gen(function* () {
      const app = acted === undefined ? undefined : { app: yield* namedApp(transcript, acted) };
      const watched = yield* watchedOf(transcript, outcome.shot);

      return { ...ran, ...done, ...app, ...watched };
    });
  }

  if ("apps" in outcome) {
    const apps = outcome.apps.map(({ iconPng: _icon, ...app }) => app);

    return Effect.succeed({ ...ran, apps });
  }

  const [first, second]: readonly (ComputerShot | undefined)[] = outcome.shots;
  const shown = first?.jpeg === "" ? undefined : first;
  const full = second?.jpeg === "" ? undefined : second;

  return Effect.gen(function* () {
    const app = yield* namedApp(transcript, outcome.app);
    const keptShot = full === undefined ? undefined : yield* kept(transcript, full.jpeg);

    const rendered = ELEMENTS_SNAPSHOTS.record({
      scope: diffContext.scope,
      machineId: diffContext.machineId,
      app: outcome.app.bundleId ?? outcome.app.name,
      windowTitle: outcome.window.title,
      elements: outcome.elements,
      full: diffContext.full,
      nowMs: diffContext.nowMs,
    });

    return {
      ...ran,
      app,
      window: outcome.window,
      elements: rendered.elements,
      ...(rendered.diff ? { elementsDiff: true } : undefined),
      truncated: outcome.truncated,
      ...cursorOf(outcome),
      ...(shown === undefined
        ? undefined
        : {
            screenshot: {
              width: shown.width,
              height: shown.height,
              mime: SHOWN_MEDIA_TYPE,
              data: shown.jpeg,
            },
          }),
      ...(keptShot === undefined ? undefined : { kept: keptShot }),
    };
  });
}

const COMPUTER_RECORDING_REFUSAL = {
  ...RECORDING_WORDS,
  [RECORDING_FAILURE.EMPTY]: "the app drew nothing while it was recorded",
  [RECORDING_FAILURE.UNREACHABLE]: "the recorder could not reach the app's window",
  [RECORDING_FAILURE.TOO_LARGE]: recordingTooLarge(COMPUTER_RECORDING_BOUNDS.MAX_BYTES),
} as const satisfies Record<RecordingFailure | "UNKEPT", string>;

function stopOn(machine: { readonly id: string; readonly name: string }): string {
  return `Stop it with stop_recording and machine "${machine.id}" (${machine.name}), where it runs.`;
}

function noRecordingOn(machine: { readonly name: string }): string {
  return (
    `no recording of this conversation runs on ${machine.name}: if you started one on another ` +
    "machine, call stop_recording again with the id its record answered in machine; otherwise " +
    "start one with record"
  );
}

function recordingNotRun(words: string): MachineCommandAnswer {
  return machineCommandNotRun(`Not run: ${words}.`);
}

const SAVED_RECORDING_NAME = "recordings/computer-recording.mp4";

const UNSAVED_RECORDING =
  "The video could not be saved where you can post it from, so it plays in your transcript " +
  "alone; call stop_recording again to try once more.";

function savedForPosting(
  sandbox: InboxSandboxDoor | undefined,
  bytes: Uint8Array,
): Effect.Effect<{ readonly path: string } | { readonly unsaved: string }> {
  if (sandbox === undefined) return Effect.succeed({ unsaved: UNSAVED_RECORDING });

  return Effect.tryPromise(async () => {
    const door = await sandbox();

    if (door.writeFile === undefined) throw new Error("the sandbox door writes no file");

    return door.writeFile({ name: SAVED_RECORDING_NAME, contents: bytes });
  }).pipe(
    Effect.map((path) => ({ path })),
    Effect.orElseSucceed(() => ({ unsaved: UNSAVED_RECORDING })),
  );
}

function keptMacRecording(
  transcript: ConversationTarget,
  recorded: { readonly seconds: number },
  bytes: Uint8Array | undefined,
  caption: string | undefined,
  marks: readonly RecordingMark[],
  sandbox: InboxSandboxDoor | undefined,
): Effect.Effect<MachineCommandAnswer | ComputerRan, never, DatabaseServices> {
  if (bytes === undefined) return Effect.succeed(recordingNotRun(RECORDING_WORDS.UNKEPT));
  const dimensions = mp4Dimensions(bytes);

  if (dimensions === undefined) {
    return Effect.succeed(recordingNotRun(COMPUTER_RECORDING_REFUSAL[RECORDING_FAILURE.ENCODER]));
  }

  return Effect.gen(function* () {
    const saved = yield* savedForPosting(sandbox, bytes);
    const path = "path" in saved ? saved.path : undefined;

    const kept = yield* Effect.result(
      keepRecording(
        transcript,
        { bytes, contentType: CONVERSATION_MEDIA_TYPE.MP4, ...dimensions, marks },
        { seconds: recorded.seconds, caption, path },
      ),
    );

    if (Result.isFailure(kept)) return recordingNotRun(kept.failure);
    const ran = { status: MACHINE_COMMAND_STATUS.RAN, ...kept.success };

    return "unsaved" in saved ? { ...ran, unsaved: saved.unsaved } : ran;
  });
}

const DESKTOP_RECORDING_REFUSAL = {
  NO_ENCODER: "your sandbox carries no video encoder, so its desktop cannot be recorded",
  NOT_STARTED: "the recorder could not grab your sandbox's desktop; try record again",
} as const;

const DESKTOP_COMPUTER = {
  SHOT_MEDIA_TYPE: "image/png",
  SCROLL_TICKS_PER_PAGE: 5,
} as const;

class DesktopPointOutside extends Data.TaggedError("DesktopPointOutside")<{
  readonly box: DesktopBox;
}> {
  override get message(): string {
    return (
      `the point lies outside the app's window, which is now ${this.box.width} by ` +
      `${this.box.height} pixels: read the app again with get_app_state and act on a point in ` +
      "its new screenshot"
    );
  }
}

type DesktopFailure = DesktopUnreachable | DesktopRefused | DesktopPointOutside;

interface DesktopScene {
  readonly desktop: SandboxDesktopService;
  readonly sessionId: string;
  readonly window: DesktopWindow;
}

interface DesktopBox extends DesktopPoint {
  readonly width: number;
  readonly height: number;
}

function namesElement(input: ComputerInput): boolean {
  return (
    input.action === COMPUTER_ACTION.SET_VALUE ||
    input.action === COMPUTER_ACTION.PERFORM_SECONDARY_ACTION ||
    input.element_index !== undefined ||
    (input.target !== undefined && "element_index" in input.target)
  );
}

function desktopMisfit(input: ComputerInput): string | undefined {
  return namesElement(input) ? COMPUTER_TOOL_REFUSAL.ELEMENTS : undefined;
}

function windowClasses(window: DesktopWindow): readonly string[] {
  const whole = window.wmClass.toLowerCase();

  return [whole, ...whole.split(".")];
}

function windowNamed(windows: readonly DesktopWindow[], app: string): DesktopWindow | undefined {
  const named = app.toLowerCase();

  return (
    windows.find((window) => window.id.toLowerCase() === named) ??
    windows.find((window) => windowClasses(window).includes(named)) ??
    windows.find((window) => window.title.toLowerCase() === named) ??
    windows.find((window) => window.title.toLowerCase().includes(named))
  );
}

function sceneOf(
  desktop: SandboxDesktopService,
  sessionId: string,
  app: string,
): Effect.Effect<DesktopScene, DesktopFailure> {
  return Effect.gen(function* () {
    const window = windowNamed(yield* desktop.listWindows(sessionId), app);

    if (window === undefined) {
      return yield* Effect.fail(
        new DesktopRefused({ reason: DESKTOP_REFUSAL.NO_WINDOW, subject: app }),
      );
    }

    yield* desktop.activate(sessionId, window.id);

    return { desktop, sessionId, window };
  });
}

function windowBox(scene: DesktopScene): Effect.Effect<DesktopBox, DesktopFailure> {
  return Effect.map(
    scene.desktop.screenshot(scene.sessionId, scene.window.id),
    (shot) => shot.bounds,
  );
}

function pixel(x: number, y: number): DesktopPoint {
  return { x: Math.round(x), y: Math.round(y) };
}

function onScreen(box: DesktopBox, at: DesktopPoint): DesktopPoint {
  return { x: box.x + at.x, y: box.y + at.y };
}

function inWindow(
  box: DesktopBox,
  points: readonly DesktopPoint[],
): Effect.Effect<void, DesktopPointOutside> {
  const inside = points.every(({ x, y }) => x >= 0 && y >= 0 && x < box.width && y < box.height);

  return inside ? Effect.void : Effect.fail(new DesktopPointOutside({ box }));
}

function share(part: number, whole: number): number {
  return whole <= 0 ? 0 : Math.min(1, Math.max(0, part / whole));
}

function cursorIn(box: DesktopBox, x: number, y: number): ComputerCursor {
  return { xFraction: share(x, box.width), yFraction: share(y, box.height) };
}

function desktopApp(window: DesktopWindow) {
  return { name: window.title === "" ? window.wmClass : window.title, window: window.id };
}

function desktopClick(
  scene: DesktopScene,
  box: DesktopBox,
  action: Extract<MacComputerAction, { readonly op: typeof COMPUTER_ACTION.CLICK }>,
): Effect.Effect<ComputerCursor | undefined, DesktopFailure> {
  const { x, y } = action;

  if (x === undefined || y === undefined) return Effect.succeed(undefined);
  const button = action.mouse_button ?? COMPUTER_MOUSE_BUTTON.LEFT;
  const point = pixel(x, y);
  const at = onScreen(box, point);
  const clicked = scene.desktop.click(scene.sessionId, at, button, action.click_count ?? 1);

  return inWindow(box, [point]).pipe(
    Effect.andThen(clicked),
    Effect.as(cursorIn(box, point.x, point.y)),
  );
}

function desktopScroll(
  scene: DesktopScene,
  box: DesktopBox,
  action: Extract<MacComputerAction, { readonly op: typeof COMPUTER_ACTION.SCROLL }>,
): Effect.Effect<ComputerCursor, DesktopFailure> {
  const middle = { x: box.width / 2, y: box.height / 2 };
  const ticks = Math.round((action.pages ?? 1) * DESKTOP_COMPUTER.SCROLL_TICKS_PER_PAGE);
  const direction = action.direction ?? COMPUTER_SCROLL_DIRECTION.DOWN;
  const at = onScreen(box, middle);
  const scrolled = scene.desktop.scroll(scene.sessionId, at, direction, ticks);

  return Effect.as(ticks === 0 ? Effect.void : scrolled, cursorIn(box, middle.x, middle.y));
}

function desktopDrag(
  scene: DesktopScene,
  box: DesktopBox,
  action: Extract<MacComputerAction, { readonly op: typeof COMPUTER_ACTION.DRAG }>,
): Effect.Effect<ComputerCursor, DesktopFailure> {
  const { desktop, sessionId } = scene;
  const start = pixel(action.from_x, action.from_y);
  const end = pixel(action.to_x, action.to_y);
  const from = onScreen(box, start);
  const to = onScreen(box, end);
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const left = COMPUTER_MOUSE_BUTTON.LEFT;

  const dragged = Effect.gen(function* () {
    yield* desktop.mouseButton(sessionId, from, left, DESKTOP_BUTTON_EDGE.DOWN);
    yield* desktop.moveMouse(sessionId, middle);
    yield* desktop.moveMouse(sessionId, to);
    yield* desktop.mouseButton(sessionId, to, left, DESKTOP_BUTTON_EDGE.UP);
  }).pipe(
    Effect.onError(() =>
      Effect.ignore(desktop.mouseButton(sessionId, from, left, DESKTOP_BUTTON_EDGE.UP)),
    ),
  );

  return inWindow(box, [start, end]).pipe(
    Effect.andThen(dragged),
    Effect.as(cursorIn(box, end.x, end.y)),
  );
}

function pointerActed(
  scene: DesktopScene,
  action: MacComputerAction,
): Effect.Effect<ComputerCursor | undefined, DesktopFailure> {
  return Effect.flatMap(windowBox(scene), (box) => {
    switch (action.op) {
      case COMPUTER_ACTION.CLICK:
        return desktopClick(scene, box, action);
      case COMPUTER_ACTION.SCROLL:
        return desktopScroll(scene, box, action);
      case COMPUTER_ACTION.DRAG:
        return desktopDrag(scene, box, action);
      default:
        return Effect.succeed(undefined);
    }
  });
}

function desktopActed(
  scene: DesktopScene,
  action: MacComputerAction,
): Effect.Effect<ComputerCursor | undefined, DesktopFailure> {
  const { desktop, sessionId } = scene;

  switch (action.op) {
    case COMPUTER_ACTION.TYPE_TEXT:
      return Effect.as(desktop.typeText(sessionId, action.text), undefined);
    case COMPUTER_ACTION.PRESS_KEY:
      return Effect.as(desktop.pressKey(sessionId, action.key), undefined);
    default:
      return pointerActed(scene, action);
  }
}

function desktopApps(
  desktop: SandboxDesktopService,
  sessionId: string,
): Effect.Effect<ComputerRan, DesktopFailure> {
  return Effect.gen(function* () {
    const standing = yield* desktop.ensure(sessionId);
    const windows = yield* desktop.listWindows(sessionId);

    return {
      status: MACHINE_COMMAND_STATUS.RAN,
      apps: windows.map((window) => ({
        window: window.id,
        class: window.wmClass,
        title: window.title,
        pid: window.pid,
      })),
      desktop: {
        display: standing.display,
        environment: standing.environment,
        electronFlags: standing.electronFlags,
      },
    };
  });
}

function desktopState(
  transcript: ConversationTarget,
  scene: DesktopScene,
): Effect.Effect<ComputerRan, DesktopFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const shot = yield* scene.desktop.screenshot(scene.sessionId, scene.window.id);
    const keptShot = yield* keptBytes(transcript, shot.png);
    const { bounds } = shot;

    return {
      status: MACHINE_COMMAND_STATUS.RAN,
      app: desktopApp(scene.window),
      window: { title: scene.window.title, ...bounds },
      screenshot: {
        width: bounds.width,
        height: bounds.height,
        mime: DESKTOP_COMPUTER.SHOT_MEDIA_TYPE,
        data: Buffer.from(shot.png).toString("base64"),
      },
      kept: keptShot,
    };
  });
}

function desktopWatched(
  transcript: ConversationTarget,
  scene: DesktopScene,
): Effect.Effect<object | undefined, never, DatabaseServices> {
  return scene.desktop.screenshot(scene.sessionId, scene.window.id).pipe(
    Effect.flatMap((shot) => keptBytes(transcript, shot.png)),
    Effect.map((note) => ("picture" in note ? { watched: { kept: note } } : undefined)),
    Effect.orElseSucceed(() => undefined),
  );
}

function desktopDone(
  transcript: ConversationTarget,
  scene: DesktopScene,
  action: MacComputerAction,
): Effect.Effect<ComputerRan, DesktopFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const cursor = yield* desktopActed(scene, action);
    const watched = yield* desktopWatched(transcript, scene);

    return {
      status: MACHINE_COMMAND_STATUS.RAN,
      done: action.op,
      app: desktopApp(scene.window),
      ...(cursor === undefined ? undefined : { cursor }),
      ...watched,
    };
  });
}

function desktopRecord(
  scene: DesktopScene,
): Effect.Effect<ComputerRan | MachineCommandAnswer, DesktopFailure> {
  return Effect.gen(function* () {
    const started = yield* scene.desktop.startRecording(
      scene.sessionId,
      COMPUTER_RECORDING_BOUNDS.MAX_SECONDS,
      COMPUTER_RECORDING_BOUNDS.MAX_BYTES,
    );

    if (!started.ok) {
      return recordingNotRun(
        started.exitCode === RECORDING_START_EXIT.NO_ENCODER
          ? DESKTOP_RECORDING_REFUSAL.NO_ENCODER
          : DESKTOP_RECORDING_REFUSAL.NOT_STARTED,
      );
    }

    if (started.running) return recordingNotRun(RECORDING_WORDS[RECORDING_FAILURE.RUNNING]);

    return {
      status: MACHINE_COMMAND_STATUS.RAN,
      done: COMPUTER_ACTION.RECORD,
      app: desktopApp(scene.window),
      maxSeconds: COMPUTER_RECORDING_BOUNDS.MAX_SECONDS,
    };
  });
}

function desktopStopRecording(
  transcript: ConversationTarget,
  desktop: SandboxDesktopService,
  sessionId: string,
  caption: string | undefined,
): Effect.Effect<ComputerRan | MachineCommandAnswer, DesktopFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const reserved = yield* reserveAttachmentUpload;

    const read = yield* desktop
      .stopRecording(sessionId, COMPUTER_RECORDING_BOUNDS.MAX_BYTES, reserved)
      .pipe(
        Effect.catchTag("BlobStoreFailure", (failure) =>
          Effect.andThen(logStoreFailure(failure), Effect.fail(RECORDING_WORDS.UNKEPT)),
        ),
      );

    if (!read.ok) return yield* Effect.fail(COMPUTER_RECORDING_REFUSAL[read.reason]);
    const dimensions = webmDimensions(read.bytes);

    if (dimensions === undefined) {
      return yield* Effect.fail(COMPUTER_RECORDING_REFUSAL[RECORDING_FAILURE.ENCODER]);
    }

    const kept = yield* keepRecording(
      transcript,
      {
        bytes: read.bytes,
        contentType: CONVERSATION_MEDIA_TYPE.WEBM,
        ...dimensions,
        stored: read.stored,
        marks: read.marks,
      },
      { seconds: read.seconds, caption, path: read.path },
    );

    return { status: MACHINE_COMMAND_STATUS.RAN, ...kept };
  }).pipe(
    withAttachmentUploads,
    Effect.catchIf(Predicate.isString, (words) => Effect.succeed(recordingNotRun(words))),
  );
}

function desktopNotRun(failure: DesktopFailure): MachineCommandAnswer {
  if (Predicate.isTagged(failure, "DesktopUnreachable")) {
    return machineCommandNotRun(`Not run: ${failure.message}. ${COMPUTER_TOOL_REFUSAL.AGAIN}`);
  }

  const unseen =
    Predicate.isTagged(failure, "DesktopRefused") && failure.reason === DESKTOP_REFUSAL.NO_WINDOW;

  return machineCommandNotRun(
    `Not run: ${failure.message}.${unseen ? ` ${COMPUTER_TOOL_REFUSAL.NO_WINDOW}` : ""}`,
  );
}

const LEAVES_THE_DESKTOP_ALONE: ReadonlySet<MacComputerAction["op"]> = new Set([
  COMPUTER_ACTION.LIST_APPS,
  COMPUTER_ACTION.STOP_RECORDING,
]);

function memberDriving(
  conversationId: string,
): Effect.Effect<string | undefined, never, DatabaseServices> {
  return Effect.gen(function* () {
    const driver = yield* desktopDriverOf(conversationId, yield* DateTime.nowAsDate);

    return Option.isSome(driver) ? COMPUTER_TOOL_REFUSAL.DRIVEN : undefined;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => COMPUTER_TOOL_REFUSAL.UNCHECKED),
  );
}

function desktopMarkRecording(
  desktop: SandboxDesktopService,
  sessionId: string,
  mark: RecordingMarkInput,
): Effect.Effect<ComputerRan | MachineCommandAnswer, DesktopFailure> {
  return Effect.map(desktop.markRecording(sessionId, mark), (marked) =>
    marked.ok
      ? { status: MACHINE_COMMAND_STATUS.RAN, done: COMPUTER_ACTION.MARK, mark: marked.mark }
      : recordingNotRun(RECORDING_WORDS[marked.reason]),
  );
}

function runDesktopComputer(
  transcript: ConversationTarget,
  sessionId: string,
  input: ComputerInput,
): Effect.Effect<MachineCommandAnswer | ComputerRan, never, DatabaseServices | SandboxDesktop> {
  const refused = misfit(input) ?? desktopMisfit(input);

  if (refused !== undefined) return Effect.succeed(machineCommandNotRun(refused));

  if (input.action === COMPUTER_ACTION.MARK) {
    const parsed = markInputOf(input);

    if (Result.isFailure(parsed)) return Effect.succeed(machineCommandNotRun(parsed.failure));

    return Effect.flatMap(SandboxDesktop, (desktop) =>
      desktopMarkRecording(desktop, sessionId, parsed.success),
    ).pipe(Effect.catch((failure: DesktopFailure) => Effect.succeed(desktopNotRun(failure))));
  }

  const made = actionOf(input);

  if (Result.isFailure(made)) return Effect.succeed(machineCommandNotRun(made.failure));
  const action = made.success;

  return Effect.gen(function* () {
    const desktop = yield* SandboxDesktop;

    if (!LEAVES_THE_DESKTOP_ALONE.has(action.op)) {
      const driven = yield* memberDriving(transcript.conversationId);

      if (driven !== undefined) return machineCommandNotRun(driven);
    }

    if (action.op === COMPUTER_ACTION.LIST_APPS) return yield* desktopApps(desktop, sessionId);

    if (action.op === COMPUTER_ACTION.STOP_RECORDING) {
      return yield* desktopStopRecording(transcript, desktop, sessionId, input.caption);
    }

    const scene = yield* sceneOf(desktop, sessionId, action.app);

    switch (action.op) {
      case COMPUTER_ACTION.GET_APP_STATE:
        return yield* desktopState(transcript, scene);
      case COMPUTER_ACTION.RECORD:
        return yield* desktopRecord(scene);
      default:
        return yield* desktopDone(transcript, scene, action);
    }
  }).pipe(Effect.catch((failure: DesktopFailure) => Effect.succeed(desktopNotRun(failure))));
}

export interface ComputerCall {
  readonly target: ConversationTarget;
  readonly sandbox?: InboxSandboxDoor;
  readonly sandboxSession?: string;
}

export function runComputerTool(
  call: ComputerCall,
  input: UnparsedWireValue,
): Effect.Effect<MachineCommandAnswer | ComputerRan, never, DatabaseServices | SandboxDesktop> {
  const { target, sandbox, sandboxSession } = call;
  const read = readInput(input);

  if (Result.isFailure(read)) {
    return Effect.succeed(machineCommandNotRun(unreadable(input, read.failure.path)));
  }

  const named = read.success.machine;

  if (named === COMPUTER_MACHINE.SANDBOX || (named === undefined && sandboxSession !== undefined)) {
    return sandboxSession === undefined
      ? Effect.succeed(machineCommandNotRun(COMPUTER_TOOL_REFUSAL.NO_SANDBOX))
      : runDesktopComputer(target, sandboxSession, read.success);
  }

  if (read.success.action === COMPUTER_ACTION.MARK) {
    const parsed = markInputOf(read.success);

    if (Result.isFailure(parsed)) return Effect.succeed(machineCommandNotRun(parsed.failure));

    return Effect.gen(function* () {
      if (yield* heardSlackTeammateOrUnread(target)) {
        return machineCommandNotRun(SLACK_TEAMMATE_MACHINE_REFUSAL);
      }

      const added = yield* appendRecordingMark(
        target.conversationId,
        parsed.success,
        yield* DateTime.nowAsDate,
      ).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => Option.none<RecordingMark>()),
      );

      if (Option.isNone(added)) {
        return recordingNotRun(RECORDING_WORDS[RECORDING_FAILURE.NONE]);
      }

      return { status: MACHINE_COMMAND_STATUS.RAN, done: COMPUTER_ACTION.MARK, mark: added.value };
    });
  }

  const made = actionOf(read.success);

  if (Result.isFailure(made)) return Effect.succeed(machineCommandNotRun(made.failure));
  const action = made.success;
  const { caption, machine } = read.success;

  return Effect.gen(function* () {
    if (yield* heardSlackTeammateOrUnread(target)) {
      return machineCommandNotRun(SLACK_TEAMMATE_MACHINE_REFUSAL);
    }

    const route = yield* Effect.result(
      Effect.tapError(routedCall(target, MACHINE_COMMAND_KIND.COMPUTER, machine), logStoreFailure),
    );

    if (Result.isFailure(route)) return machineCommandNotRun(COMPUTER_TOOL_REFUSAL.UNAVAILABLE);

    const agent = yield* Effect.option(
      readAgentHeaderOfConversation(target.userId, target.conversationId).pipe(
        Effect.tapError(logStoreFailure),
      ),
    );

    const agentId = Option.getOrUndefined(Option.flatten(agent))?.id;

    const ask = {
      kind: MACHINE_COMMAND_KIND.COMPUTER,
      conversationId: target.conversationId,
      action,
      timeoutSeconds: COMPUTER_TOOL_TIMEOUT_SECONDS,
    };

    const { answer, recording } = yield* askMachine(
      route.success,
      agentId === undefined ? ask : { ...ask, agentId },
    );

    if (!("computer" in answer)) return answer;
    const outcome = answer.computer;

    const named = <T extends object>(ran: T) =>
      answer.machine === undefined ? ran : { ...ran, machine: answer.machine };

    if ("unrecorded" in outcome) {
      if (outcome.unrecorded !== RECORDING_FAILURE.SLOW) {
        yield* clearRecordingSession(target.conversationId).pipe(
          Effect.tapError(logStoreFailure),
          Effect.ignore,
        );
      }

      const words =
        outcome.unrecorded === RECORDING_FAILURE.NONE && answer.machine !== undefined
          ? noRecordingOn(answer.machine)
          : COMPUTER_RECORDING_REFUSAL[outcome.unrecorded];

      return named(recordingNotRun(words));
    }

    if ("recorded" in outcome) {
      const rawMarks = yield* takeRecordingSessionMarks(
        target.conversationId,
        answer.machine?.id,
      ).pipe(
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed((): readonly RecordingMark[] => []),
      );

      const marks = clampRecordingMarks(rawMarks, Math.round(outcome.recorded.seconds * 1000));

      return named(
        yield* keptMacRecording(target, outcome.recorded, recording, caption, marks, sandbox),
      );
    }

    const ran = named(
      yield* answeredOutcome(target, outcome, {
        scope: agentId ?? target.conversationId,
        machineId: answer.machine?.id ?? "",
        full: read.success.full === true,
        nowMs: DateTime.toEpochMillis(yield* DateTime.now),
      }),
    );

    if ("done" in outcome && outcome.done === COMPUTER_ACTION.RECORD) {
      yield* startRecordingSession(
        target.conversationId,
        answer.machine?.id,
        yield* DateTime.nowAsDate,
      ).pipe(Effect.tapError(logStoreFailure), Effect.ignore);

      if (answer.machine !== undefined) return { ...ran, stop: stopOn(answer.machine) };
    }

    return ran;
  });
}

export function computerScreenshot(
  output: UnparsedWireValue,
): { readonly mime: string; readonly data: string } | undefined {
  if (!isRecord(output) || !isRecord(output.screenshot)) return undefined;
  const { mime, data } = output.screenshot;

  return Predicate.isString(mime) && Predicate.isString(data) && data !== ""
    ? { mime, data }
    : undefined;
}

export function storedComputerOutput(output: UnparsedWireValue): UnparsedWireValue {
  if (!isRecord(output)) return output;
  const { watched, ...answered } = output;

  if (!isRecord(answered.screenshot)) return watched === undefined ? output : answered;
  const { data: _data, ...screenshot } = answered.screenshot;

  return unparsedWire({ ...answered, screenshot });
}

export function computerWatched(output: UnparsedWireValue): UnparsedWireValue | undefined {
  return isRecord(output) && isRecord(output.watched) ? output.watched : undefined;
}
