import { forkHearing, isFork } from "@repo/database/models/agent-forks";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { sentLineId } from "@repo/wire/host-ids";
import { Effect, Option } from "effect";
import { HOSTED_REFUSAL, hostedStoreOrUnavailable } from "../../http/http-effect.js";
import { featureEnabled } from "../../providers/feature-flags.js";
import { runsInCloudSandbox } from "../machine/in-sandbox.js";
import { FORK_KEY } from "./fork-key.js";
import { chatOfLine } from "./manager-chat-line.js";
import { harnessOf } from "./native-runtime.js";
import type { Wake } from "./steer.js";

const answersInForks = Effect.fnUntraced(function* (userId: string, agent: Agent) {
  if (agent.kind !== AGENT_KIND.MANAGER || isFork(agent) || !runsInCloudSandbox(agent)) {
    return false;
  }

  const routing = Option.getOrUndefined(
    yield* hostedStoreOrUnavailable(readAgentRouting(userId, agent.id)),
  );

  const harness = harnessOf(routing?.runtime);

  return (
    harness !== undefined &&
    HARNESS_SPEC[harness].sessions.forked &&
    routing?.payer === AGENT_PAYER.API_KEY &&
    routing.pendingSwitch === null &&
    (yield* featureEnabled(FEATURE_FLAG.PARALLEL_MANAGER_TURNS, agent.userId, agent.organizationId))
  );
});

export const wakeHeardBy = Effect.fn("web/wakeHeardBy")(function* <Asked extends Wake>(
  userId: string,
  agent: Agent,
  asked: Asked,
) {
  if (!(yield* answersInForks(userId, agent))) return { hearer: agent, wake: asked };
  const chat = asked.chat ?? (yield* chatOfLine(userId, agent, asked));
  const clientKey = asked.adopts?.at(-1) ?? asked.clientKey;

  const forkKey =
    asked.forkKey === FORK_KEY.OWN_THREAD
      ? FORK_KEY.thread(chat ?? { id: clientKey, threadRoot: null })
      : asked.forkKey;

  const hearer = yield* hostedStoreOrUnavailable(
    forkHearing(agent, { forkKey, clientId: sentLineId(clientKey) }),
  );

  if (Option.isNone(hearer)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return { hearer: hearer.value, wake: chat === undefined ? asked : { ...asked, chat } };
});
