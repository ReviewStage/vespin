import { readAgent } from "@repo/database/models/agent-store";
import {
  deleteAgentWakeup,
  overdueAgentWakeups,
  standingAgentWakeup,
} from "@repo/database/models/agent-wakeups";
import { APP_LINE_METADATA, storeWriter } from "@repo/database/models/writer";
import { Duration, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
} from "../../due-checks/due-check-handler.js";
import { AGENT_WAKEUP } from "./agent-wakeup-bounds.js";
import { routedSessions } from "./runtime-sessions.js";
import { agentLineSender, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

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

    yield* steerAgent(
      yield* routedSessions(userId),
      storeWriter({ tools: CODER_TOOL_SET }),
      userId,
      agent.value,
      {
        text: prompt,
        clientKey: `agent-wakeup:${wakeupId}`,
        sender: agentLineSender(agent.value),
        metadata: APP_LINE_METADATA,
      },
    );
    yield* deleteAgentWakeup(wakeupId);

    return DUE_CHECK_ACTED;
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
