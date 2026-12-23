import type { INPUT_LINE, InputLine } from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import { readAgentHeaderOfConversation, readAgentRouting } from "@repo/database/models/agent-store";
import {
  recordedRuntimeSession,
  recordedSessionRuntime,
} from "@repo/database/models/recorded-session";
import type { LineRefused } from "@repo/database/models/writer";
import { type AgentMachineKind, LOCAL_AGENT_REFUSAL } from "@repo/features/agent-wire";
import { TURN_FAILURE, type TurnFailure } from "@repo/features/turn-run";
import { failureKind } from "@repo/runtime/effect";
import type { SandboxProviderKey } from "@repo/wire";
import { Context, Effect, Option } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  localAgentRefused,
  planLimitReached,
} from "../../http/http-effect.js";
import { runsInSandbox } from "../machine/in-sandbox.js";
import {
  type AgentSessions,
  KEY_REFUSAL,
  type KeyRefusal,
  PLAN_REFUSAL,
  type PlanRefusal,
  RUNTIME_REFUSAL,
  type RuntimeRefusal,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
  type SessionMessage,
  type SessionTurn,
  type TypedTurn,
} from "../sessions/agent-sessions.js";
import { agentLogIds } from "./agent-log.js";
import { HANDOVER_REFUSAL } from "./bounds.js";
import { harnessOf, type NativeRuntime, nativeRuntimeOfSession } from "./native-runtime.js";

export const RUNNER_CHOICE = {
  WRITTEN: "written",
  NOT_LIVE: "not_live",
  FAILED: "failed",
} as const;

export type RunnerChoice = (typeof RUNNER_CHOICE)[keyof typeof RUNNER_CHOICE];

export type ApprovalLine = Extract<InputLine, { readonly type: typeof INPUT_LINE.APPROVAL }>;

export const RUNNER_ANSWER = {
  WRITTEN: "written",
  NOT_LIVE: "not_live",
  FAILED: "failed",
} as const;

export type RunnerAnswer = (typeof RUNNER_ANSWER)[keyof typeof RUNNER_ANSWER];

export const TURN_HANDOVER = {
  HANDED: "handed",
  BUSY: "busy",
  AWAITED: "awaited",
  FAILED: "failed",
  WAITING: "waiting",
  UNREACHED: "unreached",
} as const;

export type TurnHandover = (typeof TURN_HANDOVER)[keyof typeof TURN_HANDOVER];

export const HALT_BEARER = { KEEP: "keep" } as const;

export interface NativeSessions<Turn extends SessionTurn = SessionTurn>
  extends AgentSessions<Turn> {
  readonly retune: (sessionId: string, conversationId: string) => Effect.Effect<RunnerChoice>;
  readonly answer: (
    sessionId: string,
    conversationId: string,
    line: ApprovalLine,
  ) => Effect.Effect<RunnerAnswer>;
  readonly halt: (
    sessionId: string,
    conversationId: string,
    bearer?: typeof HALT_BEARER.KEEP,
  ) => Effect.Effect<boolean>;
  readonly deliverTurn: (
    sessionId: string,
    conversationId: string,
  ) => Effect.Effect<TurnHandover, { readonly _tag: string }>;
  readonly warm: (sessionId: string, conversationId: string) => Effect.Effect<void>;
  readonly retry: (
    sessionId: string,
    message: SessionMessage<Turn>,
    replayed?: boolean,
  ) => ReturnType<AgentSessions<Turn>["send"]>;
}

export interface NativeAgentSessionsService {
  readonly sessions: (
    runtime: NativeRuntime,
    account: string,
  ) => Option.Option<Effect.Effect<NativeSessions<SessionTurn>>>;
}

export class NativeAgentSessions extends Context.Service<
  NativeAgentSessions,
  NativeAgentSessionsService
>()("NativeAgentSessions") {}

const NOT_HERE = {
  outcome: SESSION_SEND_OUTCOME.FAILED,
  status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
  runtimeRefusal: RUNTIME_REFUSAL.NOT_HERE,
} as const;

const ENDED = {
  outcome: SESSION_SEND_OUTCOME.FAILED,
  status: HOSTED_HTTP_STATUS.CONFLICT,
  runtimeRefusal: RUNTIME_REFUSAL.ENDED,
} as const;

const UNREAD = {
  outcome: SESSION_SEND_OUTCOME.FAILED,
  status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
} as const;

const NO_TURN = { outcome: SESSION_CANCEL_OUTCOME.NO_ACTIVE_TURN } as const;

const NO_SESSION = { outcome: SESSION_RESET_OUTCOME.NO_ACTIVE_SESSION } as const;

const ENDED_ROUTE = { ended: true } as const;

type Route = { readonly runtime: NativeRuntime; readonly starter: string } | typeof ENDED_ROUTE;

export const routedSessions = <Turn extends SessionTurn>(
  account: string,
): Effect.Effect<AgentSessions<Turn>, never, DatabaseServices> =>
  Effect.map(sessionsRouter, (route) => route<Turn>(account));

export type QueueSessions = (
  account: string,
) => Effect.Effect<
  AgentSessions<TypedTurn>,
  HostedRefusal,
  HttpClient.HttpClient | DatabaseServices
>;

export type SessionsRouter = <Turn extends SessionTurn>(account: string) => AgentSessions<Turn>;

export const sessionsRouter: Effect.Effect<SessionsRouter, never, DatabaseServices> = Effect.gen(
  function* () {
    const store = yield* Effect.context<DatabaseServices>();
    const native = yield* Effect.serviceOption(NativeAgentSessions);

    return <Turn extends SessionTurn>(account: string) => routed<Turn>(account, store, native);
  },
);

function routed<Turn extends SessionTurn>(
  account: string,
  store: Context.Context<DatabaseServices>,
  native: Option.Option<NativeAgentSessionsService>,
): AgentSessions<Turn> {
  const routeOf = (conversationId: string) =>
    Effect.gen(function* () {
      const agent = yield* readAgentHeaderOfConversation(account, conversationId);

      if (Option.isNone(agent)) return ENDED_ROUTE;
      const routing = yield* readAgentRouting(account, agent.value.id);
      const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

      return runtime === undefined ? ENDED_ROUTE : { runtime, starter: agent.value.userId };
    }).pipe(Effect.provideContext(store));

  const harness = (runtime: NativeRuntime, actingFor: string) =>
    Option.flatMap(native, (service) => service.sessions(runtime, actingFor));

  const routeOrUnread = (conversationId: string) =>
    routeOf(conversationId).pipe(
      Effect.map(Option.some),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a coding agent's runtime could not be read: ${failureKind(failure)}`),
          Option.none<Route>(),
        ),
      ),
      Effect.annotateLogs(agentLogIds({ conversationId })),
    );

  const runtimeOfSession = (sessionId: string, minted: NativeRuntime) =>
    recordedSessionRuntime(account, sessionId).pipe(
      Effect.map((runtime) => harnessOf(runtime) ?? minted),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(`a session's runtime could not be read: ${failureKind(failure)}`),
          minted,
        ),
      ),
      Effect.annotateLogs(agentLogIds({}, sessionId)),
      Effect.provideContext(store),
    );

  const sessions: AgentSessions<Turn> = {
    boot: (conversationId) =>
      Effect.gen(function* () {
        const read = yield* routeOrUnread(conversationId);

        if (Option.isNone(read)) return UNREAD;
        const route = read.value;

        if ("ended" in route) return ENDED;
        const reached = harness(route.runtime, route.starter);

        if (Option.isNone(reached)) return NOT_HERE;

        return yield* (yield* reached.value).boot(conversationId);
      }),

    open: (message) =>
      Effect.gen(function* () {
        const read = yield* routeOrUnread(message.conversationId);

        if (Option.isNone(read)) return UNREAD;
        const route = read.value;

        if ("ended" in route) return ENDED;
        const reached = harness(route.runtime, route.starter);

        if (Option.isNone(reached)) return NOT_HERE;

        return yield* (yield* reached.value).open(message);
      }),

    send: (sessionId, message) =>
      Effect.gen(function* () {
        const read = yield* routeOrUnread(message.conversationId);

        if (Option.isNone(read)) return UNREAD;
        const route = read.value;

        if ("ended" in route) return ENDED;
        const reached = harness(route.runtime, route.starter);

        if (Option.isNone(reached)) return NOT_HERE;

        return yield* (yield* reached.value).send(sessionId, message);
      }),

    cancel: (sessionId, turnId) =>
      Effect.gen(function* () {
        const minted = nativeRuntimeOfSession(sessionId);

        if (minted === undefined) return NO_TURN;
        const reached = harness(yield* runtimeOfSession(sessionId, minted), account);

        if (Option.isNone(reached)) {
          return { ...NOT_HERE, outcome: SESSION_CANCEL_OUTCOME.FAILED };
        }

        return yield* (yield* reached.value).cancel(sessionId, turnId);
      }),

    reset: (sessionId) =>
      Effect.gen(function* () {
        const minted = nativeRuntimeOfSession(sessionId);

        if (minted === undefined) return NO_SESSION;
        const reached = harness(yield* runtimeOfSession(sessionId, minted), account);

        if (Option.isNone(reached)) {
          return { ...NOT_HERE, outcome: SESSION_RESET_OUTCOME.FAILED };
        }

        return yield* (yield* reached.value).reset(sessionId);
      }),
  };

  return sessions;
}

export const runnerChoiceApplied = (agent: {
  readonly id: string;
  readonly userId: string;
  readonly conversationId: string;
}): Effect.Effect<RunnerChoice, never, DatabaseServices> =>
  Effect.gen(function* () {
    const routing = yield* readAgentRouting(agent.userId, agent.id);
    const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

    if (runtime === undefined) return RUNNER_CHOICE.NOT_LIVE;
    const native = yield* Effect.serviceOption(NativeAgentSessions);
    const reached = Option.flatMap(native, (service) => service.sessions(runtime, agent.userId));

    if (Option.isNone(reached)) return RUNNER_CHOICE.NOT_LIVE;

    const sessionId = yield* recordedRuntimeSession({
      userId: agent.userId,
      conversationId: agent.conversationId,
    });

    if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) {
      return RUNNER_CHOICE.NOT_LIVE;
    }

    return yield* (yield* reached.value).retune(sessionId, agent.conversationId);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(
          `a native agent's choice did not reach its runner: ${failureKind(failure)}`,
        ),
        RUNNER_CHOICE.FAILED,
      ),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );

export const runnerApprovalAnswered = (
  agent: { readonly id: string; readonly userId: string; readonly conversationId: string },
  line: ApprovalLine,
): Effect.Effect<RunnerAnswer, never, DatabaseServices> =>
  Effect.gen(function* () {
    const routing = yield* readAgentRouting(agent.userId, agent.id);
    const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

    if (runtime === undefined) return RUNNER_ANSWER.NOT_LIVE;
    const native = yield* Effect.serviceOption(NativeAgentSessions);
    const reached = Option.flatMap(native, (service) => service.sessions(runtime, agent.userId));

    if (Option.isNone(reached)) return RUNNER_ANSWER.FAILED;

    const sessionId = yield* recordedRuntimeSession({
      userId: agent.userId,
      conversationId: agent.conversationId,
    });

    if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) {
      return RUNNER_ANSWER.NOT_LIVE;
    }

    return yield* (yield* reached.value).answer(sessionId, agent.conversationId, line);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(
        Effect.logWarning(`a member's answer did not reach its runner: ${failureKind(failure)}`),
        RUNNER_ANSWER.FAILED,
      ),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );

export const turnHandedOver = (turn: {
  readonly userId: string;
  readonly conversationId: string;
}): Effect.Effect<TurnHandover, { readonly _tag: string }, DatabaseServices> =>
  Effect.gen(function* () {
    const agent = yield* readAgentHeaderOfConversation(turn.userId, turn.conversationId);

    if (Option.isNone(agent)) return TURN_HANDOVER.UNREACHED;
    const routing = yield* readAgentRouting(turn.userId, agent.value.id);
    const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

    if (runtime === undefined) return TURN_HANDOVER.UNREACHED;
    const native = yield* Effect.serviceOption(NativeAgentSessions);

    const reached = Option.flatMap(native, (service) =>
      service.sessions(runtime, agent.value.userId),
    );

    if (Option.isNone(reached)) return TURN_HANDOVER.UNREACHED;
    const sessionId = yield* recordedRuntimeSession(turn);

    if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) {
      return TURN_HANDOVER.UNREACHED;
    }

    return yield* (yield* reached.value).deliverTurn(sessionId, turn.conversationId);
  }).pipe(Effect.annotateLogs(agentLogIds({ conversationId: turn.conversationId })));

export const runnerWarmed = (agent: {
  readonly id: string;
  readonly userId: string;
  readonly conversationId: string;
  readonly machine?: AgentMachineKind;
  readonly sandboxProvider?: SandboxProviderKey | null;
  readonly archivedAt: Date | null;
}): Effect.Effect<void, never, DatabaseServices> =>
  Effect.gen(function* () {
    if (!runsInSandbox(agent) || agent.archivedAt !== null) return;
    const routing = yield* readAgentRouting(agent.userId, agent.id);
    const runtime = harnessOf(Option.getOrUndefined(routing)?.runtime);

    if (runtime === undefined) return;
    const native = yield* Effect.serviceOption(NativeAgentSessions);
    const reached = Option.flatMap(native, (service) => service.sessions(runtime, agent.userId));

    if (Option.isNone(reached)) return;

    const sessionId = yield* recordedRuntimeSession({
      userId: agent.userId,
      conversationId: agent.conversationId,
    });

    if (sessionId === undefined || nativeRuntimeOfSession(sessionId) === undefined) return;
    yield* (yield* reached.value).warm(sessionId, agent.conversationId);
  }).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a native agent was not kept warm: ${failureKind(failure)}`),
    ),
    Effect.annotateLogs(agentLogIds(agent)),
  );

export const runnerHalted = (
  agent: { readonly id: string; readonly userId: string; readonly conversationId: string },
  runtime: NativeRuntime,
  sessionId: string,
  bearer?: typeof HALT_BEARER.KEEP,
): Effect.Effect<boolean> =>
  Effect.gen(function* () {
    const native = yield* Effect.serviceOption(NativeAgentSessions);
    const reached = Option.flatMap(native, (service) => service.sessions(runtime, agent.userId));

    if (Option.isNone(reached)) return false;

    return yield* (yield* reached.value).halt(sessionId, agent.conversationId, bearer);
  });

export function failedCallRefusal(failed: {
  readonly status: number;
  readonly runtimeRefusal?: RuntimeRefusal | undefined;
  readonly planRefusal?: PlanRefusal | undefined;
  readonly planResetsAt?: number | undefined;
  readonly planCapped?: true | undefined;
  readonly keyRefusal?: KeyRefusal | undefined;
}): HostedRefusal {
  if (failed.keyRefusal === KEY_REFUSAL.UNREADABLE) return HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE;

  if (failed.keyRefusal !== undefined || failed.planRefusal === PLAN_REFUSAL.NONE) {
    return HOSTED_REFUSAL.AGENT_CREDENTIAL_MISSING;
  }

  if (failed.planRefusal === PLAN_REFUSAL.UNREACHABLE) {
    return HOSTED_REFUSAL.AGENT_PLAN_UNREACHABLE;
  }

  if (failed.planRefusal === PLAN_REFUSAL.LIMIT_REACHED) {
    return planLimitReached(failed.planResetsAt, failed.planCapped === true);
  }

  if (failed.planRefusal === PLAN_REFUSAL.INELIGIBLE) return HOSTED_REFUSAL.AGENT_PLAN_INELIGIBLE;

  if (failed.planRefusal !== undefined) return HOSTED_REFUSAL.AGENT_PLAN_SIGNED_OUT;

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.ENDED) return HOSTED_REFUSAL.AGENT_RETIRED;

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.NOT_HERE)
    return HOSTED_REFUSAL.NATIVE_AGENT_NOT_HERE;

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.DEVICE_REMOVED)
    return HOSTED_REFUSAL.DEVICE_REMOVED;

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.DEVICE_AWAY) {
    return localAgentRefused(LOCAL_AGENT_REFUSAL.MAC_AWAY);
  }

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.MODES_UNSUPPORTED) {
    return localAgentRefused(LOCAL_AGENT_REFUSAL.PERMISSION_MODES);
  }

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.MODE_REFUSED) {
    return HOSTED_REFUSAL.PERMISSION_MODE_REFUSED;
  }

  return HOSTED_REFUSAL.UNAVAILABLE;
}

function refusedWith(failure: TurnFailure, failureDetail: string): LineRefused {
  return { refused: { failure, failureDetail } };
}

export function refusedLineEnd(failed: {
  readonly status: number;
  readonly runtimeRefusal?: RuntimeRefusal | undefined;
  readonly planRefusal?: PlanRefusal | undefined;
  readonly keyRefusal?: KeyRefusal | undefined;
}): LineRefused | undefined {
  if (failed.keyRefusal !== undefined) {
    return refusedWith(TURN_FAILURE.MODEL, HANDOVER_REFUSAL.KEY[failed.keyRefusal]);
  }

  if (failed.planRefusal === PLAN_REFUSAL.LIMIT_REACHED) {
    return refusedWith(TURN_FAILURE.PLAN_LIMIT, HANDOVER_REFUSAL.PLAN[failed.planRefusal]);
  }

  if (failed.planRefusal !== undefined) {
    return refusedWith(TURN_FAILURE.MODEL, HANDOVER_REFUSAL.PLAN[failed.planRefusal]);
  }

  if (failed.runtimeRefusal === RUNTIME_REFUSAL.ENDED) {
    return refusedWith(TURN_FAILURE.SESSION_ENDED, HANDOVER_REFUSAL.RUNTIME[failed.runtimeRefusal]);
  }

  if (failed.runtimeRefusal !== undefined) {
    return refusedWith(TURN_FAILURE.MODEL, HANDOVER_REFUSAL.RUNTIME[failed.runtimeRefusal]);
  }

  return undefined;
}
