import {
  AGENT_ORIGIN_READ,
  type AgentOriginLiveAnswer,
  agentOriginOfLive,
} from "@repo/features/agent-origin-live";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { type AgentOrigin, agentOriginSchema } from "@repo/features/agent-wire";
import { refusedFacts } from "@repo/features/failure-facts";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppAgentOrigins, NO_AGENT_ORIGINS } from "./app-state.js";
import { type HeldKeptStore, keptHeld, keptWhile, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";

const KEPT_ORIGINS = 200;

interface OriginUnanswered {
  readonly failure: string;
}

export interface OriginFollowDependencies {
  readonly seal: (
    agentId: string,
    poll: boolean,
    userId: string,
    after?: string,
  ) => Effect.Effect<AgentOriginLiveAnswer | OriginUnanswered>;
  readonly accountId: () => string | undefined;
  readonly gate: () => boolean;
  readonly tell: (held: AppAgentOrigins) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly reaches: (agentId: string) => boolean;
}

function followOrigin(
  dependencies: OriginFollowDependencies,
  agentId: string,
  answers: HeldAnswers<AgentOrigin | null>,
): Effect.Effect<void> {
  const userId = dependencies.accountId();
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  let denied = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? Effect.map(dependencies.seal(agentId, poll, userId, after), (sealed) => {
            denied = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return "failure" in sealed ? pushedFailure(sealed, stands()) : sealed;
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    rows: AGENT_ORIGIN_READ.rows,
    decode: (parts) => Option.some(parts.origin),
    publish: (rows, cause) =>
      Effect.sync(() => {
        if (rows === undefined && denied) {
          return answers.refused(refusedFacts(AGENT_CALL_FAILURE.NOT_FOUND, cause));
        }

        const origin = rows === undefined ? undefined : agentOriginOfLive(rows);

        if (origin === undefined) return answers.unanswered();
        answers.answered(origin);
      }),
  });
}

export function heldAgentOrigins(
  dependencies: OriginFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.AGENT_ORIGINS, string>({
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : keptWhile(
            keptHeld(dependencies.held, {
              read: "agent-origin",
              version: 1,
              entries: KEPT_ORIGINS,
              keyOf: (agentId: string) => agentId,
              schema: Schema.NullOr(agentOriginSchema),
              keptOf: (origin: AgentOrigin | null) => origin,
              rowsOf: (origin): AgentOrigin | null => origin,
            }),
            dependencies.reaches,
          ),
    empty: NO_AGENT_ORIGINS,
    path: (agentId) => [agentId],
    gate: dependencies.gate,
    follow: (agentId, answers) => followOrigin(dependencies, agentId, answers),
    tell: dependencies.tell,
  });
}
