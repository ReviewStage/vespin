import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import {
  type CarriedOrigin,
  FROM_MESSAGE_NONE,
  findTurnCarriedOrigins,
  findTurnCause,
  TURN_CAUSE,
  type TurnCause,
  type TurnLine,
} from "@repo/database/models/from-message";
import { latestTurnOf, openTurnIdsOf, turnPeopleOf } from "@repo/database/models/message-reads";
import {
  linkOrigins,
  type NewOrigin,
  type OriginSubject,
  readAgentOriginsUngated,
  recordOrigin,
} from "@repo/database/models/origins";
import { turnAsker } from "@repo/database/models/turn-asker";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, type OriginLinkHow } from "@repo/database/origin-vocabulary";
import { AGENT_KIND, FROM_MESSAGE_HOW, type FromMessage } from "@repo/features/agent-wire";
import { Effect, Option, Result } from "effect";
import { runningTurnOf } from "./manager-chat-row.js";

type CauseEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface CauseOrigin {
  readonly originId: string;
  readonly how: OriginLinkHow;
  readonly requesterUserId?: string | null;
  readonly said: { readonly managerId: string; readonly chatId: string } | null;
}

export interface WorkCause {
  readonly origins: readonly CauseOrigin[];
  readonly initiativeOf?: Agent;
}

const NO_CAUSE: WorkCause = { origins: [] };

function saidOf(source: NewOrigin["source"]): CauseOrigin["said"] {
  return source.kind === ORIGIN_KIND.MEMBER_MESSAGE
    ? { managerId: source.managerId, chatId: source.chatId }
    : null;
}

function carriedAs(how: OriginLinkHow) {
  return (carried: CarriedOrigin): CauseOrigin => ({ ...carried, how });
}

export const recordedOrigins = (
  source: NewOrigin["source"],
  requesterUserId: string | null,
  how: OriginLinkHow,
): CauseEffect<readonly CauseOrigin[]> =>
  recordOrigin({ source, requesterUserId }).pipe(
    Effect.map((originId): readonly CauseOrigin[] => [
      { originId, how, requesterUserId, said: saidOf(source) },
    ]),
    Effect.catchTag("OriginSourceGone", () => Effect.succeed([])),
  );

type TurnHolder = Pick<Agent, "id" | "userId" | "conversationId">;

export type ThreadPoster = TurnHolder & Pick<Agent, "kind">;

const lineOrigin = (manager: Pick<Agent, "id">, line: TurnLine, how: OriginLinkHow) =>
  recordedOrigins(
    { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: line.chatId },
    line.requesterUserId,
    how,
  );

const inheritedOf = (agent: { readonly id: string }): CauseEffect<readonly CauseOrigin[]> =>
  Effect.map(readAgentOriginsUngated(agent.id), (origins) =>
    origins.map((each) => ({
      originId: each.id,
      how: ORIGIN_LINK_HOW.INHERITED,
      requesterUserId: each.requesterUserId,
      said: saidOf(each.source),
    })),
  );

const carriedOrInheritedOf = (agent: TurnHolder): CauseEffect<readonly CauseOrigin[]> =>
  Effect.gen(function* () {
    const turnId = (yield* latestTurnOf(agent.userId, agent.conversationId))?.id ?? null;

    const carried =
      turnId === null
        ? []
        : yield* findTurnCarriedOrigins(
            { userId: agent.userId, agentId: agent.id, conversationId: agent.conversationId },
            turnId,
          );

    return carried.length > 0
      ? carried.map(carriedAs(ORIGIN_LINK_HOW.INHERITED))
      : yield* inheritedOf(agent);
  });

function requestersOf(
  origins: readonly Pick<CauseOrigin, "said" | "requesterUserId">[],
): readonly (string | null)[] {
  return origins.flatMap(({ said, requesterUserId }) =>
    said === null && requesterUserId == null ? [] : [requesterUserId ?? null],
  );
}

const askersOfTurn = (agent: Agent, turnId: string): CauseEffect<readonly (string | null)[]> =>
  Effect.gen(function* () {
    const { userId, conversationId } = agent;
    const people = yield* turnPeopleOf({ userId, conversationId }, turnId);

    const carried = yield* findTurnCarriedOrigins(
      { userId, agentId: agent.id, conversationId },
      turnId,
    );

    const said = [...people, ...requestersOf(carried)];

    if (said.length > 0) return said;

    const born = agent.kind === AGENT_KIND.MANAGER ? [] : requestersOf(yield* inheritedOf(agent));

    return born.length > 0 ? born : [yield* turnAsker({ userId, conversationId })];
  });

export const soleAskerOf = (agent: Agent): CauseEffect<Option.Option<string>> =>
  Effect.gen(function* () {
    const { userId, conversationId } = agent;
    const turnIds = yield* openTurnIdsOf({ userId, conversationId });

    if (turnIds.length === 0) return Option.some(userId);

    const askers = new Set(
      (yield* Effect.forEach(turnIds, (turnId) => askersOfTurn(agent, turnId))).flat(),
    );

    const [only] = askers;

    return askers.size === 1 ? Option.fromNullishOr(only) : Option.none();
  });

const initiativeOf = (manager: Agent) =>
  recordedOrigins(
    { kind: ORIGIN_KIND.INITIATIVE, agentId: manager.id },
    null,
    ORIGIN_LINK_HOW.ONLY,
  );

const turnCauseOf = (manager: TurnHolder, named: string | undefined) =>
  Effect.flatMap(runningTurnOf(manager), (turnId) =>
    findTurnCause(
      { userId: manager.userId, agentId: manager.id, conversationId: manager.conversationId },
      { turnId, named },
    ),
  );

const ownOrInitiative = (manager: Agent): CauseEffect<WorkCause> =>
  Effect.map(inheritedOf(manager), (own) =>
    own.length > 0 ? { origins: own } : { origins: [], initiativeOf: manager },
  );

const saidOrigins = (
  manager: Pick<Agent, "id">,
  cause: Extract<TurnCause, { readonly kind: typeof TURN_CAUSE.LINE | typeof TURN_CAUSE.CARRIED }>,
): CauseEffect<readonly CauseOrigin[]> =>
  cause.kind === TURN_CAUSE.LINE
    ? lineOrigin(manager, cause, cause.how)
    : Effect.succeed(cause.origins.map(carriedAs(cause.how)));

const managerCause = (
  manager: Agent,
  cause: Exclude<TurnCause, { readonly kind: typeof TURN_CAUSE.SEVERAL }>,
): CauseEffect<WorkCause> =>
  cause.kind === TURN_CAUSE.NONE
    ? ownOrInitiative(manager)
    : Effect.map(saidOrigins(manager, cause), (origins) => ({ origins }));

const severalOrigins = (
  manager: Pick<Agent, "id">,
  cause: Extract<TurnCause, { readonly kind: typeof TURN_CAUSE.SEVERAL }>,
) =>
  Effect.map(
    Effect.forEach(cause.lines, (line) => lineOrigin(manager, line, ORIGIN_LINK_HOW.INFERRED)),
    (lines): readonly CauseOrigin[] => [
      ...lines.flat(),
      ...cause.origins.map(carriedAs(ORIGIN_LINK_HOW.INHERITED)),
    ],
  );

const relayedOrigins = (manager: Agent, cause: TurnCause): CauseEffect<readonly CauseOrigin[]> => {
  switch (cause.kind) {
    case TURN_CAUSE.SEVERAL:
      return severalOrigins(manager, cause);
    case TURN_CAUSE.NONE:
      return Effect.flatMap(ownOrInitiative(manager), originsOfCause);
    case TURN_CAUSE.LINE:
    case TURN_CAUSE.CARRIED:
      return saidOrigins(manager, cause);
  }
};

type CauseCandidates = Pick<
  Extract<TurnCause, { readonly kind: typeof TURN_CAUSE.SEVERAL }>,
  "lines" | "origins"
>;

function candidateIdsOf(cause: CauseCandidates): readonly string[] {
  const ids = new Set<string>();

  for (const line of cause.lines) ids.add(line.chatId);

  for (const each of cause.origins) {
    if (each.said !== null) ids.add(each.said.chatId);

    if (each.automationRunId !== null) ids.add(each.automationRunId);
  }

  return [...ids];
}

function severalCausesRefusal(cause: CauseCandidates): string {
  const choices = [...candidateIdsOf(cause), FROM_MESSAGE_NONE].join(", ");

  return `Name fromMessage: this turn has several causes; pass one of ${choices}.`;
}

function candidatesOf(cause: TurnCause): CauseCandidates {
  switch (cause.kind) {
    case TURN_CAUSE.NONE:
      return { lines: [], origins: [] };
    case TURN_CAUSE.LINE:
      return { lines: [cause], origins: [] };
    case TURN_CAUSE.CARRIED:
      return { lines: [], origins: cause.origins };
    case TURN_CAUSE.SEVERAL:
      return cause;
  }
}

export const requesterOfCall = (
  manager: Agent,
  named: string | undefined,
): CauseEffect<Result.Result<Option.Option<string>, string>> =>
  Effect.map(turnCauseOf(manager, named), (cause) => {
    const candidates = candidatesOf(cause);

    const requesters = new Set([
      ...candidates.lines.map(({ requesterUserId }) => requesterUserId),
      ...requestersOf(candidates.origins),
    ]);

    const [only] = requesters;

    return requesters.size > 1
      ? Result.fail(severalCausesRefusal(candidates))
      : Result.succeed(Option.fromNullishOr(only));
  });

export function causeOfCall(
  caller: Agent | undefined,
  named: string | undefined,
): CauseEffect<Result.Result<WorkCause, string>> {
  if (caller === undefined) return Effect.succeed(Result.succeed(NO_CAUSE));

  if (caller.kind !== AGENT_KIND.MANAGER) {
    return Effect.map(carriedOrInheritedOf(caller), (origins) => Result.succeed({ origins }));
  }

  if (named === FROM_MESSAGE_NONE) {
    return Effect.succeed(Result.succeed({ origins: [], initiativeOf: caller }));
  }

  return Effect.gen(function* () {
    const cause = yield* turnCauseOf(caller, named);

    if (cause.kind === TURN_CAUSE.SEVERAL) {
      return Result.fail(severalCausesRefusal(cause));
    }

    return Result.succeed(yield* managerCause(caller, cause));
  });
}

export function causeCarriedBy(sender: Agent): CauseEffect<WorkCause> {
  if (sender.kind !== AGENT_KIND.MANAGER) {
    return Effect.map(carriedOrInheritedOf(sender), (origins) => ({ origins }));
  }

  return Effect.gen(function* () {
    const cause = yield* turnCauseOf(sender, undefined);
    const origins = yield* relayedOrigins(sender, cause);

    return { origins };
  });
}

export function causeOfRelay(
  sender: Agent,
  named: string | undefined,
): CauseEffect<Result.Result<WorkCause, string>> {
  if (sender.kind !== AGENT_KIND.MANAGER) {
    return Effect.map(causeCarriedBy(sender), (cause) => Result.succeed(cause));
  }

  if (named === FROM_MESSAGE_NONE) {
    return Effect.map(initiativeOf(sender), (origins) => Result.succeed({ origins }));
  }

  return Effect.gen(function* () {
    const cause = yield* turnCauseOf(sender, named);

    if (cause.kind === TURN_CAUSE.SEVERAL) {
      return Result.fail(severalCausesRefusal(cause));
    }

    return Result.succeed({ origins: yield* relayedOrigins(sender, cause) });
  });
}

export function causeOfThread(poster: ThreadPoster): CauseEffect<WorkCause> {
  if (poster.kind !== AGENT_KIND.MANAGER) {
    return Effect.map(carriedOrInheritedOf(poster), (origins) => ({ origins }));
  }

  return Effect.gen(function* () {
    const cause = yield* turnCauseOf(poster, undefined);

    switch (cause.kind) {
      case TURN_CAUSE.SEVERAL:
        return { origins: yield* severalOrigins(poster, cause) };
      case TURN_CAUSE.NONE:
        return { origins: yield* inheritedOf(poster) };
      case TURN_CAUSE.LINE:
      case TURN_CAUSE.CARRIED:
        return { origins: yield* saidOrigins(poster, cause) };
    }
  });
}

export function fromMessageOfCause(cause: WorkCause): FromMessage | undefined {
  const [primary] = cause.origins;

  if (primary?.said == null) return undefined;
  const how = primary.how === ORIGIN_LINK_HOW.INHERITED ? FROM_MESSAGE_HOW.INFERRED : primary.how;

  return { agentId: primary.said.managerId, chatId: primary.said.chatId, how };
}

export function causeRequesterOf(cause: WorkCause): Option.Option<string | null> {
  const [primary] = cause.origins;

  return primary?.said == null ? Option.none() : Option.some(primary.requesterUserId ?? null);
}

const originsOfCause = (cause: WorkCause): CauseEffect<readonly CauseOrigin[]> =>
  cause.initiativeOf === undefined
    ? Effect.succeed(cause.origins)
    : initiativeOf(cause.initiativeOf);

export function linkCause(subject: OriginSubject, cause: WorkCause): CauseEffect<void> {
  return Effect.flatMap(originsOfCause(cause), (origins) =>
    linkOrigins(
      subject,
      origins.map((each) => ({ originId: each.originId, how: each.how })),
    ),
  );
}

export function carriedChatIds(cause: WorkCause): readonly string[] {
  return cause.origins.flatMap((each) => (each.said === null ? [] : [each.said.chatId]));
}

export function inheritedAll(cause: WorkCause): WorkCause {
  return { origins: cause.origins.map((each) => ({ ...each, how: ORIGIN_LINK_HOW.INHERITED })) };
}
