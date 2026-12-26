import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentBrowserTabRow,
  browserTabDriver,
  closeBrowserTab,
  listAgentBrowserTabs,
  pointBrowserTab,
  upsertBrowserTab,
} from "@repo/database/models/agent-browser-tabs";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  BROWSER_ACTION_FIELDS,
  BROWSER_AGENT_ACTION,
  BROWSER_AGENT_LIMITS,
  BROWSER_STEP_STATUS,
  type BrowserActionField,
  type BrowserActionFields,
  type BrowserAgentAction,
  type BrowserAgentActionInput,
  type BrowserAgentActionName,
  type BrowserAgentStep,
  type BrowserKeptScreenshot,
  browserAgentActionInputSchema,
  browserAgentActionsSchema,
  readBrowserAgentAction,
} from "@repo/features/browser-agent-actions";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { RECORDING_FAILURE, RECORDING_MARK_KIND } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES, webmDimensions } from "@repo/features/video-signature";
import { cutText, isRecord, isWireArray, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire, readEither } from "@repo/wire/effect";
import { DateTime, Duration, Effect, Predicate, Result, Schema } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { type KeptPictureNote, keepPictureNote } from "../../storage/attachment-keeps.js";
import {
  reserveAttachmentUpload,
  withAttachmentUploads,
} from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { keepRecording, RECORDING_WORDS, recordingTooLarge } from "../recording-keep.js";
import { AgentBrowser, BROWSER_UNREACHABLE, type BrowserUnreachable } from "./agent-browser.js";
import {
  type BrowserCursor,
  type BrowserRecorder,
  type BrowserRunOptions,
  isRecordingAction,
  runBrowserActions,
} from "./browser-agent-cdp.js";
import type { CdpSession, PageTarget } from "./browser-cdp.js";
import { connectRestoring } from "./restore-tabs.js";
import { RECORDING_START_EXIT } from "./sandbox-recorder.js";

const BROWSER_INPUT = Schema.Struct({
  actions: describeWire(
    Schema.Array(browserAgentActionInputSchema).check(
      Schema.isMinLength(1),
      Schema.isMaxLength(BROWSER_AGENT_LIMITS.MAX_ACTIONS),
    ),
    `The actions to take, in order, 1 to ${BROWSER_AGENT_LIMITS.MAX_ACTIONS}; the call stops at the first that fails.`,
  ),
});

const readInput = readEither(BROWSER_INPUT);

const readActions = readEither(Schema.Struct({ actions: browserAgentActionsSchema }));

const isBrowserAction = Schema.is(Schema.Literals(Object.values(BROWSER_AGENT_ACTION)));

export const BROWSER_TOOL = {
  name: AGENT_TOOL.BROWSER,
  description:
    "Drive a real browser, a Chromium in your own sandbox, whose tabs the developer can watch " +
    "and take over in its Browser tab. Your own dev server is at localhost " +
    "there, such as http://localhost:3000/. Use it for what the developer should see or finish " +
    "themselves, such as a flow to show them or a sign-in, and keep your own checks on Playwright " +
    "from your shell. Each call takes up to " +
    `${BROWSER_AGENT_LIMITS.MAX_ACTIONS} actions, run in order, each with only its own fields, which ` +
    "`action` lists; a call naming another is refused. Take a snapshot for " +
    "the refs before you click or type on an element. Choose in a native dropdown, a select " +
    "the snapshot shows as a combobox or listbox, with select on its ref and the option's " +
    "label, since no click reaches its popup. Every action on a tab names it, by the id list or " +
    "open answered; an open names its new tab too, such as docs, so later actions in the same " +
    "call pass that name to go on in it. To show the developer a flow, record it: record " +
    "starts a video of what " +
    `the browser shows, your pointer drawn on it, up to ${BROWSER_AGENT_LIMITS.RECORDING_MAX_SECONDS} seconds and across calls, ` +
    'mark annotates the running recording with a chapter (kind "chapter", text) or step (kind "step", text, optional note), ' +
    "and stop_recording, with a caption, keeps it in your transcript; stop it before your turn " +
    "ends, or it is lost. Its answer names the video's path in your sandbox until your next " +
    "recording, by which you can post it to a thread. While the developer drives a tab, actions on " +
    "it are refused until they hand it back: wait, or ask them. A tab the developer opened in your " +
    "browser, such as one they signed in on for you, is yours to use once they hand it back.",
  inputSchema: BROWSER_INPUT,
} as const;

const BROWSER_TOOL_STATUS = {
  RAN: "ran",
  NOT_RUN: "not-run",
} as const;

type ShownTab = {
  readonly tab: string;
  readonly url: string;
  readonly title: string;
  readonly openedBy?: typeof AGENT_BROWSER_TAB_OPENER.MEMBER;
};

type ScreenshotStep = Extract<
  BrowserAgentStep,
  { readonly action: typeof BROWSER_AGENT_ACTION.SCREENSHOT; readonly status: "done" }
>;

type BrowserToolStep =
  | Exclude<BrowserAgentStep, ScreenshotStep>
  | (Omit<ScreenshotStep, "kept"> & (KeptPictureNote | Record<never, never>));

export type BrowserToolResult =
  | {
      readonly status: typeof BROWSER_TOOL_STATUS.RAN;
      readonly steps: readonly BrowserToolStep[];
      readonly skipped: number;
      readonly tabs: readonly ShownTab[];
    }
  | { readonly status: typeof BROWSER_TOOL_STATUS.NOT_RUN; readonly reason: string };

const BLANK_ADDRESS = "about:blank";

const MOVING_ACTIONS: ReadonlySet<string> = new Set([
  BROWSER_AGENT_ACTION.OPEN,
  BROWSER_AGENT_ACTION.NAVIGATE,
  BROWSER_AGENT_ACTION.BACK,
  BROWSER_AGENT_ACTION.FORWARD,
  BROWSER_AGENT_ACTION.CLICK,
  BROWSER_AGENT_ACTION.SELECT,
  BROWSER_AGENT_ACTION.KEY,
]);

const TITLE_SETTLE_MS = 5_000;

export const BROWSER_TOOL_REFUSAL = {
  UNREACHABLE: "Not run: your browser could not be reached:",
  UNAVAILABLE: "Not run: the browser could not be reached just now. The call may be made again.",
  NO_SANDBOX: "Not run: your sandbox could not be opened. The call may be made again.",
  UNSUPPORTED: "Not run: the browser isn't available yet on the Mac you run on.",
} as const;

const TARGET_WORDS: ReadonlyMap<string, string> = new Map([
  [BROWSER_AGENT_ACTION.CLICK, "`target` ({ref} or {x, y})"],
  [BROWSER_AGENT_ACTION.TYPE, "`target` ({ref} or {focused: true})"],
  [BROWSER_AGENT_ACTION.SCROLL, "`by` ({ref} or {deltaX, deltaY})"],
]);

function listed(words: readonly string[]): string {
  const last = words.at(-1);

  if (last === undefined) return "";

  if (words.length === 1) return last;

  return `${words.slice(0, -1).join(", ")}${words.length > 2 ? "," : ""} and ${last}`;
}

function fieldWords(action: BrowserAgentActionName, field: BrowserActionField): string {
  const aimed = field === "target" || field === "by" ? TARGET_WORDS.get(action) : undefined;

  return aimed ?? `\`${field}\``;
}

function takes(action: BrowserAgentActionName): string {
  const { needs, may }: BrowserActionFields = BROWSER_ACTION_FIELDS[action];
  const needed = listed(needs.map((field) => fieldWords(action, field)));
  const optional = listed(may.map((field) => fieldWords(action, field)));

  if (needed === "" && optional === "") return `${action} takes no other field.`;

  if (optional === "") return `${action} takes ${needed}, and no other field.`;

  if (needed === "") return `${action} may take ${optional}, and no other field.`;

  return `${action} takes ${needed}, may take ${optional}, and no other field.`;
}

const NAME_ACTIONS =
  `Name 1 to ${BROWSER_AGENT_LIMITS.MAX_ACTIONS} actions, each an \`action\` with only the ` +
  "fields that action takes.";

const DISTINCT_NAMES = "Not run: each open in one call names its own new tab.";

function isActionField(key: string): key is BrowserActionField {
  return key !== "action" && key in browserAgentActionInputSchema.fields;
}

function unreadable(input: UnparsedWireValue, path: readonly (string | number)[]): string {
  const at = path.join(".");
  const [, index, field] = path;
  const actions = isRecord(input) && isWireArray(input.actions) ? input.actions : [];
  const named = Predicate.isNumber(index) ? actions.at(index) : undefined;
  const action = isRecord(named) ? named.action : undefined;
  const refused = `Not run: the input did not read${at === "" ? "" : ` at ${at}`}.`;

  if (field === undefined || field === "action" || !isBrowserAction(action)) {
    return `${refused} ${NAME_ACTIONS}`;
  }

  return `${refused} ${takes(action)}`;
}

function misfit(action: BrowserAgentActionInput, index: number): string | undefined {
  const { needs, may }: BrowserActionFields = BROWSER_ACTION_FIELDS[action.action];
  const missing = needs.filter((field) => action[field] === undefined);

  const extra = Object.keys(action)
    .filter(isActionField)
    .filter((field) => !needs.includes(field) && !may.includes(field));

  const chapterNote =
    action.action === BROWSER_AGENT_ACTION.MARK &&
    action.kind === RECORDING_MARK_KIND.CHAPTER &&
    action.note !== undefined;

  const why = [
    missing.length === 0
      ? undefined
      : `${action.action} needs ${listed(missing.map((field) => `\`${field}\``))}`,
    extra.length === 0
      ? undefined
      : `${action.action} takes no ${listed(extra.map((field) => `\`${field}\``))}`,
    chapterNote ? "a chapter mark takes no `note`, only a step mark does" : undefined,
  ].filter(Predicate.isNotUndefined);

  if (why.length === 0) return undefined;

  return `Not run: at actions.${index}, ${why.join(", and ")}. ${takes(action.action)}`;
}

function readBrowserActions(
  input: UnparsedWireValue,
): Result.Result<readonly BrowserAgentAction[], string> {
  const flat = readInput(input);

  if (Result.isFailure(flat)) return Result.fail(unreadable(input, flat.failure.path));

  const given = isRecord(input) && isWireArray(input.actions) ? input.actions : [];

  for (const [index, action] of flat.success.actions.entries()) {
    const refused = misfit(action, index);

    if (refused !== undefined) return Result.fail(refused);
    const read = readBrowserAgentAction(given[index] ?? null, action.action);

    if (Result.isFailure(read)) {
      return Result.fail(unreadable(input, ["actions", index, ...read.failure.path]));
    }
  }

  const read = readActions(input);

  return Result.isSuccess(read)
    ? Result.succeed(read.success.actions)
    : Result.fail(DISTINCT_NAMES);
}

export interface BrowserCall {
  readonly browserSession: string;
  readonly conversationId: string;
  readonly transcript: ConversationTarget;
}

export function browserNotRun(reason: string): BrowserToolResult {
  return { status: BROWSER_TOOL_STATUS.NOT_RUN, reason };
}

function drivenWords(tab: string): string {
  return (
    `Not done: a member is driving tab ${tab} in your Browser tab. ` +
    "Wait until they hand it back, then call again, or ask them what they need."
  );
}

function firstDriven(
  actions: readonly BrowserAgentAction[],
  driven: ReadonlySet<string>,
): { readonly index: number; readonly tab: string } | undefined {
  const opened = new Set<string>();

  for (const [index, action] of actions.entries()) {
    if (action.action === BROWSER_AGENT_ACTION.LIST || isRecordingAction(action)) continue;

    if (action.action === BROWSER_AGENT_ACTION.OPEN) {
      opened.add(action.name);
      continue;
    }

    if (!opened.has(action.tab) && driven.has(action.tab)) return { index, tab: action.tab };
  }

  return undefined;
}

function drivenTabs(rows: readonly AgentBrowserTabRow[], now: Date): ReadonlySet<string> {
  return new Set(
    rows.flatMap((row) => (browserTabDriver(row, now) === null ? [] : [row.targetId])),
  );
}

function shownTab(page: PageTarget): ShownTab {
  return {
    tab: page.targetId,
    url: cutText(page.url, BROWSER_AGENT_LIMITS.SHOWN_MAX_CHARS),
    title: cutText(page.title, BROWSER_AGENT_LIMITS.SHOWN_MAX_CHARS),
  };
}

function withOpeners(
  tabs: readonly ShownTab[],
  rows: readonly AgentBrowserTabRow[],
): readonly ShownTab[] {
  const memberOpened = new Set(
    rows.flatMap((row) => (row.openedBy === AGENT_BROWSER_TAB_OPENER.MEMBER ? [row.targetId] : [])),
  );

  return tabs.map((tab) =>
    memberOpened.has(tab.tab) ? { ...tab, openedBy: AGENT_BROWSER_TAB_OPENER.MEMBER } : tab,
  );
}

function tabsActedOn(steps: readonly BrowserAgentStep[]): readonly string[] {
  const acted: string[] = [];

  for (const step of steps) {
    if (step.status !== BROWSER_STEP_STATUS.DONE) continue;

    if (step.action === BROWSER_AGENT_ACTION.LIST) {
      for (const { tab } of step.tabs) if (!acted.includes(tab)) acted.push(tab);
      continue;
    }

    if (!("tab" in step)) continue;
    const at = acted.indexOf(step.tab);

    if (step.action === BROWSER_AGENT_ACTION.CLOSE) {
      if (at >= 0) acted.splice(at, 1);
      continue;
    }

    if (at < 0) acted.push(step.tab);
  }

  return acted;
}

function tabsMoved(steps: readonly BrowserAgentStep[]): readonly string[] {
  const moved = new Set<string>();

  for (const step of steps) {
    if (step.status !== BROWSER_STEP_STATUS.DONE || !("tab" in step)) continue;

    if (step.action === BROWSER_AGENT_ACTION.CLOSE) moved.delete(step.tab);
    else if (MOVING_ACTIONS.has(step.action)) moved.add(step.tab);
  }

  return [...moved];
}

function keepTabs(
  conversationId: string,
  steps: readonly BrowserAgentStep[],
  pages: readonly PageTarget[],
) {
  return Effect.gen(function* () {
    const done = steps.filter((step) => step.status === BROWSER_STEP_STATUS.DONE);
    const listed = done.some((step) => step.action === BROWSER_AGENT_ACTION.LIST);

    const closed = new Set(
      done.flatMap((step) =>
        step.action === BROWSER_AGENT_ACTION.CLOSE && "tab" in step ? [step.tab] : [],
      ),
    );

    const held = new Map(pages.map((page) => [page.targetId, page]));
    const written = listed ? [...held.keys()] : tabsActedOn(done);

    for (const targetId of written) {
      const page = held.get(targetId);

      if (page === undefined) continue;
      yield* upsertBrowserTab({
        conversationId,
        targetId,
        address: page.url,
        title: page.title,
        openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
      });
    }

    const rows = yield* listAgentBrowserTabs(conversationId);
    const gone = rows.filter((row) => closed.has(row.targetId) && !held.has(row.targetId));

    for (const row of gone) yield* closeBrowserTab(conversationId, row.id);
  });
}

function browserFor(call: BrowserCall) {
  return connectRestoring(call.browserSession, call.conversationId);
}

function withoutStartPage(cdp: CdpSession, kept: ReadonlySet<string>): CdpSession {
  const opened = new Set<string>();

  return {
    ...cdp,
    pages: Effect.map(cdp.pages, (pages) =>
      pages.filter(
        (page) =>
          page.url !== BLANK_ADDRESS || kept.has(page.targetId) || opened.has(page.targetId),
      ),
    ),
    openPage: (url) =>
      Effect.tap(cdp.openPage(url), (targetId) => Effect.sync(() => opened.add(targetId))),
  };
}

function settleTitles<R>(
  cdp: CdpSession,
  steps: readonly BrowserAgentStep[],
  options: BrowserRunOptions<R>,
) {
  const moved = tabsMoved(steps);

  const waits = moved.map((tab) =>
    runBrowserActions(
      cdp,
      [{ action: BROWSER_AGENT_ACTION.WAIT, tab, timeoutMs: TITLE_SETTLE_MS }],
      options,
    ),
  );

  return Effect.all(waits, { concurrency: "unbounded", discard: true }).pipe(
    Effect.timeout(Duration.millis(TITLE_SETTLE_MS)),
    Effect.ignore,
  );
}

function withSettledTitles(
  steps: readonly BrowserAgentStep[],
  byId: ReadonlyMap<string, PageTarget>,
): readonly BrowserAgentStep[] {
  const lastMoved = new Map<string, number>();

  for (const tab of tabsMoved(steps)) {
    lastMoved.set(
      tab,
      steps.findLastIndex(
        (step) =>
          step.status === BROWSER_STEP_STATUS.DONE &&
          "tab" in step &&
          step.tab === tab &&
          MOVING_ACTIONS.has(step.action),
      ),
    );
  }

  return steps.map((step, at) => {
    if (step.action !== BROWSER_AGENT_ACTION.LIST || step.status !== BROWSER_STEP_STATUS.DONE) {
      return step;
    }

    const tabs = step.tabs.map((listed) => {
      const page = byId.get(listed.tab);
      const moved = lastMoved.get(listed.tab);

      if (moved === undefined || moved > at || page === undefined) return listed;
      const settled = shownTab(page);

      return settled.url === listed.url ? { ...listed, title: settled.title } : listed;
    });

    return { ...step, tabs };
  });
}

function storedCursor(conversationId: string): BrowserCursor<DatabaseServices> {
  return {
    report: (move) =>
      pointBrowserTab(conversationId, move).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
  };
}

const RECORDING_REFUSAL = {
  ...RECORDING_WORDS,
  NO_ENCODER: "your sandbox carries no video encoder, so the browser cannot be recorded",
  NOT_STARTED: "the recorder could not reach the browser; try record again",
  [RECORDING_FAILURE.EMPTY]: "the browser drew nothing while it was recorded",
  [RECORDING_FAILURE.UNREACHABLE]: "the recorder could not reach the browser",
  [RECORDING_FAILURE.TOO_LARGE]: recordingTooLarge(MAX_MEDIA_FILE_BYTES),
} as const;

function sandboxRecorder(call: BrowserCall): BrowserRecorder<AgentBrowser | DatabaseServices> {
  const unreachable = (failure: BrowserUnreachable) => failure.message;

  return {
    start: Effect.gen(function* () {
      const browser = yield* AgentBrowser;

      const started = yield* browser
        .startRecording(
          call.browserSession,
          BROWSER_AGENT_LIMITS.RECORDING_MAX_SECONDS,
          MAX_MEDIA_FILE_BYTES,
        )
        .pipe(Effect.mapError(unreachable));

      if (!started.ok) {
        return yield* Effect.fail(
          started.exitCode === RECORDING_START_EXIT.NO_ENCODER
            ? RECORDING_REFUSAL.NO_ENCODER
            : RECORDING_REFUSAL.NOT_STARTED,
        );
      }

      if (started.running) return yield* Effect.fail(RECORDING_REFUSAL[RECORDING_FAILURE.RUNNING]);

      return BROWSER_AGENT_LIMITS.RECORDING_MAX_SECONDS;
    }),
    mark: (mark) =>
      Effect.gen(function* () {
        const browser = yield* AgentBrowser;

        const marked = yield* browser
          .markRecording(call.browserSession, mark)
          .pipe(Effect.mapError(unreachable));

        if (!marked.ok) return yield* Effect.fail(RECORDING_REFUSAL[marked.reason]);

        return marked.mark;
      }),
    stop: (caption) =>
      Effect.gen(function* () {
        const browser = yield* AgentBrowser;
        const reserved = yield* reserveAttachmentUpload;

        const read = yield* browser
          .stopRecording(call.browserSession, MAX_MEDIA_FILE_BYTES, reserved)
          .pipe(
            Effect.catchTags({
              BrowserUnreachable: (failure) => Effect.fail(unreachable(failure)),
              BlobStoreFailure: (failure) =>
                Effect.andThen(logStoreFailure(failure), Effect.fail(RECORDING_REFUSAL.UNKEPT)),
            }),
          );

        if (!read.ok) return yield* Effect.fail(RECORDING_REFUSAL[read.reason]);
        const dimensions = webmDimensions(read.bytes);

        if (dimensions === undefined)
          return yield* Effect.fail(RECORDING_REFUSAL[RECORDING_FAILURE.ENCODER]);

        return yield* keepRecording(
          call.transcript,
          {
            bytes: read.bytes,
            contentType: CONVERSATION_MEDIA_TYPE.WEBM,
            ...dimensions,
            stored: read.stored,
            marks: read.marks,
          },
          { seconds: read.seconds, caption, path: read.path },
        );
      }).pipe(withAttachmentUploads),
  };
}

function runOn(cdp: CdpSession, call: BrowserCall, actions: readonly BrowserAgentAction[]) {
  return Effect.gen(function* () {
    const options = {
      cursor: storedCursor(call.conversationId),
      recorder: sandboxRecorder(call),
    };

    const run = yield* runBrowserActions(cdp, actions, options);
    yield* settleTitles(cdp, run.steps, options);
    const pages = yield* Effect.result(cdp.pages);
    const held = Result.isSuccess(pages) ? pages.success : [];

    if (Result.isSuccess(pages)) {
      yield* keepTabs(call.conversationId, run.steps, held).pipe(
        Effect.tapError(logStoreFailure),
        Effect.ignore,
      );
    }

    const byId = new Map(held.map((page) => [page.targetId, page]));

    const tabs = tabsActedOn(run.steps).flatMap((tab) => {
      const page = byId.get(tab);

      return page === undefined ? [] : [shownTab(page)];
    });

    return { run: { ...run, steps: withSettledTitles(run.steps, byId) }, tabs };
  });
}

function keepScreenshot(
  transcript: ConversationTarget,
  kept: BrowserKeptScreenshot,
): Effect.Effect<KeptPictureNote, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return keepPictureNote(transcript, new Uint8Array(Buffer.from(kept.data, "base64")));
}

function keptSteps(
  transcript: ConversationTarget,
  steps: readonly BrowserAgentStep[],
): Effect.Effect<readonly BrowserToolStep[], never, DatabaseServices> {
  return Effect.forEach(steps, (step): Effect.Effect<BrowserToolStep, never, DatabaseServices> => {
    if (step.action !== BROWSER_AGENT_ACTION.SCREENSHOT || step.status !== BROWSER_STEP_STATUS.DONE)
      return Effect.succeed(step);
    const { kept, ...shown } = step;

    if (kept === undefined) return Effect.succeed(shown);

    return keepScreenshot(transcript, kept).pipe(
      Effect.map((note) => ({ ...shown, ...note })),
      Effect.tapError(logStoreFailure),
      Effect.orElseSucceed(() => shown),
    );
  });
}

export function runBrowserTool(
  call: BrowserCall,
  input: UnparsedWireValue,
): Effect.Effect<BrowserToolResult, never, AgentBrowser | DatabaseServices> {
  const read = readBrowserActions(input);

  if (Result.isFailure(read)) return Effect.succeed(browserNotRun(read.failure));

  const actions = read.success;

  return Effect.gen(function* () {
    const ran = yield* Effect.result(
      Effect.scoped(
        Effect.gen(function* () {
          const cdp = yield* browserFor(call);
          const rows = yield* listAgentBrowserTabs(call.conversationId);
          const now = yield* DateTime.nowAsDate;
          const refused = firstDriven(actions, drivenTabs(rows, now));
          const runnable = refused === undefined ? actions : actions.slice(0, refused.index);
          const kept = new Set(rows.map((row) => row.targetId));

          const outcome =
            runnable.length === 0
              ? { run: { steps: [], skipped: 0 }, tabs: [] }
              : yield* runOn(withoutStartPage(cdp, kept), call, runnable);

          return { ...outcome, tabs: withOpeners(outcome.tabs, rows), refused, runnable };
        }),
      ),
    );

    if (Result.isFailure(ran)) {
      if (!Predicate.isTagged(ran.failure, "BrowserUnreachable"))
        return yield* Effect.fail(ran.failure);

      if (ran.failure.reason === BROWSER_UNREACHABLE.UNSUPPORTED) {
        return browserNotRun(BROWSER_TOOL_REFUSAL.UNSUPPORTED);
      }

      return browserNotRun(`${BROWSER_TOOL_REFUSAL.UNREACHABLE} ${ran.failure.message}.`);
    }

    const { run, tabs, refused, runnable } = ran.success;

    const reachedRefused =
      refused !== undefined &&
      run.steps.length === runnable.length &&
      run.steps.every((step) => step.status === BROWSER_STEP_STATUS.DONE);

    const ranSteps = yield* keptSteps(call.transcript, run.steps);

    const steps: readonly BrowserToolStep[] =
      refused === undefined || !reachedRefused
        ? ranSteps
        : [
            ...ranSteps,
            {
              action: actions[refused.index]?.action ?? BROWSER_AGENT_ACTION.LIST,
              status: BROWSER_STEP_STATUS.FAILED,
              tab: refused.tab,
              error: cutText(drivenWords(refused.tab), BROWSER_AGENT_LIMITS.ERROR_MAX_CHARS),
            },
          ];

    return {
      status: BROWSER_TOOL_STATUS.RAN,
      steps,
      skipped: actions.length - steps.length,
      tabs,
    } satisfies BrowserToolResult;
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(browserNotRun(BROWSER_TOOL_REFUSAL.UNAVAILABLE))),
  );
}

const isScreenshotted = Schema.is(
  Schema.Struct({
    action: Schema.Literal(BROWSER_AGENT_ACTION.SCREENSHOT),
    tab: Schema.String,
    image: Schema.Struct({ mime: Schema.String, data: Schema.String }),
  }),
);

const isRan = Schema.is(Schema.Struct({ status: Schema.Literal(BROWSER_TOOL_STATUS.RAN) }));

const KEPT_NOTE_KEYS: readonly string[] = ["picture", "omitted", "byteCount"];

function withoutPictures(output: UnparsedWireValue, forModel: boolean): UnparsedWireValue {
  if (!isRecord(output) || !isRan(output) || !isWireArray(output.steps)) return output;
  const { steps } = output;

  return unparsedWire({
    ...output,
    steps: steps.map((step) => {
      if (!isRecord(step) || !isScreenshotted(step)) return step;
      const { data: _data, ...image } = step.image;

      const kept = forModel
        ? Object.fromEntries(Object.entries(step).filter(([key]) => !KEPT_NOTE_KEYS.includes(key)))
        : step;

      return { ...kept, image };
    }),
  });
}

type BrowserModelPart =
  | { readonly type: "text"; readonly text: string }
  | {
      readonly type: "file";
      readonly data: { readonly type: "data"; readonly data: string };
      readonly mediaType: string;
    };

type BrowserModelOutput =
  | { readonly type: "json"; readonly value: UnparsedWireValue }
  | { readonly type: "content"; readonly value: readonly BrowserModelPart[] };

export function browserModelOutput(output: UnparsedWireValue): BrowserModelOutput {
  if (!isRecord(output) || !isRan(output) || !isWireArray(output.steps)) {
    return { type: "json", value: output };
  }

  const { steps } = output;

  const pictures = steps.flatMap((step) =>
    isScreenshotted(step) ? [{ tab: step.tab, mime: step.image.mime, data: step.image.data }] : [],
  );

  if (pictures.length === 0) return { type: "json", value: output };

  return {
    type: "content",
    value: [
      { type: "text", text: JSON.stringify(withoutPictures(output, true)) },
      ...pictures.flatMap(({ tab, mime, data }) => [
        { type: "text" as const, text: `The screenshot of tab ${tab}:` },
        { type: "file" as const, data: { type: "data" as const, data }, mediaType: mime },
      ]),
    ],
  };
}

export function storedBrowserOutput(output: UnparsedWireValue): UnparsedWireValue {
  return withoutPictures(output, false);
}
