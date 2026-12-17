import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAccountPreferences } from "@repo/database/models/account-store";
import { readAccountTimeZone } from "@repo/database/models/account-time-zone";
import {
  type Agent,
  readNativeHanded,
  recordNativeHanded,
} from "@repo/database/models/agent-store";
import { readDescriptionCommentThreads } from "@repo/database/models/description-comments";
import { listRevisions } from "@repo/database/models/description-revisions";
import { WORKSPACE_MEMORIES } from "@repo/database/models/memory-store";
import { turnsBefore } from "@repo/database/models/message-reads";
import { pendingRunnerHanded } from "@repo/database/models/runner-line-store";
import { readTask } from "@repo/database/models/task-store";
import { listPinnedWorkspaceRules } from "@repo/database/models/workspace-rule-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { workingStyleFrom } from "@repo/settings";
import type { WireValue } from "@repo/wire";
import { Effect, Option, Result, Schema } from "effect";
import { managerMemories, matchWorkspaceMemories } from "../../accounts/workspace-memories.js";
import { SERVER_MEMORY_SEARCH_VIA } from "../../events/server-events.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { standingContext } from "../agent-runtime/standing-context.js";
import { recallSource } from "../memory-provenance.js";
import { recordMemoryRecalls, recordMemorySearch } from "../memory-tools.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import type { SessionTurn } from "../sessions/agent-sessions.js";
import { postsThreads, standingOfAgent, TOOL_GATE } from "../tool-catalog/gates.js";
import { descriptionsDatedFrom } from "../workspace-experiment-on.js";
import {
  handedAfterCompaction,
  handedToldPrompt,
  handedWithPrompt,
  memoriesWithLead,
  movedWords,
  type PromptHeld,
  promptHeldOf,
  resizedWords,
  savedByAnotherSince,
  TURN_ASK,
  TURN_REPLY,
  type TurnAsk,
  type TurnHanded,
  TurnHandedSchema,
  type TurnReply,
  taskKey,
  taskWithLead,
  timeWithLead,
  turnKindWords,
} from "./turn-context.js";
import { workingStyleChangedWords } from "./working-style-lines.js";
import { type HandedRule, rulesChangedWords } from "./workspace-rules-lines.js";

export interface CoderTurn {
  readonly kind: SessionTurn | undefined;
  readonly turnId: string | undefined;
  readonly spoken?: boolean;
  readonly words?: string;
  readonly fresh?: boolean;
}

export interface CoderTurnMessage {
  readonly text: string | undefined;
  readonly handed: TurnHanded;
}

const PREVIOUS_TURN_READ = 2;

const readHanded = Schema.decodeUnknownResult(TurnHandedSchema);
const writeHanded = Schema.encodeUnknownResult(TurnHandedSchema);

const previousTurnStart = (target: ConversationTarget, turnId: string | undefined) =>
  Effect.map(
    turnsBefore(target.userId, target.conversationId, PREVIOUS_TURN_READ, undefined),
    (page) => {
      const previous = page.turns.findLast((turn) => turn.id !== turnId);

      return previous === undefined
        ? undefined
        : (previous.startedAt ?? previous.queuedAt).getTime();
    },
  );

const developerZone = (admitted: AdmittedConversation) =>
  admitted.timeZone === undefined
    ? readAccountTimeZone(admitted.caller).pipe(
        Effect.map(Option.getOrUndefined),
        Effect.tapError(logStoreFailure),
        Effect.orElseSucceed(() => undefined),
      )
    : Effect.succeed(admitted.timeZone);

const taskOf = (
  admitted: AdmittedConversation,
  agent: Agent,
  turn: CoderTurn,
  handed: TurnHanded,
  now: number,
) =>
  Effect.gen(function* () {
    if (agent.taskId === null) return yield* tasklessOf(admitted, turn);
    const taskId = agent.taskId;

    const [stored, comments, since, datedFrom] = yield* Effect.all(
      [
        readTask(admitted.caller, taskId),
        readDescriptionCommentThreads(admitted.caller, taskId),
        previousTurnStart(admitted.target, turn.turnId),
        descriptionsDatedFrom(agent.organizationId),
      ],
      { concurrency: "unbounded" },
    );

    if (Option.isNone(stored)) return undefined;
    const opening = since === undefined;

    const words = [
      stored.value.task.name,
      turn.words ?? "",
      stored.value.brief ?? "",
      stored.value.text,
    ].join("\n");

    const threads = Option.getOrElse(comments, () => []);
    const key = taskKey(stored.value, threads);

    const saved =
      since !== undefined &&
      savedByAnotherSince(
        (yield* listRevisions(admitted.caller, taskId)).revisions,
        since,
        agent.id,
      );

    if (!saved && (opening || key === handed.task)) {
      return { key: opening ? handed.task : key, text: undefined, opening, words };
    }

    const clock = { now, timeZone: admitted.timeZone };

    const text = taskWithLead(standingContext(stored.value, clock, threads, datedFrom));

    return { key, text, opening, words };
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(undefined)),
  );

const tasklessOf = (admitted: AdmittedConversation, turn: CoderTurn) =>
  Effect.map(previousTurnStart(admitted.target, turn.turnId), (since) => ({
    key: undefined,
    text: undefined,
    opening: since === undefined,
    words: turn.words ?? "",
  }));

const memoriesOf = (agent: Agent, words: string) =>
  Effect.gen(function* () {
    const searched = yield* matchWorkspaceMemories(
      agent.userId,
      agent.organizationId,
      words,
      agent.kind === AGENT_KIND.MANAGER ? managerMemories(agent.id) : WORKSPACE_MEMORIES,
    );

    if (Option.isNone(searched)) return undefined;
    const found = searched.value;
    const call = { workspaceId: agent.organizationId, userId: agent.userId };
    yield* recordMemorySearch(call, agent.id, SERVER_MEMORY_SEARCH_VIA.TURN, found.length);

    if (found.length === 0) return undefined;
    yield* recordMemoryRecalls(
      call,
      found.map((memory) => memory.id),
      yield* recallSource(agent),
    );

    return memoriesWithLead(found);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(undefined)),
  );

const workingStyleOf = (agent: Agent, handed: TurnHanded) =>
  Effect.gen(function* () {
    if (handed.toldPrompt === true) return { style: undefined, text: undefined };
    const preferences = yield* readAccountPreferences(agent.userId);
    const style = workingStyleFrom(preferences?.preferences.workingStyle);

    if (handed.workingStyle === style) return { style, text: undefined };
    const standing = yield* standingOfAgent(Option.some(agent));

    const text = workingStyleChangedWords(agent, standing, style);

    return { style: text === undefined ? handed.workingStyle : style, text };
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => ({ style: handed.workingStyle, text: undefined })),
  );

const rulesOf = (agent: Agent, handed: TurnHanded) =>
  Effect.gen(function* () {
    if (handed.toldPrompt === true) return { rules: [], text: undefined };
    const pinned = yield* listPinnedWorkspaceRules(agent.organizationId);
    const rules: readonly HandedRule[] = pinned.map(({ id, text }) => ({ id, text }));

    return { rules, text: rulesChangedWords(handed.rules ?? [], rules) };
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => ({ rules: handed.rules ?? [], text: undefined })),
  );

const promptBased = (turn: CoderTurn, handed: TurnHanded, held: Option.Option<PromptHeld>) => {
  const told = turn.fresh === true ? handedToldPrompt(handed) : handed;

  return Option.isSome(held) ? handedWithPrompt(told, held.value) : told;
};

function turnReplyOf(agent: Agent): TurnReply {
  return agent.kind === AGENT_KIND.MANAGER ? TURN_REPLY.SEND_TO_USER : TURN_REPLY.LAST_MESSAGE;
}

const turnAskOf = (
  agent: Agent,
  turn: CoderTurn,
  handed: TurnHanded,
  reply: TurnReply,
): Effect.Effect<TurnAsk, never, DatabaseServices> => {
  if (turn.spoken === true || handed.spoken !== true || reply === TURN_REPLY.SEND_TO_USER) {
    return Effect.succeed(TURN_ASK.REPLY);
  }

  return Effect.map(standingOfAgent(Option.some(agent)), (standing) => {
    if (postsThreads(standing)) return TURN_ASK.THREAD;

    return standing.open.has(TOOL_GATE.UNMANAGED) ? TURN_ASK.REPLY : TURN_ASK.MANAGER;
  });
};

export function coderTurnMessage<R = never>(
  admitted: AdmittedConversation,
  agent: Agent,
  turn: CoderTurn,
  handed: TurnHanded,
  now: number,
  prompt: Effect.Effect<Option.Option<PromptHeld>, never, R> = Effect.succeedNone,
): Effect.Effect<CoderTurnMessage, never, DatabaseServices | R> {
  return Effect.gen(function* () {
    const zoned = { ...admitted, timeZone: yield* developerZone(admitted) };
    const task = yield* taskOf(zoned, agent, turn, handed, now);
    const memories = task?.opening === true ? yield* memoriesOf(agent, task.words) : undefined;
    const clock = { now, timeZone: zoned.timeZone };
    const standing = task?.text ?? timeWithLead(standingContext(undefined, clock));

    const reply = turnReplyOf(agent);
    const ask = yield* turnAskOf(agent, turn, handed, reply);
    const kind = turnKindWords(handed, turn.spoken === true, reply, ask);
    const resized = handed.resized === undefined ? undefined : resizedWords(handed.resized);
    const moved = handed.moved === undefined ? undefined : movedWords(handed.moved);
    const taskHanded = task === undefined ? handed.task : task.key;
    const based = promptBased(turn, handed, yield* prompt);
    const workingStyle = yield* workingStyleOf(agent, based);
    const rules = yield* rulesOf(agent, based);

    const next: TurnHanded = {
      ...(taskHanded === undefined ? undefined : { task: taskHanded }),
      ...(turn.spoken === true ? { spoken: true } : undefined),
      ...(workingStyle.style === undefined ? undefined : { workingStyle: workingStyle.style }),
      ...(rules.rules.length === 0 ? undefined : { rules: rules.rules }),
      ...(based.prefixRules === undefined ? undefined : { prefixRules: based.prefixRules }),
      ...(based.prefixWorkingStyle === undefined
        ? undefined
        : { prefixWorkingStyle: based.prefixWorkingStyle }),
      ...(based.toldPrompt === true ? { toldPrompt: true } : undefined),
    };

    const parts = [kind, moved, resized, workingStyle.text, rules.text, standing, memories].filter(
      (part) => part !== undefined,
    );

    return { text: parts.join("\n\n"), handed: next };
  });
}

export function heldNativeTurnHanded(
  target: ConversationTarget,
): Effect.Effect<TurnHanded, StoreFailure, DatabaseServices> {
  return Effect.map(readNativeHanded(target), (kept) => {
    if (kept === null) return {};
    const read = readHanded(kept);

    return Result.isSuccess(read) ? read.success : {};
  });
}

export function readNativeTurnHanded(
  target: ConversationTarget,
): Effect.Effect<TurnHanded, never, DatabaseServices> {
  return heldNativeTurnHanded(target).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed((): TurnHanded => ({})),
  );
}

export function readPendingTurnHanded(
  target: ConversationTarget,
  agentId: string,
): Effect.Effect<Option.Option<TurnHanded>, StoreFailure, DatabaseServices> {
  return pendingRunnerHanded(target.userId, agentId).pipe(
    Effect.map(
      Option.flatMap((kept) => {
        const read = readHanded(kept);

        return Result.isSuccess(read) ? Option.some(read.success) : Option.none();
      }),
    ),
  );
}

export function handedValue(handed: TurnHanded): Option.Option<WireValue> {
  const written = writeHanded(handed);

  return Result.isSuccess(written) ? Option.some(written.success) : Option.none();
}

export function recordNativeTurnHanded(
  target: ConversationTarget,
  handed: TurnHanded,
): Effect.Effect<void, never, DatabaseServices> {
  const written = writeHanded(handed);

  if (Result.isFailure(written)) return Effect.void;

  return recordNativeHanded(target, written.success).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function recordNativePromptHeld(
  target: ConversationTarget,
  held: PromptHeld,
  fresh: boolean,
): Effect.Effect<void, never, DatabaseServices> {
  return heldNativeTurnHanded(target).pipe(
    Effect.flatMap((handed) =>
      recordNativeTurnHanded(
        target,
        handedWithPrompt(fresh ? handedToldPrompt(handed) : handed, held),
      ),
    ),
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
}

export function landNativeTurnHanded(
  target: ConversationTarget,
  handed: TurnHanded,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.flatMap(readNativeTurnHanded(target), (standing) =>
    recordNativeTurnHanded(target, handedWithPrompt(handed, promptHeldOf(standing))),
  );
}

export function landNativeTurnHandedValue(
  target: ConversationTarget,
  kept: WireValue,
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  const read = readHanded(kept);

  return Result.isSuccess(read)
    ? landNativeTurnHanded(target, read.success)
    : recordNativeHanded(target, kept);
}

export function compactNativeTurnHanded(
  target: ConversationTarget,
): Effect.Effect<void, never, DatabaseServices> {
  return Effect.flatMap(readNativeTurnHanded(target), (handed) =>
    recordNativeTurnHanded(target, handedAfterCompaction(handed)),
  );
}
