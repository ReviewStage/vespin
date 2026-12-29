import { readAgent } from "@repo/database/models/agent-store";
import {
  deleteAgentWakeup,
  moveAgentWakeup,
  overdueAgentWakeups,
  standingAgentWakeup,
} from "@repo/database/models/agent-wakeups";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { HOSTED_API_ERROR } from "@repo/features";
import { Data, Duration, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../../due-checks/due-check-handler.js";
import type { HostedRefusal } from "../../http/http-effect.js";
import { AGENT_WAKEUP } from "./agent-wakeup-bounds.js";
import { FORK_KEY } from "./fork-key.js";
import { routedSessions } from "./runtime-sessions.js";
import { agentLineSender, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

class AgentWakeupRefused extends Data.TaggedError("AgentWakeupRefused")<{
  readonly reason: { readonly _tag: string };
}> {}

const wakeupRefused = (wakeupId: string, refusal: HostedRefusal) =>
  Effect.gen(function* () {
    if (refusal.error !== HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED) {
      return yield* new AgentWakeupRefused({
        reason: { _tag: refusal.error.replaceAll("-", "_") },
      });
    }

    if (refusal.resetsAt === undefined) {
      yield* deleteAgentWakeup(wakeupId);
      yield* Effect.logWarning(
        `an agent's wakeup ended at a usage limit with no known reset: ${refusal.error}`,
      );

      return DUE_CHECK_SETTLED;
    }

    yield* moveAgentWakeup(wakeupId, new Date(refusal.resetsAt));
    yield* Effect.logInfo(`an agent's wakeup moved to its plan's reset: ${refusal.error}`);

    return DUE_CHECK_SETTLED;
  });

const wakeupDelivered = (wakeupId: string) =>
  Effect.gen(function* () {
    const standing = yield* standingAgentWakeup(wakeupId);

    if (Option.isNone(standing)) return DUE_CHECK_SETTLED;
    const { userId, agentId, prompt } = standing.value;
    const agent = yield* readAgent(userId, agentId);

    if (Option.isNone(agent)) {
      yield* deleteAgentWakeup(wakeupId);

      return DUE_CHECK_SETTLED;
    }

    return yield* steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text: prompt,
        clientKey: `agent-wakeup:${wakeupId}`,
        forkKey: FORK_KEY.agent(agentId),
        sender: agentLineSender(agent.value),
        metadata: APP_LINE_METADATA,
        failsAtOpenLimit: true,
      },
    ).pipe(
      Effect.matchEffect({
        onFailure: (refusal) => wakeupRefused(wakeupId, refusal),
        onSuccess: () => Effect.as(deleteAgentWakeup(wakeupId), DUE_CHECK_ACTED),
      }),
    );
  });

export const agentWakeupDueCheck: DueCheckHandler = {
  handle: wakeupDelivered,
  overdue: (now, graceMs, limit) =>
    Effect.map(
      overdueAgentWakeups(
        new Date(now - Duration.toMillis(AGENT_WAKEUP.RETAINED_PAST_DUE)),
        new Date(now - graceMs),
        limit,
      ),
      (wakeups) => wakeups.map(({ id, dueAt }) => ({ id, dueAt: dueAt.getTime() })),
    ),
};
