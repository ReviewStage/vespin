import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { MENTION_KIND, memberMentionOf } from "@repo/features/mention-link";
import type { TaskSummary } from "@repo/features/task-wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Option, Schema } from "effect";
import { wireUuidSchema } from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { answerableAgents, answerReachOf } from "./answer-reach.js";
import { memberLinkWrittenSchema } from "./task-assignee.js";
import { writtenMention } from "./written-mentions.js";

const TASK_MANAGER_WORDS =
  "The Manager the task is under, apart from its assignee, by its id as " +
  `${AGENT_TOOL.LIST_AGENTS} answers it, or its agent mention link as ` +
  `${AGENT_TOOL.LIST_TASKS} or ${AGENT_TOOL.LIST_AGENTS} names it, ` +
  `\`[@Name](${LINK_ORIGIN}/<workspace>/agent/<id>)\`, or its address alone; an unarchived ` +
  "Manager of the task's workspace. null for none.";

const taskManagerWrittenSchema = Schema.NullOr(memberLinkWrittenSchema);

export const TASK_MANAGER_INPUT = describeWire(taskManagerWrittenSchema, TASK_MANAGER_WORDS);

const isAgentId = Schema.is(wireUuidSchema);

export function managerIdOf(written: string): string | undefined {
  const trimmed = written.trim();
  const bare = trimmed.toLowerCase();

  if (isAgentId(bare)) return bare;

  const mention = memberMentionOf(trimmed);

  return mention?.kind === MENTION_KIND.AGENT && isAgentId(mention.agentId)
    ? mention.agentId
    : undefined;
}

export const answerableManagers = (
  caller: Agent | undefined,
  tasks: readonly Pick<TaskSummary, "manager">[],
): Effect.Effect<ReadonlySet<string> | undefined, never, DatabaseServices> =>
  Effect.gen(function* () {
    const reach = answerReachOf(caller);

    if (caller === undefined || reach === undefined) return undefined;

    const ids = new Set(
      tasks.flatMap(({ manager }) => (manager === undefined ? [] : [manager.agentId])),
    );

    const managers: Agent[] = [];

    for (const id of ids) {
      const manager = yield* readAgent(caller.userId, id);

      if (Option.isSome(manager)) managers.push(manager.value);
    }

    const named = yield* answerableAgents(reach, caller.userId, managers);

    return new Set(named.map((manager) => manager.id));
  }).pipe(
    Effect.catch((failure: StoreFailure) => Effect.as(logStoreFailure(failure), new Set<string>())),
  );

export function managerMentionOf(
  task: Pick<TaskSummary, "manager">,
  step: string,
  answerable: ReadonlySet<string> | undefined,
): string | null {
  const { manager } = task;

  if (manager === undefined || (answerable !== undefined && !answerable.has(manager.agentId))) {
    return null;
  }

  return writtenMention({ kind: MENTION_KIND.AGENT, agentId: manager.agentId }, manager.name, step);
}
