import { AGENT_TOOL } from "@repo/features/agent-tools";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { MENTION_KIND, memberMentionOf } from "@repo/features/mention-link";
import type { TaskSummary } from "@repo/features/task-wire";
import { describeWire } from "@repo/wire/effect";
import { Schema } from "effect";
import { wireUuidSchema } from "../core.js";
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

/** A task's Manager as a tool answers it: its agent mention link under the workspace's step, or null for none. */
export function managerMentionOf(task: Pick<TaskSummary, "manager">, step: string): string | null {
  const { manager } = task;

  if (manager === undefined) return null;

  return writtenMention({ kind: MENTION_KIND.AGENT, agentId: manager.agentId }, manager.name, step);
}
