import { type AgentOriginLiveAnswer, agentOriginOfLive } from "@repo/features/agent-origin-live";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import { type AgentOrigin, agentOriginSchema } from "@repo/features/agent-wire";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { Effect, Option, Schema, type Scope } from "effect";
import { type AppAgentOrigins, NO_AGENT_ORIGINS } from "./app-state.js";
import { gatedKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, type HeldSlice, heldSlice } from "./live-collection.js";
import { pushedFailure, pushLive } from "./live-push.js";

/**
 * origin-follow.ts -- the run of an automation that started each agent whose tab the windows hold, followed over the service's held poll and told whole on its app-state slice.
 *
 * An agent's tab draws the agent itself from the task list, which names
 * the automation that started it but carries no run, since a list of many
 * carries no prompt. The tab holds the run by the agent's id, and the host
 * follows it while any window holds it and a while after (`heldSlice`), so
 * opening the tab again reads nothing. Nothing moves the run once the
 * agent is made, so its follow answers once and is held quiet after. Where
 * Instant surfaces is on in the agent's workspace, each agent's origin last
 * read is kept on the account's disk (`held-kept.ts`), so its tab draws the
 * run at once on a launch while the read asks again.
 */

/** How many agents keep their origin across a launch, the oldest kept let go first. */
const KEPT_ORIGINS = 200;

/** A read the service did not answer, as the client and the gate tell it. */
interface OriginUnanswered {
  readonly failure: string;
}

export interface OriginFollowDependencies {
  /** The read of `agentId`'s origin sealed for `userId`, its rows inline at the poll address where it polls, held past `after` where it names one. */
  readonly seal: (
    agentId: string,
    poll: boolean,
    userId: string,
    after?: string,
  ) => Effect.Effect<AgentOriginLiveAnswer | OriginUnanswered>;
  /** The account signed in, which every seal names; none while nobody is. */
  readonly accountId: () => string | undefined;
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  readonly tell: (held: AppAgentOrigins) => void;
  /** Where the account keeps each agent's origin last read across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** Whether Instant surfaces is on in `agentId`'s workspace, behind which its origin is kept; off keeps nothing, as before. */
  readonly instant: (agentId: string) => boolean;
}

/** Follows `agentId`'s origin live until let go, each change told through `answers`: null for an agent no run started, and unanswered where a row is off its own shape. */
function followOrigin(
  dependencies: OriginFollowDependencies,
  agentId: string,
  answers: HeldAnswers<AgentOrigin | null>,
): Effect.Effect<void> {
  // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
  const userId = dependencies.accountId();
  /** Whether that account still stands signed in behind an open gate. */
  const stands = () => dependencies.gate() && dependencies.accountId() === userId;
  // Whether the last seal was refused as the agent gone or out of the account's reach, which under Instant surfaces lets its kept origin go.
  let denied = false;

  return pushLive({
    seal: (poll, after) =>
      dependencies.gate() && userId !== undefined
        ? Effect.map(dependencies.seal(agentId, poll, userId, after), (sealed) => {
            denied = "failure" in sealed && sealed.failure === AGENT_CALL_FAILURE.NOT_FOUND;

            return "failure" in sealed ? pushedFailure(sealed, stands()) : sealed;
          })
        : Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true }),
    decode: (parts) => Option.some(parts.origin),
    publish: (rows, cause) =>
      Effect.sync(() => {
        if (rows === undefined && denied && dependencies.instant(agentId)) {
          return answers.refused(cause);
        }

        const origin = rows === undefined ? undefined : agentOriginOfLive(rows);

        if (origin === undefined) return answers.unanswered();
        answers.answered(origin);
      }),
  });
}

/**
 * The held lifetime over every agent's origin the windows hold
 * (`heldSlice`), told whole on its slice: each agent's read as its follow
 * last told it, kept where a later read does not answer, and failed where it
 * never answered; one the service refused for good, an agent the account
 * does not reach, is told failed and followed no longer until every window
 * lets it go and one holds it anew.
 */
export function heldAgentOrigins(
  dependencies: OriginFollowDependencies,
): Effect.Effect<HeldSlice<string>, never, Scope.Scope> {
  return heldSlice<typeof LIVE_READ.AGENT_ORIGINS, string>({
    kept:
      dependencies.held === undefined
        ? NOT_STORED
        : gatedKept(
            keptHeld(dependencies.held, {
              read: "agent-origin",
              version: 1,
              entries: KEPT_ORIGINS,
              keyOf: (agentId: string) => agentId,
              schema: Schema.NullOr(agentOriginSchema),
              keptOf: (origin: AgentOrigin | null) => origin,
              rowsOf: (origin): AgentOrigin | null => origin,
            }),
            dependencies.instant,
          ),
    empty: NO_AGENT_ORIGINS,
    path: (agentId) => [agentId],
    gate: dependencies.gate,
    follow: (agentId, answers) => followOrigin(dependencies, agentId, answers),
    tell: dependencies.tell,
  });
}
