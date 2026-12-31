import type { ContentBlock } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { sessionSourceMissed } from "@repo/database/models/agent-session-sandboxes";
import type { Agent } from "@repo/database/models/agent-store";
import { firstWaitingRunnerLine, notedRunnerLine } from "@repo/database/models/runner-line-store";
import { turnAwaitedByLine } from "@repo/database/models/turn-state";
import { type ConversationTarget, NOTE_STANDING, storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { causeKind } from "@repo/runtime/effect";
import { Clock, Effect, Option, Result } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { contextWindowOf } from "./context.js";
import { COMMAND_ROUTE, commandRouteOf } from "./harness-commands.js";
import { restartReplayOf, switchReplayOf } from "./replay.js";
import { REPLAY_FIT, replayWindowTokens } from "./replay-summary.js";
import type { RunnerContext } from "./runner-context.js";
import type { OpenedLine } from "./runner-lines.js";
import { besideBytes, type RunnerMessage, routedContent, textOf } from "./runner-message.js";
import {
  carriesSourceWork,
  SOURCE_MISSED_METADATA,
  SOURCE_MISSED_NOTE,
  sourceMissedKey,
} from "./source-missed.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import {
  type AgentSwitched,
  handedToFreshSession,
  type PromptHeld,
  switchedWords,
  type TurnHanded,
} from "./turn-context.js";
import { withoutEnvelopeTags } from "./turn-envelope.js";
import { envelopedLine } from "./turn-event.js";
import {
  coderTurnMessage,
  handedValue,
  landNativeTurnHanded,
  readNativeTurnHanded,
  readPendingTurnHanded,
} from "./turn-message.js";

export const sourceMissedNoted = (
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  awaited: Option.Option<string>,
) =>
  Effect.gen(function* () {
    if (!carriesSourceWork(agent.startedFrom)) return undefined;

    if (!(yield* sessionSourceMissed(sessionId))) return undefined;

    if (Option.isNone(awaited)) return undefined;
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });

    const noted = yield* writer.noteTurn(
      { userId: ctx.userId, conversationId: agent.conversationId },
      {
        clientKey: sourceMissedKey(agent.id),
        text: SOURCE_MISSED_NOTE,
        sender: { kind: MESSAGE_SENDER.APP },
        metadata: SOURCE_MISSED_METADATA,
        turnId: awaited.value,
      },
    );

    if (Result.isFailure(noted) || noted.success === NOTE_STANDING.REACHED) return undefined;

    yield* Effect.logInfo("a fork whose source's work was missing was told so");

    return SOURCE_MISSED_NOTE;
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(
        Effect.logWarning(`a fork's missing-work note was not written: ${causeKind(cause)}`),
        undefined,
      ),
    ),
  );

export const isNoteBlock = (note: string) => (block: ContentBlock) =>
  block.type === "text" && block.text === note;

export const awaitedBy = (agent: Agent, lineId: string) =>
  turnAwaitedByLine(agent.conversationId, lineId).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none<string>()),
  );

export const waitingNoted = (ctx: RunnerContext, agent: Agent, sessionId: string) =>
  Effect.gen(function* () {
    const waiting = yield* firstWaitingRunnerLine(ctx.userId, agent.id);

    if (Option.isNone(waiting)) return;
    const lineId = waiting.value;
    const note = yield* sourceMissedNoted(ctx, agent, sessionId, yield* awaitedBy(agent, lineId));

    if (note !== undefined) yield* notedRunnerLine(ctx.userId, agent.id, { lineId, note });
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning(`a fork's missing-work note was not queued: ${causeKind(cause)}`),
    ),
  );

export const openedLine = <R = never>(
  ctx: RunnerContext,
  agent: Agent,
  sessionId: string,
  sent: RunnerMessage,
  fresh: boolean,
  replayed = false,
  prompt: Effect.Effect<Option.Option<PromptHeld>, never, R> = Effect.succeedNone,
): Effect.Effect<OpenedLine, StoreFailure, DatabaseServices | R> =>
  Effect.gen(function* () {
    const target: ConversationTarget = { userId: ctx.userId, conversationId: agent.conversationId };
    const pending = yield* readPendingTurnHanded(target, agent.id);

    const handed = Option.isSome(pending)
      ? pending.value
      : fresh
        ? handedToFreshSession(yield* readNativeTurnHanded(target))
        : yield* readNativeTurnHanded(target);

    const admitted: AdmittedConversation = {
      caller: ctx.userId,
      target,
      runtimeSessionId: sessionId,
      timeZone: sent.timeZone,
    };

    const now = yield* Clock.currentTimeMillis;

    const awaited = yield* awaitedBy(agent, sent.line.uuid);

    const turnId = sent.turnId ?? Option.getOrUndefined(awaited);

    const turn = {
      turnId,
      spoken: sent.spoken,
      words: textOf(sent.line.content),
      fresh: fresh && Option.isNone(pending),
    };

    const opened = yield* coderTurnMessage(admitted, agent, turn, handed, now, prompt);

    const manages = agent.kind === AGENT_KIND.MANAGER;

    const joins =
      turnId !== undefined &&
      handed.enveloped?.turnId === turnId &&
      handed.enveloped.lineId !== sent.line.uuid;

    const envelope = manages
      ? yield* envelopedLine(
          agent,
          sent.line.uuid,
          sent.line.content,
          joins ? undefined : opened.clock,
        )
      : undefined;

    const switched = fresh ? handed.switched : undefined;
    const beside = besideBytes(opened.text, envelope?.content ?? sent.line.content);

    const replay =
      switched !== undefined
        ? yield* switchReplay(ctx, agent, switched, beside, sent)
        : replayed
          ? yield* restartReplay(ctx, agent, beside, sent.line.uuid)
          : undefined;

    const note = yield* sourceMissedNoted(ctx, agent, sessionId, awaited);

    const words = [replay, opened.text].flatMap((part) =>
      part === undefined ? [] : [manages ? withoutEnvelopeTags(part) : part],
    );

    const ahead: readonly ContentBlock[] = [
      ...(note === undefined ? [] : [{ type: "text" as const, text: note }]),
      ...(words.length === 0 ? [] : [{ type: "text" as const, text: words.join("\n\n") }]),
    ];

    const route =
      envelope?.relayed === true
        ? COMMAND_ROUTE.WORDS
        : commandRouteOf(ctx.harness, sent.line.content, replay !== undefined);

    const content = envelope?.contentOn(route) ?? sent.line.content;
    const named = route !== COMMAND_ROUTE.COMPACT && route !== COMMAND_ROUTE.GOAL;

    const enveloped = joins
      ? handed.enveloped
      : manages && named && turnId !== undefined
        ? { turnId, lineId: sent.line.uuid }
        : undefined;

    const read = named && route !== COMMAND_ROUTE.BARE;

    const standing = { memoryOn: true, descriptionsOn: true };
    const kept = fresh && Option.isNone(pending) ? standing : (handed.experiments ?? standing);

    const next: TurnHanded = {
      ...(read ? opened.handed : handed),
      ...(enveloped === undefined ? undefined : { enveloped }),
      experiments: kept,
    };

    return {
      line: { ...sent.line, ...routedContent(route, ahead, content) },
      handed: handedValue(next),
      taken: landNativeTurnHanded(target, next),
    };
  });

const replayFit = (ctx: RunnerContext, agent: Agent, beside: number) => ({
  windowTokens: replayWindowTokens(
    contextWindowOf([], agent.model, agent.contextWindow),
    ctx.harness.harness,
  ),
  instructionsTokens: REPLAY_FIT.INSTRUCTIONS_FALLBACK_TOKENS,
  besideBytes: beside,
});

const switchReplay = (
  ctx: RunnerContext,
  agent: Agent,
  switched: AgentSwitched,
  beside: number,
  sent: RunnerMessage,
) =>
  switchReplayOf(
    agent,
    replayFit(ctx, agent, beside),
    (cutSteps) => switchedWords(switched, agent.model, cutSteps),
    sent.line.uuid,
  ).pipe(Effect.tapError(logStoreFailure));

const restartReplay = (ctx: RunnerContext, agent: Agent, beside: number, sending: string) =>
  restartReplayOf(agent, replayFit(ctx, agent, beside), sending).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );
