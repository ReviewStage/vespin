import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readStandingStarter } from "@repo/database/models/agent-store";
import { storeWriter } from "@repo/database/models/writer";
import type { BootFailure } from "@repo/features/agent-boot";
import { bootFailedWords } from "@repo/features/agent-boot-words";
import { AGENT_MESSAGE_LEAD } from "@repo/features/agent-wire";
import { MENTION_KIND, withoutMemberLinks } from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { causeKind } from "@repo/runtime/effect";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { MESSAGE_CHANNEL } from "../../core.js";
import { workspaceStepOf, writtenMention } from "../written-mentions.js";
import { FORK_KEY } from "./fork-key.js";
import type { QueueSessions } from "./runtime-sessions.js";
import { agentLineSender, steerAgent } from "./steer.js";
import { CODER_TOOL_SET } from "./tool-set.js";

export interface FailedBoot {
  readonly attempt: number;
  readonly failure: BootFailure;
}

export function reportBootFailureToStarter(
  sessionsFor: QueueSessions,
  agent: Agent,
  boot: FailedBoot,
): Effect.Effect<void, never, DatabaseServices | HttpClient.HttpClient | SandboxRegistry> {
  return Effect.gen(function* () {
    const starter = yield* readStandingStarter(agent);

    if (Option.isNone(starter)) return;
    const step = yield* workspaceStepOf(agent.userId, agent.organizationId);

    const mention = writtenMention(
      { kind: MENTION_KIND.AGENT, agentId: agent.id },
      agentName(agent),
      step,
    );

    const text = `${AGENT_MESSAGE_LEAD} · ${mention}, an agent you started, failed to boot. ${bootFailedWords(boot.failure)}`;
    const agentSessions = yield* sessionsFor(starter.value.userId);
    yield* steerAgent(
      agentSessions,
      storeWriter({ tools: CODER_TOOL_SET }),
      starter.value.userId,
      starter.value,
      {
        text,
        mentionWords: withoutMemberLinks(text),
        clientKey: `boot-failed:${agent.id}:${boot.attempt}`,
        forkKey: FORK_KEY.agent(agent.id),
        sender: agentLineSender(agent),
        metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
      },
    );
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.logWarning("a started agent's boot failure was not handed to its starter", {
        failure: causeKind(cause),
      }),
    ),
  );
}
