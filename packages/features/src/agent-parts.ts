import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireArray,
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
  FOLDER_FALLBACK_PART,
  type FolderFallbackNotice,
  FolderFallbackNoticeSchema,
  GOAL_PART,
  type GoalNotice,
  GoalNoticeSchema,
  isToolPartState,
  SESSION_CLEARED_PART,
  TOOL_PART_STATE,
  type ToolPartState,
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
import {
  type CallMachine,
  callMachineOf,
  computerAppBundleId,
  computerAppIcon,
  computerAppName,
  type DraftedMcpServer,
  remoteCallOf,
  TOOL_TARGET,
  toolCallView,
  toolTarget,
} from "./tool-call-model.js";
import {
  CALL_KIND,
  ROW_PART,
  type RowReading,
  TURN_ROW,
  type TurnRow,
  turnRows,
} from "./turn-rows.js";
import { isAgentTurn, spokenLineOf } from "./voice-call-lines.js";
import { loadingWords } from "./words.js";

export const AGENT_PART = {
  USAGE_LIMIT: USAGE_LIMIT_PART,
  CONNECTION_LOST: CONNECTION_LOST_PART,
  COMPACTED: COMPACTED_PART,
  SESSION_CLEARED: SESSION_CLEARED_PART,
  AGENT_MOVED: AGENT_MOVED_PART,
  GOAL: GOAL_PART,
  FOLDER_FALLBACK: FOLDER_FALLBACK_PART,
  TEXT: "text",
  REASONING: "reasoning",
  TOOL: "tool",
  STEP_START: "step-start",
  OTHER: "other",
  ARRIVED: "arrived",
} as const;

const TOOL_PART_TYPE_PREFIX = "tool-";

export type AgentPartCut = Omit<PartCut, "field"> & { readonly messageId: string };

export const WHOLE_PART = {
  CUT: "cut",
  READING: "reading",
  WHOLE: "whole",
  FAILED: "failed",
} as const;

export type WholePartState = (typeof WHOLE_PART)[keyof typeof WHOLE_PART];

export type WholePartRead =
  | { readonly state: typeof WHOLE_PART.READING | typeof WHOLE_PART.FAILED }
  | { readonly state: typeof WHOLE_PART.WHOLE; readonly part: WireValue };

export const CUT_PART_WORDS = {
  THOUGHT: loadingWords("the whole thought"),
  OUTPUT: loadingWords("the whole output"),
} as const;

export function cutPartText(cut: Pick<AgentPartCut, "head" | "tail" | "bytes">): string {
  return `${cut.head}\n\n… ${formatBytes(cut.bytes)} in all; only its start and end could be read …\n\n${cut.tail}`;
}

export const TRANSCRIPT_EMPTY_LINE = "No messages yet";

export const THOUGHT_LINE = "Thought";

const LEADING_BLANK_LINES = /^(?:[^\S\n]*\n)+/u;

const THOUGHT_PREVIEW_LENGTH = 400;

export function thoughtPreview(text: string): string {
  return cardTitle(text).slice(0, THOUGHT_PREVIEW_LENGTH);
}

export function thoughtWords(text: string): string {
  return text.replace(LEADING_BLANK_LINES, "").trimEnd();
}

export type AgentPart =
  | { readonly kind: typeof AGENT_PART.USAGE_LIMIT; readonly notice: UsageLimitNotice }
  | { readonly kind: typeof AGENT_PART.CONNECTION_LOST; readonly notice: ConnectionLostNotice }
  | { readonly kind: typeof AGENT_PART.COMPACTED; readonly notice: CompactedNotice }
  | { readonly kind: typeof AGENT_PART.SESSION_CLEARED }
  | { readonly kind: typeof AGENT_PART.AGENT_MOVED; readonly mark: AgentMovedMark }
  | { readonly kind: typeof AGENT_PART.GOAL; readonly notice: GoalNotice }
  | { readonly kind: typeof AGENT_PART.FOLDER_FALLBACK; readonly notice: FolderFallbackNotice }
  | { readonly kind: typeof AGENT_PART.TEXT; readonly text: string }
  | {
      readonly kind: typeof AGENT_PART.REASONING;
      readonly text: string;
      readonly cut?: AgentPartCut;
    }
  | {
      readonly kind: typeof AGENT_PART.TOOL;
      readonly tool: string;
      readonly callId: string;
      readonly state: ToolPartState;
      readonly input: WireValue | undefined;
      readonly output: WireValue | undefined;
      readonly errorText: string | undefined;
      readonly outOfMemory?: OutOfMemory;
      readonly pictures?: readonly KeptPicture[];
      readonly cut?: AgentPartCut;
    }
  | { readonly kind: typeof AGENT_PART.STEP_START }
  | { readonly kind: typeof AGENT_PART.OTHER }
  | { readonly kind: typeof AGENT_PART.ARRIVED; readonly line: AgentTranscriptMessage };

function toolState(value: WireValue | undefined, errorText: WireValue | undefined): ToolPartState {
  if (!isWireString(value)) return TOOL_PART_STATE.INPUT_AVAILABLE;

  if (isToolPartState(value)) return value;

  return isWireString(errorText) ? TOOL_PART_STATE.OUTPUT_ERROR : TOOL_PART_STATE.OUTPUT_AVAILABLE;
}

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

  if (part.type === AGENT_PART.FOLDER_FALLBACK) {
    const notice = Schema.decodeUnknownOption(FolderFallbackNoticeSchema)(part.data);

    return Option.isSome(notice)
      ? { kind: AGENT_PART.FOLDER_FALLBACK, notice: notice.value }
      : { kind: AGENT_PART.OTHER };
  }

  if (part.type === AGENT_PART.STEP_START) return { kind: AGENT_PART.STEP_START };

  if (part.type.startsWith(TOOL_PART_TYPE_PREFIX)) {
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

function cutAgentPart(part: WireValue, cut: PartCut, messageId: string): AgentPart {
  const { field: _field, ...ends } = cut;
  const marked = { ...ends, messageId };

  if (cut.field === PART_CUT_FIELD.TEXT) {
    return { kind: AGENT_PART.REASONING, text: "", cut: marked };
  }

  const read = agentPart(part);

  return read.kind === AGENT_PART.TOOL ? { ...read, cut: marked } : read;
}

export function wholeCallOf(
  read: WireValue,
  callId: string,
): Extract<AgentPart, { readonly kind: typeof AGENT_PART.TOOL }> | undefined {
  const whole = agentPart(read);

  return whole.kind === AGENT_PART.TOOL && whole.callId === callId ? whole : undefined;
}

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

export function sleepsNow(messages: readonly AgentTranscriptMessage[]): boolean {
  const last = messages.findLast((message) => message.role !== MESSAGE_ROLE.USER);

  if (last === undefined) return false;
  const call = agentParts(last).findLast((part) => part.kind === AGENT_PART.TOOL);

  return (
    call?.kind === AGENT_PART.TOOL &&
    call.tool === AGENT_TOOL.SLEEP &&
    (call.state === TOOL_PART_STATE.INPUT_AVAILABLE ||
      call.state === TOOL_PART_STATE.INPUT_STREAMING)
  );
}

export interface ComputerApp {
  readonly id: string;
  readonly name: string;
  readonly bundleId: string | undefined;
  readonly icon: string | undefined;
  readonly window: KeptPicture | undefined;
  readonly machine: CallMachine | undefined;
}

export interface ComputerApps {
  readonly byCall: ReadonlyMap<string, ComputerApp>;
  readonly bySpelling: ReadonlyMap<string, ComputerApp>;
  readonly byMachine: ReadonlyMap<string, ReadonlyMap<string, ComputerApp>>;
}

interface ComputerCallSeen {
  readonly callId: string;
  readonly typed: string | undefined;
  readonly answered: string | undefined;
  readonly bundleId: string | undefined;
  readonly icon: string | undefined;
  readonly window: KeptPicture | undefined;
  readonly machine: CallMachine | undefined;
}

interface AppKeys {
  readonly byCall: ReadonlyMap<ComputerCallSeen, string>;
  readonly bySpelling: ReadonlyMap<string, string>;
}

type AppHeld = Omit<ComputerCallSeen, "callId"> & { readonly firstCallId: string };

function spellingsOf(call: ComputerCallSeen): string[] {
  return [call.typed, call.answered, call.bundleId].flatMap((spelled) =>
    spelled === undefined ? [] : [spelled.toLowerCase()],
  );
}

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

export function computerAppsOf(messages: readonly AgentTranscriptMessage[]): ComputerApps {
  const calls = computerCallsSeen(messages);
  const keys = appKeysOf(calls);
  const newestOn = newestMachinesOf(calls, keys);
  const held = new Map<string | undefined, Map<string, AppHeld>>();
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

const partRead = new WeakMap<object, AgentPart>();

function storedPartRead(part: WireValue): AgentPart {
  if (!Predicate.isObjectOrArray(part)) return agentPart(part);
  const read = partRead.get(part);

  if (read !== undefined) return read;
  const fresh = agentPart(part);
  partRead.set(part, fresh);

  return fresh;
}

const partsRead = new WeakMap<AgentTranscriptMessage, readonly AgentPart[]>();

function startedAgentOf(part: AgentPart): string | undefined {
  if (
    part.kind !== AGENT_PART.TOOL ||
    (part.tool !== AGENT_TOOL.START_AGENT && part.tool !== RETIRED_TOOL.START_CODING_AGENT)
  ) {
    return undefined;
  }

  const target = toolTarget(part);

  return target?.kind === TOOL_TARGET.AGENT ? target.agent : undefined;
}

export function delegates(part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>): boolean {
  return part.tool === AGENT_DELEGATE_TOOL || part.tool === EVE_TOOL.WORKER || nativeSubagent(part);
}

export function nativeSubagent(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): boolean {
  return part.tool === CLAUDE_CODE_TOOL.AGENT;
}

export function workerToolState(status: AgentStatus): ToolPartState {
  switch (status) {
    case AGENT_STATUS.STARTING:
    case AGENT_STATUS.RUNNING:
      return TOOL_PART_STATE.INPUT_AVAILABLE;
    case AGENT_STATUS.FAILED:
      return TOOL_PART_STATE.OUTPUT_ERROR;
    case AGENT_STATUS.COMPLETED:
    case AGENT_STATUS.CANCELED:
      return TOOL_PART_STATE.OUTPUT_AVAILABLE;
  }
}

export function workerStatusOf(state: ToolPartState): AgentStatus {
  if (state === TOOL_PART_STATE.OUTPUT_AVAILABLE) return AGENT_STATUS.COMPLETED;

  return state === TOOL_PART_STATE.OUTPUT_ERROR ? AGENT_STATUS.FAILED : AGENT_STATUS.RUNNING;
}

export function callUsageLimit(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): UsageLimitNotice | undefined {
  const answer = Schema.decodeUnknownOption(UsageLimitAnswerSchema)(part.output);

  return Option.isSome(answer) ? answer.value.usageLimit : undefined;
}

export function isDelegation(
  part: AgentPart,
): part is Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }> {
  return part.kind === AGENT_PART.TOOL && delegates(part);
}

const TASK_CALL_TOOLS: ReadonlySet<string> = new Set([
  CLAUDE_CODE_TOOL.TASK_CREATE,
  CLAUDE_CODE_TOOL.TASK_UPDATE,
  CLAUDE_CODE_TOOL.TASK_LIST,
  CLAUDE_CODE_TOOL.TASK_GET,
]);

export function isTaskCall(tool: string): boolean {
  return TASK_CALL_TOOLS.has(tool);
}

export function isTodos(
  part: AgentPart,
): part is Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }> {
  return (
    part.kind === AGENT_PART.TOOL && (part.tool === AGENT_TOOL.WRITE_TODOS || isTaskCall(part.tool))
  );
}

function isNotice(part: AgentPart): boolean {
  return (
    part.kind === AGENT_PART.USAGE_LIMIT ||
    part.kind === AGENT_PART.CONNECTION_LOST ||
    part.kind === AGENT_PART.COMPACTED ||
    part.kind === AGENT_PART.SESSION_CLEARED ||
    part.kind === AGENT_PART.AGENT_MOVED ||
    part.kind === AGENT_PART.GOAL ||
    part.kind === AGENT_PART.FOLDER_FALLBACK
  );
}

export function isUsageHold(part: AgentPart): boolean {
  return (
    part.kind === AGENT_PART.USAGE_LIMIT &&
    part.notice.moved === undefined &&
    part.notice.resetsAt !== null
  );
}

export function holdsOnlyNotices(message: AgentTranscriptMessage): boolean {
  const drawn = drawnParts(message);

  return drawn.length > 0 && drawn.every(isNotice);
}

const AGENT_READING: RowReading<AgentPart> = {
  key: (part, index) => {
    if (part.kind === AGENT_PART.TOOL) return part.callId;

    return part.kind === AGENT_PART.ARRIVED ? part.line.id : String(index);
  },
  part: (part) => {
    if (isNotice(part)) return ROW_PART.NOTICE;

    if (part.kind === AGENT_PART.TEXT) return ROW_PART.WORDS;

    if (part.kind === AGENT_PART.ARRIVED) return ROW_PART.ARRIVED;

    if (part.kind !== AGENT_PART.TOOL) return ROW_PART.NOTE;

    if (isDelegation(part)) return ROW_PART.SUBAGENT;

    if (startedAgentOf(part) !== undefined) return ROW_PART.AGENT;

    return isShownSet(part) ||
      isShownPage(part) ||
      keptRecording(part) ||
      draftedMcpServer(part) !== undefined
      ? ROW_PART.LONE_CALL
      : ROW_PART.CALL;
  },
  running: (part) =>
    part.kind === AGENT_PART.TOOL &&
    (part.state === TOOL_PART_STATE.INPUT_STREAMING ||
      part.state === TOOL_PART_STATE.INPUT_AVAILABLE),
};

const NO_WORKERS: ReadonlyMap<string, ToolPartState> = new Map();

interface AgentTurnPlace {
  readonly workers?: ReadonlyMap<string, ToolPartState>;
  readonly arrived?: readonly AgentTranscriptMessage[];
  readonly delegated?: boolean;
  readonly holdDocked?: boolean;
}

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

export function isShownSet(part: AgentPart): part is ToolPart {
  return (
    part.kind === AGENT_PART.TOOL &&
    isShowMediaTool(part.tool) &&
    part.state === TOOL_PART_STATE.OUTPUT_AVAILABLE &&
    isRecord(part.output) &&
    part.output.status === ACTION_RESULT_STATUS.ACCEPTED
  );
}

function isShownPage(part: AgentPart): boolean {
  return part.kind === AGENT_PART.TOOL && part.tool === AGENT_TOOL.SHOW_PAGE;
}

export function draftedMcpServer(part: AgentPart): DraftedMcpServer | undefined {
  if (part.kind !== AGENT_PART.TOOL || part.tool !== AGENT_TOOL.DRAFT_MCP_SERVER) return undefined;
  const view = toolCallView(part);

  return view.kind === CALL_KIND.MCP_SERVER_DRAFT ? view.draft : undefined;
}

function keptRecording(part: AgentPart): boolean {
  return part.kind === AGENT_PART.TOOL && recordedVideosOf(part.tool, part.output).length > 0;
}

function refusedSet(part: AgentPart): ToolPart | undefined {
  if (part.kind !== AGENT_PART.TOOL || !isShowMediaTool(part.tool)) return undefined;

  if (part.state !== TOOL_PART_STATE.OUTPUT_AVAILABLE || !isRecord(part.output)) return undefined;
  const reason = part.output.reason;

  if (part.output.status !== ACTION_RESULT_STATUS.REJECTED || !isWireString(reason))
    return undefined;

  return { ...part, state: TOOL_PART_STATE.OUTPUT_ERROR, errorText: reason };
}

function listOf(value: UnparsedWireValue, key: string): readonly WireValue[] {
  if (!isRecord(value)) return [];
  const list = value[key];

  return isWireArray(list) ? list : [];
}

function joinedSets(first: ToolPart, second: ToolPart): ToolPart {
  const firstImages = listOf(first.input, "images");
  const secondImages = listOf(second.input, "images");
  const firstPictures = listOf(first.output, "pictures");
  const secondPictures = listOf(second.output, "pictures");

  return {
    ...first,
    input: { images: [...firstImages, ...secondImages] },
    output: {
      status: ACTION_RESULT_STATUS.ACCEPTED,
      pictures: [
        ...firstPictures.slice(0, firstImages.length),
        ...secondPictures.slice(0, secondImages.length),
        ...firstPictures.slice(firstImages.length),
        ...secondPictures.slice(secondImages.length),
      ],
    },
  };
}

function drawnParts(
  message: AgentTranscriptMessage,
  arrived: readonly AgentTranscriptMessage[] = [],
): readonly AgentPart[] {
  return drawnOf(arrivedParts(message, arrived));
}

function drawnOf(parts: readonly AgentPart[]): readonly AgentPart[] {
  const ran = runConnectionCalls(parts);
  const drawn: AgentPart[] = [];

  for (const part of parts) {
    if (part.kind === AGENT_PART.STEP_START || part.kind === AGENT_PART.OTHER) continue;

    if (
      part.kind === AGENT_PART.TOOL &&
      part.tool === CONNECTION_TOOL.EXECUTE &&
      part.state !== TOOL_PART_STATE.OUTPUT_ERROR &&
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

function afterStepOf(line: AgentTranscriptMessage): number {
  return line.arrivedIn?.afterStep ?? 0;
}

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

export function endTurnSummary(parts: readonly AgentPart[]): string | undefined {
  const ended = parts.findLast(
    (part) => part.kind === AGENT_PART.TOOL && part.tool === RETIRED_TOOL.END_TURN,
  );

  if (
    ended?.kind !== AGENT_PART.TOOL ||
    ended.state !== TOOL_PART_STATE.OUTPUT_AVAILABLE ||
    !isRecord(ended.output) ||
    ended.output.status !== ACTION_RESULT_STATUS.ACCEPTED ||
    !isRecord(ended.input)
  ) {
    return undefined;
  }

  const { summary } = ended.input;

  return isWireString(summary) && summary.trim() !== "" ? summary.trim() : undefined;
}

export function agentRows(
  message: AgentTranscriptMessage,
  moving: boolean,
  {
    workers = NO_WORKERS,
    arrived = [],
    delegated = false,
    holdDocked = false,
  }: AgentTurnPlace = {},
): readonly TurnRow<AgentPart>[] {
  const drawn = drawnParts(message, arrived).filter((part) => !holdDocked || !isUsageHold(part));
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
      (part.kind === AGENT_PART.TOOL &&
        workers.get(part.callId) === TOOL_PART_STATE.INPUT_AVAILABLE),
  };

  return turnRows(parts, reading, { moving, delegated });
}

export function workRows(
  parts: readonly AgentPart[],
  moving: boolean,
): readonly TurnRow<AgentPart>[] {
  return turnRows(drawnOf(parts), AGENT_READING, { moving });
}

export interface PlacedMessage {
  readonly message: AgentTranscriptMessage;
  readonly arrived: readonly AgentTranscriptMessage[];
}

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

export function placedMessages(
  messages: readonly AgentTranscriptMessage[],
  unsent: (id: string) => boolean = () => false,
): readonly PlacedMessage[] {
  const shown = steeringPlaced(messages, unsent);

  const journals = new Set(shown.filter(isAgentTurn).map((each) => each.id));

  const arrived = new Map<string, AgentTranscriptMessage[]>();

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

export type TurnStretch =
  | { readonly line: AgentTranscriptMessage; readonly rows?: undefined }
  | { readonly line?: undefined; readonly rows: readonly TurnRow<AgentPart>[] };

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

export function messageWords(message: AgentTranscriptMessage): string {
  const parts = agentParts(message);

  return (
    endTurnSummary(parts) ??
    parts.flatMap((part) => (part.kind === AGENT_PART.TEXT ? [part.text] : [])).join("\n\n")
  );
}
