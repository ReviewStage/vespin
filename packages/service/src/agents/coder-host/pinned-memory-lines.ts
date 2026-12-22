import type { Agent } from "@repo/database/models/agent-store";
import { listPinnedMemories } from "@repo/database/models/memory-store";
import { Effect, Schema } from "effect";
import { memoriesRecalledBy } from "../../accounts/workspace-memories.js";

export const HandedRuleSchema = Schema.Struct({ id: Schema.String, text: Schema.String });

export type HandedRule = typeof HandedRuleSchema.Type;

const PINNED_HEADING = "## Pinned memories";

const PINNED_LEAD = "Members pinned these memories for you and every agent; follow them.";

const PINNED_CHANGED_LEAD = "Pinned memories changed:";

export const pinnedMemoriesOf = (agent: Agent) =>
  Effect.map(
    listPinnedMemories(agent.organizationId, memoriesRecalledBy(agent)),
    (pinned): readonly HandedRule[] => pinned.map(({ id, text }) => ({ id, text })),
  );

export function pinnedMemoriesSection(pinned: readonly string[]): string | undefined {
  if (pinned.length === 0) return undefined;

  return [PINNED_HEADING, "", PINNED_LEAD, ...pinned.map((text) => `- ${text}`)].join("\n");
}

export function pinnedMemoriesChangedWords(
  told: readonly HandedRule[],
  standing: readonly HandedRule[],
): string | undefined {
  const toldById = new Map(told.map((rule) => [rule.id, rule.text]));
  const standingIds = new Set(standing.map((rule) => rule.id));

  const changes = [
    ...standing.flatMap((rule) => {
      const was = toldById.get(rule.id);

      if (was === undefined) return [`+ ${rule.text}`];

      return was === rule.text ? [] : [`− ${was}`, `+ ${rule.text}`];
    }),
    ...told.flatMap((rule) => (standingIds.has(rule.id) ? [] : [`− ${rule.text}`])),
  ];

  return changes.length === 0 ? undefined : [PINNED_CHANGED_LEAD, ...changes].join(" ");
}
