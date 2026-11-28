/**
 * agent-parts.ts -- a coding agent's stored messages as every transcript draws them: each message's parts read for drawing, a turn's parts folded into rows (`turn-rows.ts`), and the lines that reached a turn while it ran placed where they arrived.
 *
 * Pure decisions over the wire's shapes, which the panel's agent tab and
 * the iPhone's agent page both read, so the two draw one transcript: a
 * stored part is read forgivingly (`agentPart`), a native harness's call as
 * the call of the same kind (`native-tool-calls.ts`); a message's parts
 * leave out step boundaries and a `connection_execute` its integration's
 * own call stands for, and join a run of shown sets into one; a delegation
 * is a subagent, a start of an agent counted apart, and a to-do list, a
 * set of pictures, a page, and a recording stand on rows of their own that
 * a finished turn never folds away. Nothing here draws.
 */

import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireString,
  MESSAGE_ROLE,
  type UnparsedWireValue,
  type WireValue,
} from "@repo/wire";
import {
  AGENT_MOVED_PART,
  type AgentMovedMark,
  AgentMovedMarkSchema,
  COMPACTED_PART,
  CONNECTION_LOST_PART,
  type CompactedNotice,
  CompactedNoticeSchema,
  type ConnectionLostNotice,
  ConnectionLostNoticeSchema,
  GOAL_PART,
  type GoalNotice,
  GoalNoticeSchema,
  SESSION_CLEARED_PART,
  USAGE_LIMIT_PART,
  UsageLimitAnswerSchema,
  type UsageLimitNotice,
  UsageLimitNoticeSchema,
} from "@repo/wire/ui-messages";
import { Option, Predicate, Schema } from "effect";
import { calledPicturesOf, recordedVideosOf } from "./agent-pictures-model.js";
import {
  AGENT_TOOL,
  CLAUDE_CODE_TOOL,
  CONNECTION_TOOL,
  EVE_TOOL,
  isShowMediaTool,
  RETIRED_TOOL,
} from "./agent-tools.js";
import {
  AGENT_DELEGATE_TOOL,
  AGENT_STATUS,
  type AgentStatus,
  type AgentTranscriptMessage,
  PART_CUT_FIELD,
  type PartCut,
} from "./agent-wire.js";
import { type KeptPicture, keptPicturesOf } from "./conversation-picture-wire.js";
import { drawnCall } from "./native-tool-calls.js";
import { formatBytes } from "./number-format.js";
import { type OutOfMemory, outOfMemoryOf } from "./out-of-memory-wire.js";
import { cardTitle } from "./plain-words.js";
import { TOOL_STATE, type ToolState } from "./tool-call-block.js";
import {
  type CallMachine,
  callMachineOf,
  computerAppBundleId,
  computerAppIcon,
  computerAppName,
  remoteCallOf,
  TOOL_TARGET,
  toolTarget,
} from "./tool-call-model.js";
import { ROW_PART, type RowReading, TURN_ROW, type TurnRow, turnRows } from "./turn-rows.js";
import { isAgentTurn, spokenLineOf } from "./voice-call-lines.js";

/** The kinds of part a stored message holds that the tab draws apart. */
export const AGENT_PART = {
  USAGE_LIMIT: USAGE_LIMIT_PART,
  CONNECTION_LOST: CONNECTION_LOST_PART,
  /** Where the harness compacted its session. */
  COMPACTED: COMPACTED_PART,
  /** Where the agent's harness was started on a fresh session (`/clear`). */
  SESSION_CLEARED: SESSION_CLEARED_PART,
  /** Where the agent moved between the cloud and one of its starter's Macs in the same agent. */
  AGENT_MOVED: AGENT_MOVED_PART,
  /** Where the agent's goal moved: set, judged, paused, resumed, or ended. */
  GOAL: GOAL_PART,
  TEXT: "text",
  REASONING: "reasoning",
  TOOL: "tool",
  STEP_START: "step-start",
  /** A part of a kind this build does not draw, which is skipped rather than refused. */
  OTHER: "other",
  /** One of the developer's lines that reached the turn while it ran, drawn among the turn's parts where it arrived; never a part a message stores. */
  ARRIVED: "arrived",
} as const;

/** How the SDK spells a tool part's type: the tool's name behind this prefix. */
const TOOL_PART_TYPE_PREFIX = "tool-";

const isToolState = Schema.is(Schema.Literals(Object.values(TOOL_STATE)));

/** A part its page carried cut (`cutParts`): its two ends and its whole size, and the message and index it is fetched whole by. */
export type AgentPartCut = Omit<PartCut, "field"> & { readonly messageId: string };

/** Where a cut part's whole read (`AGENTS_PART`) stands: not asked, under way, read, or failed, which leaves it at its ends. */
export const WHOLE_PART = {
  CUT: "cut",
  READING: "reading",
  WHOLE: "whole",
  FAILED: "failed",
} as const;

export type WholePartState = (typeof WHOLE_PART)[keyof typeof WHOLE_PART];

/** A cut part's whole read as a client holds it once asked: under way, failed, or read whole. */
export type WholePartRead =
  | { readonly state: typeof WHOLE_PART.READING | typeof WHOLE_PART.FAILED }
  | { readonly state: typeof WHOLE_PART.WHOLE; readonly part: WireValue };

/** What a cut part's body says while its whole is read, by what it is. */
export const CUT_PART_WORDS = {
  THOUGHT: "Reading the whole thought…",
  OUTPUT: "Reading the whole output…",
} as const;

/** A cut part's two ends, the middle that could not be read said between them, as a part whose whole read failed draws. */
export function cutPartText(cut: Pick<AgentPartCut, "head" | "tail" | "bytes">): string {
  return `${cut.head}\n\n… ${formatBytes(cut.bytes)} in all; only its start and end could be read …\n\n${cut.tail}`;
}

/** What a transcript read whole says where none of its messages draws a row, as a brand-new agent's before its first; the panel's own empty lines say what the agent waits on instead (`AgentBootLine`). */
export const TRANSCRIPT_EMPTY_LINE = "No messages yet";

/** What a thought's folded line says, before its preview. */
export const THOUGHT_LINE = "Thought";

/** The blank lines a thought may open on, up to the first line with words. */
const LEADING_BLANK_LINES = /^(?:[^\S\n]*\n)+/u;

/**
 * How many characters of a thought its closed line is handed: more than the
 * widest column shows, since the line cuts the rest itself. Note that the
 * words are cut here as well, because a transcript holds hundreds of closed
 * thoughts, and a long first paragraph whole in each line would put back in
 * the page what the fold keeps out of it.
 */
const THOUGHT_PREVIEW_LENGTH = 400;

/**
 * A thought's closed line's preview: its first line of words, as plain
 * words, as a task is named on its card, since a model's thought often opens
 * on a bold title of its own, which a preview of every paragraph would run
 * into the sentence after it.
 */
export function thoughtPreview(text: string): string {
  return cardTitle(text).slice(0, THOUGHT_PREVIEW_LENGTH);
}

/**
 * A thought's words as its open body draws them, as they are but for the
 * blank lines a model leaves around them. Note that only whole blank lines
 * go at the start, because the words keep their line breaks and indents, and
 * a trailing break would draw as an empty line under the last.
 */
export function thoughtWords(text: string): string {
  return text.replace(LEADING_BLANK_LINES, "").trimEnd();
}

/** One part of a stored message as the tab draws it. */
export type AgentPart =
  | { readonly kind: typeof AGENT_PART.USAGE_LIMIT; readonly notice: UsageLimitNotice }
  | { readonly kind: typeof AGENT_PART.CONNECTION_LOST; readonly notice: ConnectionLostNotice }
  | { readonly kind: typeof AGENT_PART.COMPACTED; readonly notice: CompactedNotice }
  | { readonly kind: typeof AGENT_PART.SESSION_CLEARED }
  | { readonly kind: typeof AGENT_PART.AGENT_MOVED; readonly mark: AgentMovedMark }
  | { readonly kind: typeof AGENT_PART.GOAL; readonly notice: GoalNotice }
  | { readonly kind: typeof AGENT_PART.TEXT; readonly text: string }
  | {
      readonly kind: typeof AGENT_PART.REASONING;
      /** Empty on a thought its page carried cut, whose words `cut` holds the ends of. */
      readonly text: string;
      readonly cut?: AgentPartCut;
    }
  | {
      readonly kind: typeof AGENT_PART.TOOL;
      readonly tool: string;
      readonly callId: string;
      readonly state: ToolState;
      readonly input: WireValue | undefined;
      /** None while the call has not answered, and on a call whose answer its page carried cut, which `cut` holds the ends of. */
      readonly output: WireValue | undefined;
      /** The error's own text, on a call that ended in one. */
      readonly errorText: string | undefined;
      /** Where the kernel killed the call's command for want of memory, the sandbox's memory as it ran (`out-of-memory-wire.ts`). */
      readonly outOfMemory?: OutOfMemory;
      /** The pictures its answer carried that its runner kept beside the transcript, where it kept any (`conversation-picture-wire.ts`'s `keptPicturesOf`). */
      readonly pictures?: readonly KeptPicture[];
      readonly cut?: AgentPartCut;
    }
  | { readonly kind: typeof AGENT_PART.STEP_START }
  | { readonly kind: typeof AGENT_PART.OTHER }
  | { readonly kind: typeof AGENT_PART.ARRIVED; readonly line: AgentTranscriptMessage };

/**
 * A tool part's state as the tab draws it. Note that a state this build does
 * not know, such as one a newer writer stores, reads as settled by what the
 * part carries, failed where it holds an error and answered otherwise, since
 * read as running it would spin for good; a part with no state is still
 * under way.
 */
function toolState(value: WireValue | undefined, errorText: WireValue | undefined): ToolState {
  if (isToolState(value)) return value;

  if (!isWireString(value)) return TOOL_STATE.INPUT_AVAILABLE;

  return isWireString(errorText) ? TOOL_STATE.OUTPUT_ERROR : TOOL_STATE.OUTPUT_AVAILABLE;
}

/**
 * A stored part read for drawing. The row carries the SDK's own vocabulary
 * rather than one this wire declares, so the read is forgiving: a text or
 * reasoning part without its words, and any kind this build does not know,
 * draws nothing rather than refusing the message.
 */
export function agentPart(part: WireValue): AgentPart {
  if (!isRecord(part) || !isWireString(part.type)) return { kind: AGENT_PART.OTHER };

  if (part.type === AGENT_PART.TEXT || part.type === AGENT_PART.REASONING) {
    return isWireString(part.text)
      ? { kind: part.type, text: part.text }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.USAGE_LIMIT) {
    const notice = Schema.decodeUnknownOption(UsageLimitNoticeSchema)(part.data);

    return Option.isSome(notice)
      ? { kind: AGENT_PART.USAGE_LIMIT, notice: notice.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.CONNECTION_LOST) {
    const notice = Schema.decodeUnknownOption(ConnectionLostNoticeSchema)(part.data);

    return Option.isSome(notice)
      ? { kind: AGENT_PART.CONNECTION_LOST, notice: notice.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.COMPACTED) {
    const notice = Schema.decodeUnknownOption(CompactedNoticeSchema)(part.data);

    return Option.isSome(notice)
      ? { kind: AGENT_PART.COMPACTED, notice: notice.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.SESSION_CLEARED) return { kind: AGENT_PART.SESSION_CLEARED };

  if (part.type === AGENT_PART.AGENT_MOVED) {
    const mark = Schema.decodeUnknownOption(AgentMovedMarkSchema)(part.data);

    return Option.isSome(mark)
      ? { kind: AGENT_PART.AGENT_MOVED, mark: mark.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.GOAL) {
    const notice = Schema.decodeUnknownOption(GoalNoticeSchema)(part.data);

    return Option.isSome(notice)
      ? { kind: AGENT_PART.GOAL, notice: notice.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.STEP_START) return { kind: AGENT_PART.STEP_START };

  if (part.type.startsWith(TOOL_PART_TYPE_PREFIX)) {
    // A native harness's call is read as the call of the same kind, which draws it (`native-tool-calls.ts`).
    const call = drawnCall({
      tool: part.type.slice(TOOL_PART_TYPE_PREFIX.length),
      input: part.input,
      output: part.output,
    });

    const outOfMemory = outOfMemoryOf(part.resultProviderMetadata);
    const pictures = keptPicturesOf(part.resultProviderMetadata);

    return {
      kind: AGENT_PART.TOOL,
      ...call,
      callId: isWireString(part.toolCallId) ? part.toolCallId : "",
      state: toolState(part.state, part.errorText),
      errorText: isWireString(part.errorText) ? part.errorText : undefined,
      ...(outOfMemory === undefined ? undefined : { outOfMemory }),
      ...(pictures === undefined ? undefined : { pictures }),
    };
  }

  return { kind: AGENT_PART.OTHER };
}

/**
 * A part its page carried cut, as the tab draws it: a thought with no words
 * of its own, or a call with no answer of its own, each with the ends it was
 * cut to; a part that is neither draws as it reads.
 */
function cutAgentPart(part: WireValue, cut: PartCut, messageId: string): AgentPart {
  const { field: _field, ...ends } = cut;
  const marked = { ...ends, messageId };

  if (cut.field === PART_CUT_FIELD.TEXT) {
    return { kind: AGENT_PART.REASONING, text: "", cut: marked };
  }

  const read = agentPart(part);

  return read.kind === AGENT_PART.TOOL ? { ...read, cut: marked } : read;
}

/**
 * The call a cut call's whole read answered, read for drawing, where it is
 * the call that was cut (`callId`); none where the read answers another
 * part, as an index read across a deploy that retired a tool would.
 */
export function wholeCallOf(
  read: WireValue,
  callId: string,
): Extract<AgentPart, { readonly kind: typeof AGENT_PART.TOOL }> | undefined {
  const whole = agentPart(read);

  return whole.kind === AGENT_PART.TOOL && whole.callId === callId ? whole : undefined;
}

/** The parts of a message as the tab draws them, in the row's order, each its page carried cut marked so. */
export function agentParts(message: AgentTranscriptMessage): readonly AgentPart[] {
  const read = partsRead.get(message);

  if (read !== undefined) return read;
  const cuts = new Map((message.cutParts ?? []).map((cut) => [cut.index, cut]));

  const parts = message.parts.map((part, index) => {
    const cut = cuts.get(index);

    return cut === undefined ? storedPartRead(part) : cutAgentPart(part, cut, message.id);
  });

  partsRead.set(message, parts);

  return parts;
}

/** An app the conversation's `computer` calls used, named once: what tells it apart from every other (the first call that used it, since the same app on two machines is two apps), its name as the Mac newest answered it, else as the agent typed it, its bundle id, the newest icon and window a call on it kept, and the machine its calls ran on, where an answer named one. */
export interface ComputerApp {
  readonly id: string;
  readonly name: string;
  readonly bundleId: string | undefined;
  readonly icon: string | undefined;
  readonly window: KeptPicture | undefined;
  readonly machine: CallMachine | undefined;
}

/** The apps a conversation's `computer` calls used: the one each call used, by its call; the one each spelling names, folded to lower case, on the machine it was newest used on; and the one each spelling names on each machine, by the machine's id. */
export interface ComputerApps {
  readonly byCall: ReadonlyMap<string, ComputerApp>;
  readonly bySpelling: ReadonlyMap<string, ComputerApp>;
  readonly byMachine: ReadonlyMap<string, ReadonlyMap<string, ComputerApp>>;
}

/** A `computer` call as the resolver reads it, in the transcript's order. */
interface ComputerCallSeen {
  readonly callId: string;
  readonly typed: string | undefined;
  readonly answered: string | undefined;
  readonly bundleId: string | undefined;
  readonly icon: string | undefined;
  readonly window: KeptPicture | undefined;
  readonly machine: CallMachine | undefined;
}

/** Which app each call used, and which app each spelling names, by the resolver's own key for the app. */
interface AppKeys {
  readonly byCall: ReadonlyMap<ComputerCallSeen, string>;
  readonly bySpelling: ReadonlyMap<string, string>;
}

/** What the calls on one app on one machine kept, the newest of each, and the first call on it, which names it. */
type AppHeld = Omit<ComputerCallSeen, "callId"> & { readonly firstCallId: string };

/** Every way a call names its app, folded to one case: as its input spelled it, and as its answer named it, by name and by bundle id. */
function spellingsOf(call: ComputerCallSeen): string[] {
  return [call.typed, call.answered, call.bundleId].flatMap((spelled) =>
    spelled === undefined ? [] : [spelled.toLowerCase()],
  );
}

/** Every `computer` call of the transcript that names an app, in order: listing the apps names none. */
function computerCallsSeen(messages: readonly AgentTranscriptMessage[]): ComputerCallSeen[] {
  const seen: ComputerCallSeen[] = [];

  for (const message of messages) {
    for (const part of agentParts(message)) {
      if (part.kind !== AGENT_PART.TOOL || part.tool !== AGENT_TOOL.COMPUTER) continue;
      const [called] = calledPicturesOf(part.tool, part.input, part.output);

      seen.push({
        callId: part.callId,
        typed: computerAppName(part.input, undefined),
        answered: computerAppName(undefined, part.output),
        bundleId: computerAppBundleId(part.output),
        icon: computerAppIcon(part.output),
        window: called?.kept === true ? called.picture : undefined,
        machine: callMachineOf(part.output),
      });
    }
  }

  return seen.filter((call) => spellingsOf(call).length > 0);
}

/**
 * Which app each call used, by a key of the resolver's own: the bundle id
 * the Mac answered, else the app an earlier spelling already named, else
 * the call's own name folded to lower case. Note that the bundle ids are
 * read first, over every call, because a call still running names its app
 * only as the agent typed it ("calculator"), and must count as the app its
 * answer, or a later call's, turns out to be.
 */
function appKeysOf(calls: readonly ComputerCallSeen[]): AppKeys {
  const bySpelling = new Map<string, string>();
  const byCall = new Map<ComputerCallSeen, string>();

  for (const call of calls) {
    const bundleId = call.bundleId;

    if (bundleId === undefined) continue;

    for (const spelled of spellingsOf(call)) {
      if (!bySpelling.has(spelled)) bySpelling.set(spelled, bundleId);
    }
  }

  for (const call of calls) {
    const spellings = spellingsOf(call);

    const key =
      call.bundleId ??
      spellings.map((spelled) => bySpelling.get(spelled)).find((named) => named !== undefined) ??
      spellings[0];

    if (key === undefined) continue;
    byCall.set(call, key);

    for (const spelled of spellings) {
      if (!bySpelling.has(spelled)) bySpelling.set(spelled, key);
    }
  }

  return { byCall, bySpelling };
}

/**
 * The machine each app was newest used on, by the resolver's key for the
 * app, which a call whose answer names none counts as: one still running,
 * or one answered before machines were named.
 */
function newestMachinesOf(
  calls: readonly ComputerCallSeen[],
  keys: AppKeys,
): ReadonlyMap<string, CallMachine> {
  const newest = new Map<string, CallMachine>();

  for (const call of calls) {
    const key = keys.byCall.get(call);

    if (key !== undefined && call.machine !== undefined) newest.set(key, call.machine);
  }

  return newest;
}

/**
 * The apps a conversation's `computer` calls used, each named once, which
 * every place that names one reads: a call's row its icon, the stack of the
 * apps in use each app and its window, and a mention of an app its name and
 * icon. An app is one by its bundle id where the Mac answered one, else by
 * its name, on each machine its calls ran on, so the same app on two
 * machines is two apps; a call whose answer names no machine counts as the
 * app on the machine it was newest used on. It is found by every spelling a
 * call gave it, the agent's, the Mac's, and its bundle id, in any case,
 * and on a machine by that machine's id. Each keeps the name the Mac newest
 * answered, else the newest the agent typed, and the newest icon and window
 * a call on it kept.
 */
export function computerAppsOf(messages: readonly AgentTranscriptMessage[]): ComputerApps {
  const calls = computerCallsSeen(messages);
  const keys = appKeysOf(calls);
  const newestOn = newestMachinesOf(calls, keys);
  // Each app's calls as kept, by its machine's id (none where no answer named one) and then its key.
  const held = new Map<string | undefined, Map<string, AppHeld>>();
  // Note that each machine finds an app by the spellings its own calls gave it, since one name may be two apps on two machines.
  const spelledOnMachine = new Map<string, Map<string, string>>();

  const placeOf = (call: ComputerCallSeen) => {
    const key = keys.byCall.get(call);

    return key === undefined ? undefined : { key, machine: call.machine ?? newestOn.get(key) };
  };

  for (const call of calls) {
    const place = placeOf(call);

    if (place === undefined) continue;
    const onMachine = held.get(place.machine?.id) ?? new Map<string, AppHeld>();
    const was = onMachine.get(place.key);

    onMachine.set(place.key, {
      firstCallId: was?.firstCallId ?? call.callId,
      typed: call.typed ?? was?.typed,
      answered: call.answered ?? was?.answered,
      bundleId: call.bundleId ?? was?.bundleId,
      icon: call.icon ?? was?.icon,
      window: call.window ?? was?.window,
      machine: place.machine,
    });

    held.set(place.machine?.id, onMachine);
    const machineId = place.machine?.id;

    if (machineId === undefined) continue;
    const spelled = spelledOnMachine.get(machineId) ?? new Map<string, string>();

    for (const spelling of spellingsOf(call)) {
      if (!spelled.has(spelling)) spelled.set(spelling, place.key);
    }

    spelledOnMachine.set(machineId, spelled);
  }

  const apps = new Map(
    [...held].map(([machineId, onMachine]) => [
      machineId,
      new Map(
        [...onMachine].map(([key, { firstCallId, typed, answered, ...kept }]) => [
          key,
          { id: firstCallId, name: answered ?? typed ?? key, ...kept } satisfies ComputerApp,
        ]),
      ),
    ]),
  );

  const appOf = (machineId: string | undefined, key: string | undefined): ComputerApp[] => {
    const app = key === undefined ? undefined : apps.get(machineId)?.get(key);

    return app === undefined ? [] : [app];
  };

  const spelledOn = (machineId: string, spelled: ReadonlyMap<string, string>) =>
    new Map(
      [...spelled].flatMap(([spelling, key]) =>
        appOf(machineId, key).map((app) => [spelling, app] as const),
      ),
    );

  return {
    byCall: new Map(
      calls.flatMap((call) => {
        const place = placeOf(call);

        return appOf(place?.machine?.id, place?.key).map((app) => [call.callId, app] as const);
      }),
    ),
    bySpelling: new Map(
      [...keys.bySpelling].flatMap(([spelled, key]) =>
        appOf(newestOn.get(key)?.id, key).map((app) => [spelled, app] as const),
      ),
    ),
    byMachine: new Map(
      [...spelledOnMachine].map(
        ([machineId, spelled]) => [machineId, spelledOn(machineId, spelled)] as const,
      ),
    ),
  };
}

/** The app a spelling names among the conversation's, in any case: the agent's, the Mac's name, or its bundle id; on the machine named where one is, else on the machine it was newest used on. */
export function computerAppNamed(
  apps: ComputerApps,
  spelled: string,
  machineId?: string | undefined,
): ComputerApp | undefined {
  const folded = spelled.toLowerCase();

  return machineId === undefined
    ? apps.bySpelling.get(folded)
    : apps.byMachine.get(machineId)?.get(folded);
}

/**
 * Each stored part as read, by the part: a page that rewrites a message
 * keeps every part it did not touch (`keepIdentity`), so a running turn's
 * thousand parts are read once and each read stays the same value, which
 * lets the rows drawn from them stand as they were drawn.
 */
const partRead = new WeakMap<object, AgentPart>();

/** A stored part read for drawing, once per part. */
function storedPartRead(part: WireValue): AgentPart {
  if (!Predicate.isObjectOrArray(part)) return agentPart(part);
  const read = partRead.get(part);

  if (read !== undefined) return read;
  const fresh = agentPart(part);
  partRead.set(part, fresh);

  return fresh;
}

/**
 * Each message's parts as last read, by the message: a message is never
 * changed in place (a page that rewrites one hands a new one), and a
 * running agent's transcript reads every message's parts on every page.
 */
const partsRead = new WeakMap<AgentTranscriptMessage, readonly AgentPart[]>();

/**
 * The coding agent a call started, read off its answer, which is the agent
 * its row opens; nothing for any other call, one still running, or a start
 * refused, which answers no agent.
 */
export function startedAgentOf(part: AgentPart): string | undefined {
  if (
    part.kind !== AGENT_PART.TOOL ||
    (part.tool !== AGENT_TOOL.START_AGENT && part.tool !== RETIRED_TOOL.START_CODING_AGENT)
  ) {
    return undefined;
  }

  const target = toolTarget(part);

  return target?.kind === TOOL_TARGET.AGENT ? target.agent : undefined;
}

/**
 * Whether a call is a delegation to a worker, a coding agent's, the brain's,
 * or a native harness's subagent (`native-tool-calls.ts` draws Codex's spawn
 * as Claude Code's `Agent`), which the tab draws as a subagent's row rather
 * than a call's.
 */
export function delegates(part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>): boolean {
  return part.tool === AGENT_DELEGATE_TOOL || part.tool === EVE_TOOL.WORKER || nativeSubagent(part);
}

/**
 * Whether a delegation is a native harness's subagent, whose own work we
 * keep no transcript of yet, so its row opens no worker's tab.
 */
export function nativeSubagent(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): boolean {
  return part.tool === CLAUDE_CODE_TOOL.AGENT;
}

/**
 * How a worker's row marks where it stands, as its own session reads: still
 * running while it starts or works, at rest once it completed or was
 * stopped, whose own page says which, and failed where it failed.
 */
export function workerToolState(status: AgentStatus): ToolState {
  switch (status) {
    case AGENT_STATUS.STARTING:
    case AGENT_STATUS.RUNNING:
      return TOOL_STATE.INPUT_AVAILABLE;
    case AGENT_STATUS.FAILED:
      return TOOL_STATE.OUTPUT_ERROR;
    case AGENT_STATUS.COMPLETED:
    case AGENT_STATUS.CANCELED:
      return TOOL_STATE.OUTPUT_AVAILABLE;
  }
}

/** Where a worker stands, read from its delegation's part: running until the call answers, then completed, or failed where the call ended in an error. */
export function workerStatusOf(state: ToolState): AgentStatus {
  if (state === TOOL_STATE.OUTPUT_AVAILABLE) return AGENT_STATUS.COMPLETED;

  return state === TOOL_STATE.OUTPUT_ERROR ? AGENT_STATUS.FAILED : AGENT_STATUS.RUNNING;
}

/** The usage limit's notice a worker's call answered with where the plan's limit ended it, which its row draws in its answer's place; none for any other answer. */
export function callUsageLimit(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): UsageLimitNotice | undefined {
  const answer = Schema.decodeUnknownOption(UsageLimitAnswerSchema)(part.output);

  return Option.isSome(answer) ? answer.value.usageLimit : undefined;
}

/** Whether a part is a delegation to a worker (`delegates`). */
export function isDelegation(
  part: AgentPart,
): part is Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }> {
  return part.kind === AGENT_PART.TOOL && delegates(part);
}

/** Claude Code's calls on its task list, each of which the tab draws as the list as it stood after it (`agent-todos.ts`). */
const TASK_CALL_TOOLS: ReadonlySet<string> = new Set([
  CLAUDE_CODE_TOOL.TASK_CREATE,
  CLAUDE_CODE_TOOL.TASK_UPDATE,
  CLAUDE_CODE_TOOL.TASK_LIST,
  CLAUDE_CODE_TOOL.TASK_GET,
]);

/** Whether a tool is one of Claude Code's calls on its task list. */
export function isTaskCall(tool: string): boolean {
  return TASK_CALL_TOOLS.has(tool);
}

/** Whether a tool part carries the agent's to-do list, which the tab draws as the list on a row of its own: a write of the whole list, or a call on Claude Code's task list. */
export function isTodos(
  part: AgentPart,
): part is Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }> {
  return (
    part.kind === AGENT_PART.TOOL && (part.tool === AGENT_TOOL.WRITE_TODOS || isTaskCall(part.tool))
  );
}

/** How the fold reads a part: its words, its reasoning as a note, a delegation as a subagent, a set of pictures, a page, or a recording shown each on a row of its own, a start that began a coding agent counted apart, and every other call grouped with the calls beside it. */
const AGENT_READING: RowReading<AgentPart> = {
  key: (part, index) => {
    if (part.kind === AGENT_PART.TOOL) return part.callId;

    return part.kind === AGENT_PART.ARRIVED ? part.line.id : String(index);
  },
  part: (part) => {
    if (
      part.kind === AGENT_PART.USAGE_LIMIT ||
      part.kind === AGENT_PART.CONNECTION_LOST ||
      part.kind === AGENT_PART.COMPACTED ||
      part.kind === AGENT_PART.SESSION_CLEARED ||
      part.kind === AGENT_PART.AGENT_MOVED ||
      part.kind === AGENT_PART.GOAL
    ) {
      return ROW_PART.NOTICE;
    }

    if (part.kind === AGENT_PART.TEXT) return ROW_PART.WORDS;

    if (part.kind === AGENT_PART.ARRIVED) return ROW_PART.ARRIVED;

    if (part.kind !== AGENT_PART.TOOL) return ROW_PART.NOTE;

    if (isDelegation(part)) return ROW_PART.SUBAGENT;

    if (startedAgentOf(part) !== undefined) return ROW_PART.AGENT;

    // Note that what the agent showed is never grouped, because a group folds closed once the agent moves on and would fold the pictures with it.
    return isShownSet(part) || isShownPage(part) || keptRecording(part)
      ? ROW_PART.LONE_CALL
      : ROW_PART.CALL;
  },
  running: (part) =>
    part.kind === AGENT_PART.TOOL &&
    (part.state === TOOL_STATE.INPUT_STREAMING || part.state === TOOL_STATE.INPUT_AVAILABLE),
};

/** No subagent's session saying where it stands. */
const NO_WORKERS: ReadonlyMap<string, ToolState> = new Map();

/** What a tab knows of a turn beyond its message, which its rows read. */
interface AgentTurnPlace {
  /** Where each call's subagent stands as its own session says, which its row draws over the call's own state, since a call may settle the moment its worker is under way. */
  readonly workers?: ReadonlyMap<string, ToolState>;
  /** The developer's lines that reached the turn while it ran (`arrivedIn`), each drawn among its parts after the steps it arrived after. */
  readonly arrived?: readonly AgentTranscriptMessage[];
  /** Whether a call's delegation opened the turn (`voice-call-lines.ts`'s `delegatedTurnsOf`), which folds its words with its work once it has finished. */
  readonly delegated?: boolean;
}

/** The `connection_execute` calls among the parts that an integration's own call ran under, by their ids. */
function runConnectionCalls(parts: readonly AgentPart[]): ReadonlySet<string> {
  return new Set(
    parts.flatMap((part) => {
      const remote =
        part.kind === AGENT_PART.TOOL ? remoteCallOf(part.tool, part.input) : undefined;

      return remote === undefined ? [] : [remote.call.parentCallId];
    }),
  );
}

type ToolPart = Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;

/** Whether a part is a `show_media` call, or a `show_image` one, that showed its pictures, which a reader reads as their own and never folds away. */
export function isShownSet(part: AgentPart): part is ToolPart {
  return (
    part.kind === AGENT_PART.TOOL &&
    isShowMediaTool(part.tool) &&
    part.state === TOOL_STATE.OUTPUT_AVAILABLE &&
    isRecord(part.output) &&
    part.output.status === ACTION_RESULT_STATUS.ACCEPTED
  );
}

/**
 * Whether a part is a `show_page` call, whose page is drawn under its row
 * and, as a set of pictures is, never folds away. Note that the call stands
 * on a row of its own from the moment it starts, not only once it showed
 * its page, so a row opened while it runs stays open as the page lands.
 */
function isShownPage(part: AgentPart): boolean {
  return part.kind === AGENT_PART.TOOL && part.tool === AGENT_TOOL.SHOW_PAGE;
}

/** Whether a part is a browser call that kept a recording, which a reader watches as a shown set and never folds away. */
function keptRecording(part: AgentPart): boolean {
  return part.kind === AGENT_PART.TOOL && recordedVideosOf(part.tool, part.output).length > 0;
}

/**
 * A `show_media` or `show_image` call its tool refused, as the call that failed it is: the
 * service answers a refusal as an output carrying why, so the row reads
 * the reason as its error, its line wears the failed mark, and no picture
 * waits for bytes that were never kept; nothing for any other part.
 */
function refusedSet(part: AgentPart): ToolPart | undefined {
  if (part.kind !== AGENT_PART.TOOL || !isShowMediaTool(part.tool)) return undefined;

  if (part.state !== TOOL_STATE.OUTPUT_AVAILABLE || !isRecord(part.output)) return undefined;
  const reason = part.output.reason;

  if (part.output.status !== ACTION_RESULT_STATUS.REJECTED || !isWireString(reason))
    return undefined;

  return { ...part, state: TOOL_STATE.OUTPUT_ERROR, errorText: reason };
}

function listOf(value: UnparsedWireValue, key: string): readonly WireValue[] {
  if (!isRecord(value)) return [];
  const list = value[key];

  return Array.isArray(list) ? list : [];
}

/** Two shown sets as one: the first's call, both sets' pictures in order. */
function joinedSets(first: ToolPart, second: ToolPart): ToolPart {
  return {
    ...first,
    input: { images: [...listOf(first.input, "images"), ...listOf(second.input, "images")] },
    output: {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      pictures: [...listOf(first.output, "pictures"), ...listOf(second.output, "pictures")],
    },
  };
}

/**
 * The parts of a message a row is drawn from: every part but a step
 * boundary, a kind this build does not draw, and a `connection_execute`
 * whose integration's own call stands in the message; and every run of
 * shown sets, one straight after another, joined into one set, as the
 * parallel calls of one step are meant to be. Note that such a wrapper is
 * left out, because the call it ran is the same call told twice, and that
 * one with no such call, or one that failed, keeps its row, because its row
 * is where it, or its error, is read. Each line that reached the turn
 * while it ran stands ahead of the first step after the steps it arrived
 * after, or at the end where that step has not begun.
 */
function drawnParts(
  message: AgentTranscriptMessage,
  arrived: readonly AgentTranscriptMessage[] = [],
): readonly AgentPart[] {
  return drawnOf(arrivedParts(message, arrived));
}

/** Parts as a row is drawn from them (`drawnParts`). */
function drawnOf(parts: readonly AgentPart[]): readonly AgentPart[] {
  const ran = runConnectionCalls(parts);
  const drawn: AgentPart[] = [];

  for (const part of parts) {
    if (part.kind === AGENT_PART.STEP_START || part.kind === AGENT_PART.OTHER) continue;

    if (
      part.kind === AGENT_PART.TOOL &&
      part.tool === CONNECTION_TOOL.EXECUTE &&
      part.state !== TOOL_STATE.OUTPUT_ERROR &&
      ran.has(part.callId)
    ) {
      continue;
    }

    const last = drawn.at(-1);
    const refusal = refusedSet(part);

    if (refusal !== undefined) {
      drawn.push(refusal);
      continue;
    }

    if (last !== undefined && isShownSet(last) && isShownSet(part)) {
      drawn[drawn.length - 1] = joinedSets(last, part);
    } else {
      drawn.push(part);
    }
  }

  return drawn;
}

/** The steps of its turn a line arrived after; none for a line no turn took in under way. */
function afterStepOf(line: AgentTranscriptMessage): number {
  return line.arrivedIn?.afterStep ?? 0;
}

/** A message's parts with each line that reached its turn while it ran (`arrived`) placed among them as an ARRIVED part: ahead of the first step after the steps it arrived after, or at the end where that step has not begun. */
export function arrivedParts(
  message: AgentTranscriptMessage,
  arrived: readonly AgentTranscriptMessage[] = [],
): readonly AgentPart[] {
  const parts = agentParts(message);

  if (arrived.length === 0) return parts;
  const placed: AgentPart[] = [];
  const waiting = arrived.toSorted((a, b) => afterStepOf(a) - afterStepOf(b));
  let begun = 0;

  const arrive = (steps: number) => {
    while (waiting[0] !== undefined && afterStepOf(waiting[0]) <= steps) {
      const line = waiting.shift();

      if (line !== undefined) placed.push({ kind: AGENT_PART.ARRIVED, line });
    }
  };

  for (const part of parts) {
    if (part.kind === AGENT_PART.STEP_START) {
      arrive(begun);
      begun += 1;
    }

    placed.push(part);
  }

  arrive(Number.POSITIVE_INFINITY);

  return placed;
}

/**
 * The summary of a turn's last `end_turn`, where that call was taken: what
 * its developer read as the turn's reply while Done and follow-ups stood,
 * which a transcript written then still holds; none where the turn ended
 * in its own words, or the call was refused or has not answered.
 */
export function endTurnSummary(parts: readonly AgentPart[]): string | undefined {
  // Note that the last call stands for the turn, so a later refused one hides an earlier one taken.
  const ended = parts.findLast(
    (part) => part.kind === AGENT_PART.TOOL && part.tool === RETIRED_TOOL.END_TURN,
  );

  if (
    ended?.kind !== AGENT_PART.TOOL ||
    ended.state !== TOOL_STATE.OUTPUT_AVAILABLE ||
    // Note that a call a turn ended before it answered is kept as available too, so only an answer that took it counts.
    !isRecord(ended.output) ||
    ended.output.status !== ACTION_RESULT_STATUS.ACCEPTED ||
    !isRecord(ended.input)
  ) {
    return undefined;
  }

  const { summary } = ended.input;

  return isWireString(summary) && summary.trim() !== "" ? summary.trim() : undefined;
}

/**
 * One of the agent's turns as the rows every transcript draws, folded as
 * `turn-rows.ts` folds a turn. A step boundary and a part
 * this build does not draw are left out, because the parts keep one rhythm
 * across them. The turn moves while the agent may still write to it, which
 * is its last message; any other has ended. A worker's session folds as
 * its agent's does, since a run of calls reads the same whoever made it.
 * The agent's words and every set of pictures, page, and recording it
 * showed stand on rows of their own, never folded, and its words too but
 * on a finished turn a call's delegation opened (`delegated`). A line that reached the
 * turn while it ran (`arrived`) stands among its parts where it arrived.
 */
export function agentRows(
  message: AgentTranscriptMessage,
  moving: boolean,
  { workers = NO_WORKERS, arrived = [], delegated = false }: AgentTurnPlace = {},
): readonly TurnRow<AgentPart>[] {
  const drawn = drawnParts(message, arrived);
  // Note that a turn that ended with the retired `end_turn` reads its summary as its reply, and the words it wrote on the way as notes, which fold away with its work.
  const summary = moving ? undefined : endTurnSummary(drawn);

  const reply: AgentPart | undefined =
    summary === undefined ? undefined : { kind: AGENT_PART.TEXT, text: summary };

  const parts = reply === undefined ? drawn : [...drawn, reply];

  const reading: RowReading<AgentPart> = {
    ...AGENT_READING,
    part: (part) =>
      reply !== undefined && part.kind === AGENT_PART.TEXT && part !== reply
        ? ROW_PART.NOTE
        : AGENT_READING.part(part),
    running: (part) =>
      AGENT_READING.running(part) ||
      (part.kind === AGENT_PART.TOOL && workers.get(part.callId) === TOOL_STATE.INPUT_AVAILABLE),
  };

  return turnRows(parts, reading, { moving, delegated });
}

/**
 * A stretch of a turn's parts, such as a Manager's turn's work folded over
 * its chat (`manager-chat-view.ts`), as the rows every transcript
 * draws, folded as the turn's own would be. Each part keeps the cut it was
 * read with, so a cut answer still reads its whole from the turn it is of.
 */
export function workRows(
  parts: readonly AgentPart[],
  moving: boolean,
): readonly TurnRow<AgentPart>[] {
  return turnRows(drawnOf(parts), AGENT_READING, { moving });
}

/** One of a transcript's rows as the tab draws it, with the developer's lines that reached it while its turn ran. */
export interface PlacedMessage {
  readonly message: AgentTranscriptMessage;
  /** The lines its turn took in under way (`arrivedIn`), oldest first; none on any row but a turn's journal. */
  readonly arrived: readonly AgentTranscriptMessage[];
}

/**
 * The rows with each line that follows the newest turn while it is still
 * open placed in that turn after the steps it has begun, as a line it takes
 * in is placed once the service says where it arrived. Note that such a
 * line steers the turn, and drawn below it, it would stand the turn as
 * done, offering a finished turn's actions, then move into it as the
 * service takes it. A line that did not go (`unsent`) reached no turn, so
 * it stands where the order puts it, as does every line of a call, either
 * speaker's, which stands in the order it was said (`voice-call-lines.ts`'s
 * `callItemsOf`).
 */
function steeringPlaced(
  messages: readonly AgentTranscriptMessage[],
  unsent: (id: string) => boolean,
): readonly AgentTranscriptMessage[] {
  const at = messages.findLastIndex(isAgentTurn);
  const journal = messages[at];

  if (journal === undefined || journal.finishedAt !== undefined) return messages;
  const begun = agentParts(journal).filter((part) => part.kind === AGENT_PART.STEP_START).length;
  const arrivedIn = { journalId: journal.id, afterStep: begun };

  return messages.map((message, index) =>
    index > at &&
    message.role === MESSAGE_ROLE.USER &&
    message.arrivedIn === undefined &&
    spokenLineOf(message) === undefined &&
    !unsent(message.id)
      ? { ...message, arrivedIn }
      : message,
  );
}

/**
 * A transcript's rows with each line that reached a turn under way moved
 * into that turn's journal, which draws it where it arrived, out of the
 * order the service keeps, where the journal closed behind it. A line whose
 * journal is not among the rows, as when its page is still to land, stands
 * where the order puts it, as every line does from a service older than it.
 */
export function placedMessages(
  messages: readonly AgentTranscriptMessage[],
  unsent: (id: string) => boolean = () => false,
): readonly PlacedMessage[] {
  const shown = steeringPlaced(messages, unsent);

  const journals = new Set(shown.filter(isAgentTurn).map((each) => each.id));

  const arrived = new Map<string, AgentTranscriptMessage[]>();

  // A line of a call is never moved into a turn, even one the service says took it under way: it stands where it was said.
  const placedIn = (message: AgentTranscriptMessage) => {
    const journal = message.arrivedIn?.journalId;

    return journal !== undefined && journals.has(journal) && spokenLineOf(message) === undefined
      ? journal
      : undefined;
  };

  for (const message of shown) {
    const journal = placedIn(message);

    if (journal === undefined) continue;
    arrived.set(journal, [...(arrived.get(journal) ?? []), message]);
  }

  return shown.flatMap((message) =>
    placedIn(message) === undefined ? [{ message, arrived: arrived.get(message.id) ?? [] }] : [],
  );
}

/** A stretch of a turn's rows as the tab draws it: the turn's own rows, or a line that reached it while it ran, which stands between them as the developer's own message. */
export type TurnStretch =
  | { readonly line: AgentTranscriptMessage; readonly rows?: undefined }
  | { readonly line?: undefined; readonly rows: readonly TurnRow<AgentPart>[] };

/** A turn's rows cut at every line that reached it while it ran, so the tab draws each line as a message of its own between the turn's work before and after it. */
export function turnStretches(rows: readonly TurnRow<AgentPart>[]): readonly TurnStretch[] {
  const stretches: TurnStretch[] = [];
  let run: TurnRow<AgentPart>[] = [];

  for (const row of rows) {
    if (row.kind !== TURN_ROW.BLOCK || row.block.kind !== AGENT_PART.ARRIVED) {
      run.push(row);
      continue;
    }

    if (run.length > 0) stretches.push({ rows: run });
    run = [];
    stretches.push({ line: row.block.line });
  }

  if (run.length > 0 || stretches.length === 0) stretches.push({ rows: run });

  return stretches;
}

/** A message's words: the summary of the turn's `end_turn` where it ended with one, which is its reply, or else its text parts, one paragraph each; what a copy of a turn carries and what the developer's line reads as. */
export function messageWords(message: AgentTranscriptMessage): string {
  const parts = agentParts(message);

  return (
    endTurnSummary(parts) ??
    parts.flatMap((part) => (part.kind === AGENT_PART.TEXT ? [part.text] : [])).join("\n\n")
  );
}
