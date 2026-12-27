import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  readAgentRouting,
  recordAgentNativeSession,
} from "@repo/database/models/agent-store";
import {
  holdsSession,
  markSessionBroken,
  sessionBroken,
} from "@repo/database/models/claude-session-entries";
import { readNativeRewind } from "@repo/database/models/conversation-rewind";
import { holdsSessionClearedMark } from "@repo/database/models/message-reads";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { Effect, Option } from "effect";
import type { MachineLayout } from "../machine/agent-machine.js";
import type { RunnerContext } from "./runner-context.js";
import {
  heldNativeTurnHanded,
  readNativeTurnHanded,
  readPendingTurnHanded,
} from "./turn-message.js";

export interface ResumedSession {
  readonly resume?: string;
  readonly fromDisk?: boolean;
  readonly fork?: boolean;
  readonly cut?: string;
  readonly replay?: boolean;
}

export const lostSessionMarked = (ctx: RunnerContext, agent: Agent) =>
  Effect.gen(function* () {
    const routing = yield* readAgentRouting(ctx.userId, agent.id);

    const own = Option.getOrUndefined(
      Option.flatMapNullishOr(routing, (read) => read.nativeSession),
    );

    if (own !== undefined) yield* markSessionBroken(ctx.userId, agent.conversationId, own);
  });

export const movedSinceSession = (ctx: RunnerContext, agent: Agent) =>
  Effect.gen(function* () {
    const target = { userId: ctx.userId, conversationId: agent.conversationId };
    const pending = yield* readPendingTurnHanded(target, agent.id);
    const handed = Option.isSome(pending) ? pending.value : yield* heldNativeTurnHanded(target);

    return handed.moved !== undefined || handed.switched !== undefined;
  });

export const resumedSessionWhen = <CE, CR>(
  ctx: RunnerContext,
  agent: Agent,
  layout: MachineLayout,
  created: Effect.Effect<boolean, CE, CR>,
) =>
  Effect.gen(function* () {
    const { conversationId } = agent;
    const { sessions } = HARNESS_SPEC[ctx.harness.harness];

    if (yield* movedSinceSession(ctx, agent)) return { replay: true } satisfies ResumedSession;

    if (!sessions.cut) {
      const rewind = yield* readNativeRewind({ userId: ctx.userId, conversationId });

      if (Option.isSome(rewind)) return { replay: true } satisfies ResumedSession;
    }

    const routing = yield* readAgentRouting(ctx.userId, agent.id);

    const own = Option.getOrUndefined(
      Option.flatMapNullishOr(routing, (read) => read.nativeSession),
    );

    if (own !== undefined) {
      if (yield* holdsSession(ctx.userId, conversationId, own)) {
        return { resume: own } satisfies ResumedSession;
      }

      const fromDisk =
        sessions.onDisk &&
        (layout.diskSessions || sessions.inPlace) &&
        !(yield* created) &&
        !(yield* sessionBroken(yield* memberDb(ctx.userId), conversationId, own));

      return (fromDisk ? { resume: own, fromDisk } : { replay: true }) satisfies ResumedSession;
    }

    const source = agent.startedFrom?.session;

    if (source === undefined || !(yield* created)) return {};

    if (yield* holdsSessionClearedMark({ userId: ctx.userId, conversationId })) return {};
    const held = yield* holdsSession(ctx.userId, conversationId, source);

    if (!held) return {} satisfies ResumedSession;
    const cut = agent.startedFrom?.cutBefore;

    return (
      cut === undefined ? { resume: source, fork: true } : { resume: source, fork: true, cut }
    ) satisfies ResumedSession;
  });

export const resumedSessionOf = (
  ctx: RunnerContext,
  agent: Agent,
  layout: MachineLayout,
  created: boolean,
) => resumedSessionWhen(ctx, agent, layout, Effect.succeed(created));

export const queuedSessionOf = (
  ctx: RunnerContext,
  agent: Agent,
  layout: MachineLayout,
  hasPlace: boolean,
) =>
  Effect.gen(function* () {
    const { inPlace } = HARNESS_SPEC[ctx.harness.harness].sessions;

    const from = yield* resumedSessionOf(ctx, agent, layout, inPlace && !hasPlace);

    if (inPlace && from.replay === true) {
      yield* recordAgentNativeSession(ctx.userId, agent.id, null);
    }

    return from;
  });

export const experimentsChanged = (ctx: RunnerContext, agent: Agent, turnRunning: boolean) =>
  Effect.gen(function* () {
    if (turnRunning) return false;
    const target = { userId: ctx.userId, conversationId: agent.conversationId };
    const pending = yield* readPendingTurnHanded(target, agent.id);

    const handed = Option.isSome(pending) ? pending.value : yield* readNativeTurnHanded(target);

    if (handed.moved !== undefined || handed.switched !== undefined) return true;
    const opened = handed.experiments;

    if (opened === undefined) return false;

    return (
      opened.descriptionsOn === false ||
      opened.turnEndOn === true ||
      opened.replyButtonsOn === true ||
      opened.inboxOn === false
    );
  });
