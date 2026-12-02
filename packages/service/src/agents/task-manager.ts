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

/**
 * task-manager.ts -- a task's Manager as the agent tools read and write it: a Manager of the workspace by its agent mention link, as the assignee is a member by theirs.
 *
 * A call names the Manager a task is under by its agent link,
 * `[@Release](…/agent/<agentId>)`, written whole or as its bare address,
 * or null for none; and every task tool answers the Manager the same way,
 * under the workspace's step as the calling member reads it, so the link a
 * read hands back is the one a call may name. Whether the agent named is a
 * live Manager of the workspace is the store's to hold (`managerAdmitted`).
 *
 * Note that a coding agent's answer is written into its transcript, which
 * every member who sees the agent reads, while the task is read on its
 * starter's standing; so an agent's answer names only a Manager every
 * member who reads that transcript sees (`answer-reach.ts`), and reads one
 * reached through its owner's own GitHub token past that as none. A
 * member's own call from outside, whose answer no one else reads, names
 * every Manager they see.
 */

/** What a tool tells the model of the Manager it may name. */
const TASK_MANAGER_WORDS =
  "The Manager the task is under, apart from its assignee, by its agent mention link as " +
  `${AGENT_TOOL.LIST_TASKS} or ${AGENT_TOOL.LIST_AGENTS} names it, ` +
  `\`[@Name](${LINK_ORIGIN}/<workspace>/agent/<id>)\`, or its address alone; an unarchived ` +
  "Manager of the task's workspace. null for none.";

/** A Manager as a call writes one: an agent's mention link, or null for none. */
const taskManagerWrittenSchema = Schema.NullOr(memberLinkWrittenSchema);

/** A Manager as a change or a make names one, described for the model. */
export const TASK_MANAGER_INPUT = describeWire(taskManagerWrittenSchema, TASK_MANAGER_WORDS);

const isAgentId = Schema.is(wireUuidSchema);

/** The agent a call's Manager names: the agent a mention link, whole or bare, is of; nothing for words that name no agent by an id one could have. */
export function managerIdOf(written: string): string | undefined {
  const mention = memberMentionOf(written);

  return mention?.kind === MENTION_KIND.AGENT && isAgentId(mention.agentId)
    ? mention.agentId
    : undefined;
}

/**
 * The Managers of these tasks an answer may name: for a coding agent's call,
 * read on its starter's standing, those every member who reads its
 * transcript sees (`answerableAgents`); for a member's own call, which names
 * no agent, `undefined`, every one they see. Note that a store failure names
 * none rather than failing,
 * because the answer is often of a write already committed, which a refusal
 * would tell the caller never happened.
 */
export const answerableManagers = (
  caller: Agent | undefined,
  tasks: readonly Pick<TaskSummary, "manager">[],
): Effect.Effect<ReadonlySet<string> | undefined, never, DatabaseServices> =>
  Effect.gen(function* () {
    const reach = yield* answerReachOf(caller);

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

/** A task's Manager as a tool answers it: its agent mention link under the workspace's step, or null for none and for one `answerable` leaves out (`answerableManagers`). */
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
