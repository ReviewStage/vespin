import { Schema } from "effect";

export const HandedRuleSchema = Schema.Struct({ id: Schema.String, text: Schema.String });

export type HandedRule = typeof HandedRuleSchema.Type;

const RULES_HEADING = "## Workspace rules";

const RULES_LEAD = "These are this workspace's standing rules; follow them.";

const RULES_CHANGED_LEAD = "Rules changed:";

export function workspaceRulesSection(rules: readonly string[]): string | undefined {
  if (rules.length === 0) return undefined;

  return [RULES_HEADING, "", RULES_LEAD, ...rules.map((rule) => `- ${rule}`)].join("\n");
}

export function rulesChangedWords(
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

  return changes.length === 0 ? undefined : [RULES_CHANGED_LEAD, ...changes].join(" ");
}
