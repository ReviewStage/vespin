import type { DatabaseServices } from "@repo/database/core/query";
import { readAgent, readAgentStarter } from "@repo/database/models/agent-store";
import {
  listProposedWorkspaceRules,
  type StoredWorkspaceRule,
  sameRuleWords,
} from "@repo/database/models/workspace-rule-store";
import { inboxAskingThread } from "@repo/features/inbox-digest";
import { INBOX_ASK, INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { unparsedWire } from "@repo/wire";
import { Effect, Option } from "effect";
import { withdrawAsk } from "../agents/coder-host/inbox.js";
import { afterResponse } from "../http/after-response.js";
import { logStoreFailure } from "../http/store-failure.js";
import { agentInboxItems } from "../inbox/inbox-store.js";

export const RULE_CHOICE = {
  PIN: "Pin rule",
  EDIT: "Edit, then pin",
  NOT_NOW: "Not now",
} as const;

export const RULE_ASK_WORDS = {
  TITLE: "Pin a rule for every agent?",
  LEAD: "I'd like every agent and Manager in this workspace to follow this rule:",
  EDIT: "Write the rule as it should read in your answer, and it is pinned in your words.",
  NOT_NOW: "Nothing is pinned, and the proposal is dismissed.",
} as const;

export const RULE_SETTLED = {
  PINNED: "This rule is pinned now.",
  DISMISSED: "This proposal was dismissed.",
  EDITED: "This proposal was edited, so it waits in Settings now.",
} as const;

type RuleSettled = (typeof RULE_SETTLED)[keyof typeof RULE_SETTLED];

const CHOICE_ORDER: readonly string[] = [RULE_CHOICE.PIN, RULE_CHOICE.EDIT, RULE_CHOICE.NOT_NOW];

interface OfferedRuleAsk {
  readonly type: string;
  readonly options?: readonly { readonly label: string; readonly detail?: string | undefined }[];
}

export function ruleAskOf(text: string) {
  return {
    type: INBOX_ASK.DECIDE,
    options: [
      { label: RULE_CHOICE.PIN, detail: text },
      { label: RULE_CHOICE.EDIT, detail: RULE_ASK_WORDS.EDIT },
      { label: RULE_CHOICE.NOT_NOW, detail: RULE_ASK_WORDS.NOT_NOW },
    ],
  } as const;
}

export function ruleAskBody(text: string, why: string | undefined): string {
  const quoted = text
    .split("\n")
    .map((line) => `> ${line}`)
    .join("\n");

  return [RULE_ASK_WORDS.LEAD, quoted, ...(why === undefined ? [] : [why])].join("\n\n");
}

export function proposedRuleText(ask: OfferedRuleAsk): string | undefined {
  if (ask.type !== INBOX_ASK.DECIDE || ask.options === undefined) return undefined;
  const labels = ask.options.map((option) => option.label);

  if (
    labels.length !== CHOICE_ORDER.length ||
    labels.some((label, at) => label !== CHOICE_ORDER[at])
  )
    return undefined;

  return ask.options[0]?.detail;
}

const openRuleAsks = (proposal: StoredWorkspaceRule) =>
  Effect.gen(function* () {
    const agentId = proposal.agentId;

    if (agentId === null) return undefined;

    const starter = yield* readAgentStarter(agentId);

    if (Option.isNone(starter)) return undefined;

    const agent = yield* readAgent(starter.value, agentId);

    if (Option.isNone(agent)) return undefined;

    const poster = { userId: starter.value, taskId: agent.value.taskId, agentId };
    const open = yield* agentInboxItems(poster, INBOX_STATUS.OPEN);

    const asking = open.filter((item) => {
      const ask = openAskOf(inboxAskingThread(item))?.ask;

      return ask !== undefined && proposedRuleText(ask) === proposal.text;
    });

    return { poster, asking };
  });

export function ruleAskStands(proposal: StoredWorkspaceRule) {
  return Effect.map(openRuleAsks(proposal), (open) => (open?.asking.length ?? 0) > 0);
}

const settledFor = (proposal: StoredWorkspaceRule, reason: RuleSettled) =>
  Effect.gen(function* () {
    const open = yield* openRuleAsks(proposal);

    if (open === undefined) return;

    yield* Effect.forEach(
      open.asking,
      (item) => withdrawAsk(open.poster, unparsedWire({ key: item.key, reason })),
      { discard: true },
    );
  });

export function settleRuleAsks(
  proposal: StoredWorkspaceRule | undefined,
  reason: RuleSettled,
): Effect.Effect<void, never, DatabaseServices> {
  if (proposal === undefined) return Effect.void;

  return afterResponse(
    "a rule proposal's ask settling",
    settledFor(proposal, reason).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
  );
}

export function proposalOf(workspaceId: string, find: (rule: StoredWorkspaceRule) => boolean) {
  return Effect.map(listProposedWorkspaceRules(workspaceId), (proposals) => proposals.find(find));
}

export function proposalWithWords(workspaceId: string, text: string) {
  return proposalOf(workspaceId, (rule) => sameRuleWords(rule.text, text));
}
