import type { DatabaseServices } from "@repo/database/core/query";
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
  type RecordingFailure,
  recordingCaptionSchema,
} from "@repo/features/recording-wire";
import { mp4Dimensions } from "@repo/features/video-signature";
import { isRecord, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { Effect, Option, Predicate, Result, Schema } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { type KeptPictureNote, keepPictureNote } from "../storage/attachment-keeps.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { COMMAND_DESCRIPTION } from "./command-description.js";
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
import { heardSlackTeammateOrUnread } from "./slack-teammate-turn.js";

const COMPUTER_TOOL_TIMEOUT_SECONDS = 120;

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

const clickTarget = describeWire(
  Schema.Union([
    Schema.Struct({
      element_index: describeWire(
        elementIndexValue,
        "An element's number, as the app's last get_app_state numbered it.",
      ),
    }),
    Schema.Struct({
      x: coordinateValue("A point's x in the pixels of the app's last screenshot."),
      y: coordinateValue("A point's y in the pixels of the app's last screenshot."),
    }),
  ]),
  "Where click presses: {element_index} for an element by the number the app's last " +
    "get_app_state gave it, or {x, y} for a point in the pixels of its last screenshot.",
);

const COMPUTER_INPUT = Schema.Struct({
  action: describeWire(
    Schema.Literals(Object.values(COMPUTER_ACTION)),
    "What to do, with only the fields that action takes: list_apps (none); get_app_state, to " +
      "read an app's window (app); click (app, target, and optionally click_count and " +
      "mouse_button); type_text (app, text); press_key (app, key); scroll (app, and optionally " +
      "element_index, direction, and pages); drag (app, from_x, from_y, to_x, to_y); set_value " +
      "(app, element_index, value); perform_secondary_action (app, element_index, " +
      "secondary_action); record, to record its window as a video (app); and stop_recording, " +
      "to stop and keep it (optionally caption).",
  ),
  app: Schema.optionalKey(
    describeWire(
      Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(COMPUTER_BOUNDS.MAX_APP_CHARS)),
      'The app, by its name or bundle id, such as "Simulator" or "com.apple.iphonesimulator". ' +
        "Every action but list_apps and stop_recording names one.",
    ),
  ),
  target: Schema.optionalKey(clickTarget),
  element_index: Schema.optionalKey(
    describeWire(
      elementIndexValue,
      "The element scroll, set_value, or perform_secondary_action acts on, by the number the " +
        "app's last get_app_state gave it.",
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
      "What type_text types into the app's focused element.",
    ),
  ),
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
  from_x: coordinate("Where drag starts, in the pixels of the app's last screenshot."),
  from_y: coordinate("Where drag starts, in the pixels of the app's last screenshot."),
  to_x: coordinate("Where drag ends, in the pixels of the app's last screenshot."),
  to_y: coordinate("Where drag ends, in the pixels of the app's last screenshot."),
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
  description: COMMAND_DESCRIPTION,
  machine: Schema.optionalKey(MACHINE_INPUT),
});

type ComputerInput = typeof COMPUTER_INPUT.Type;

type ActionField = Exclude<keyof ComputerInput, "action" | "description" | "machine">;

interface ActionFields {
  readonly needs: readonly ActionField[];
  readonly may: readonly ActionField[];
}

const ACTION_FIELDS = {
  [COMPUTER_ACTION.LIST_APPS]: { needs: [], may: [] },
  [COMPUTER_ACTION.GET_APP_STATE]: { needs: ["app"], may: [] },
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
  [COMPUTER_ACTION.STOP_RECORDING]: { needs: [], may: ["caption"] },
} as const satisfies Record<ComputerAction, ActionFields>;

const isActionField = (key: string): key is ActionField =>
  key !== "action" && key !== "description" && key !== "machine" && key in COMPUTER_INPUT.fields;

const isComputerAction = Schema.is(Schema.Literals(Object.values(COMPUTER_ACTION)));

const readInput = readEither(COMPUTER_INPUT);
const readAction = readEither(macComputerActionSchema);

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
} as const;

export const COMPUTER_TOOL = {
  name: AGENT_TOOL.COMPUTER,
  description:
    "See and use one app on the developer's own Mac, in the background, while they keep " +
    "working: its window as numbered elements and a screenshot, and clicks, typing, keys, " +
    "scrolls, and drags on it. Start with list_apps or get_app_state; act on an element by the " +
    "number the app's last get_app_state gave it, or on a point in its screenshot's pixels, " +
    "and read the app again after you act, since its numbers change with it. Each action takes " +
    "only its own fields, which `action` lists, and a call naming another is refused. A click answers " +
    "that it was sent, not that the app took it: an app in the background, a browser above " +
    "all, may drop a click at a point, so press an element by its number where one serves, " +
    "and read the app again to see what a click did. An app not " +
    "running is opened behind the developer's windows. The developer's Mac asks them the " +
    "first time an agent uses each app, and they may decline, in which case the call answers " +
    "`not-run`; agents are never offered terminals, password managers, System Settings, or " +
    `${PRODUCT_NAME}. Reach for it last: an integration's tools where one serves the app, ` +
    "run_on_mac where a shell can do it, and browser, where you have it, for localhost and public " +
    "pages. Use this for what only an app's window shows or takes, a browser on the developer's " +
    "Mac among them, " +
    "such as a page that needs their own signed-in session. To show the developer a flow you " +
    "drove in an app, the iOS Simulator above all, record it: record starts a video of the " +
    "app's window, your cursor drawn over it while it records, " +
    `up to ${COMPUTER_RECORDING_BOUNDS.MAX_SECONDS} seconds and across calls, and ` +
    "stop_recording, with a caption, and in machine the machine's id where record's answer " +
    "named one in stop, stops it where it runs and keeps it in your transcript, where it plays; " +
    "it stops by itself once its time runs out, and stop_recording still keeps it then. Its " +
    "answer names the path the video stays at on your machine until your next recording, by " +
    "which you can post it to a thread, or says why it has none. It acts on this agent's machine " +
    "a member picked in its composer, else the Mac you run on, else the default Mac of your " +
    "task's assignee. Name another in `machine`, by the id or name list_machines " +
    "gives it.",
  inputSchema: COMPUTER_INPUT,
} as const;

function actionOf(input: ComputerInput): Result.Result<MacComputerAction, string> {
  const refused = misfit(input);

  if (refused !== undefined) return Result.fail(refused);

  const {
    action,
    secondary_action,
    target,
    caption: _caption,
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
          max_seconds: COMPUTER_RECORDING_BOUNDS.MAX_SECONDS,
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
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));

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

function answeredOutcome(
  transcript: ConversationTarget,
  outcome: ActedOutcome,
): Effect.Effect<ComputerRan, never, DatabaseServices> {
  const ran = { status: MACHINE_COMMAND_STATUS.RAN };

  if ("done" in outcome) {
    const acted = outcome.app;

    const done =
      outcome.done === COMPUTER_ACTION.RECORD
        ? { done: outcome.done, maxSeconds: COMPUTER_RECORDING_BOUNDS.MAX_SECONDS }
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

    return {
      ...ran,
      app,
      window: outcome.window,
      elements: outcome.elements,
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
        { bytes, contentType: CONVERSATION_MEDIA_TYPE.MP4, ...dimensions },
        { seconds: recorded.seconds, caption, path },
      ),
    );

    if (Result.isFailure(kept)) return recordingNotRun(kept.failure);
    const ran = { status: MACHINE_COMMAND_STATUS.RAN, ...kept.success };

    return "unsaved" in saved ? { ...ran, unsaved: saved.unsaved } : ran;
  });
}

export function runComputerTool(
  target: ConversationTarget,
  input: UnparsedWireValue,
  sandbox?: InboxSandboxDoor,
): Effect.Effect<MachineCommandAnswer | ComputerRan, never, DatabaseServices> {
  const read = readInput(input);

  if (Result.isFailure(read)) {
    return Effect.succeed(machineCommandNotRun(unreadable(input, read.failure.path)));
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
      const words =
        outcome.unrecorded === RECORDING_FAILURE.NONE && answer.machine !== undefined
          ? noRecordingOn(answer.machine)
          : COMPUTER_RECORDING_REFUSAL[outcome.unrecorded];

      return named(recordingNotRun(words));
    }

    if ("recorded" in outcome) {
      return named(yield* keptMacRecording(target, outcome.recorded, recording, caption, sandbox));
    }

    const ran = named(yield* answeredOutcome(target, outcome));

    if (
      "done" in outcome &&
      outcome.done === COMPUTER_ACTION.RECORD &&
      answer.machine !== undefined
    ) {
      return { ...ran, stop: stopOn(answer.machine) };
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
