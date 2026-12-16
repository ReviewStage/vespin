import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  addWorkspaceRule,
  listPinnedWorkspaceRules,
  proposeWorkspaceRule,
  type StoredWorkspaceRule,
  WORKSPACE_RULE_OUTCOME,
} from "@repo/database/models/workspace-rule-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { MENTION_KIND } from "@repo/features/mention-link";
import { WORKSPACE_RULE_BOUNDS } from "@repo/features/workspace-rule-wire";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, unparsedWire } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Effect, Result, Schema } from "effect";
import type { WireRecord } from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import type { SlackBot } from "../slack/slack-bot.js";
import {
  proposalWithWords,
  RULE_ASK_WORDS,
  RULE_SETTLED,
  ruleAskBody,
  ruleAskOf,
  ruleAskStands,
  settleRuleAsks,
} from "../workspace-rules/rule-asks.js";
import { type AgentCall, agentToolRejected, callerAgent } from "./agent-tools.js";
import { postToInbox } from "./coder-host/inbox.js";
import type { InboxSandboxDoor } from "./coder-host/inbox-image.js";
import { pinProvenance } from "./memory-provenance.js";
import { chatAskPosted } from "./settings-tool.js";
import { workspaceStepOf, writtenMention } from "./written-mentions.js";

const MAX_WHY_CHARS = 300;

const RULE_TEXT = describeWire(
  Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(WORKSPACE_RULE_BOUNDS.MAX_CHARS)),
  "The rule as one short instruction any agent can follow without this conversation, such as " +
    '"Run pnpm check:affected before you open a pull request."',
);

const PIN_INPUT = Schema.Struct({ text: RULE_TEXT });

const PROPOSE_INPUT = Schema.Struct({
  text: RULE_TEXT,
  why: Schema.optionalKey(
    describeWire(
      Schema.Trim.check(Schema.isNonEmpty(), Schema.isMaxLength(MAX_WHY_CHARS)),
      "Why the workspace needs it, in a sentence the member reads beside it, such as what went " +
        "wrong without it.",
    ),
  ),
});

const readPin = Schema.decodeUnknownResult(PIN_INPUT);
const readPropose = Schema.decodeUnknownResult(PROPOSE_INPUT);

const FULL_WORDS = `the workspace already holds ${WORKSPACE_RULE_BOUNDS.MAX_PINNED} rules. Ask a member to delete or merge one in Settings first.`;

const RULE_REFUSAL = {
  UNREADABLE_PIN: `Not pinned: give text as one rule of at most ${WORKSPACE_RULE_BOUNDS.MAX_CHARS} characters.`,
  UNREADABLE_PROPOSE:
    `Not proposed: give text as one rule of at most ${WORKSPACE_RULE_BOUNDS.MAX_CHARS} characters, ` +
    `and why, where given, of at most ${MAX_WHY_CHARS}.`,
  FULL_PIN: `Not pinned: ${FULL_WORDS}`,
  FULL_PROPOSE: `Not proposed: ${FULL_WORDS}`,
  NO_AGENT: "Not done: only an agent pins or proposes a rule.",
  UNAVAILABLE: "Rules are unavailable right now; carry on without it.",
} as const;

const RULE_NOTE = {
  ALREADY_PINNED: "A pinned rule already says this. Nothing changed.",
  ALREADY_PROPOSED: "A proposal already says this and waits on a member. Nothing changed.",
  ASKED:
    "A member's choice on the ask pins it, pins it in their words, or dismisses it; never pin it yourself.",
  NO_ASK:
    "Proposed with no ask: you reach people only through your Manager, so tell it what you " +
    "proposed. A member can pin it in Settings.",
} as const;

const RULE_VERSUS_MEMORY =
  "A rule is an instruction every agent must follow; a fact, decision, or convention worth " +
  `recalling is a memory, kept with ${AGENT_TOOL.SAVE_MEMORY}.`;

export const PIN_RULE_TOOL = {
  name: AGENT_TOOL.PIN_RULE,
  description:
    "Pin a rule every agent and Manager of the workspace follows from now on, such as " +
    '"Never force-push to main." Pin one only where a member\'s own words on this turn ask for ' +
    `it; otherwise call ${AGENT_TOOL.PROPOSE_RULE}. ${RULE_VERSUS_MEMORY} A workspace holds at ` +
    `most ${WORKSPACE_RULE_BOUNDS.MAX_PINNED} rules.`,
  inputSchema: PIN_INPUT,
} as const;

export const PROPOSE_RULE_TOOL = {
  name: AGENT_TOOL.PROPOSE_RULE,
  description:
    "Propose a rule for every agent and Manager of the workspace to follow, where one would " +
    "keep agents from repeating a mistake but no member asked for it. It asks a member to pin " +
    "it, edit then pin it, or pass, and nothing is pinned until they do. Where a member asked " +
    `for the rule, call ${AGENT_TOOL.PIN_RULE}. ${RULE_VERSUS_MEMORY}`,
  inputSchema: PROPOSE_INPUT,
} as const;

function ruleRecord(rule: StoredWorkspaceRule): WireRecord {
  return { id: rule.id, text: rule.text };
}

function accepted(outcome: string, rule: StoredWorkspaceRule, note?: string): WireRecord {
  return {
    status: ACTION_RESULT_STATUS.ACCEPTED,
    outcome,
    rule: ruleRecord(rule),
    ...(note === undefined ? undefined : { note }),
  };
}

const orUnavailable = <R>(
  effect: Effect.Effect<WireRecord, StoreFailure, R>,
): Effect.Effect<WireRecord, never, R> =>
  Effect.catch(effect, (failure) =>
    Effect.as(logStoreFailure(failure), agentToolRejected(RULE_REFUSAL.UNAVAILABLE)),
  );

export function runAgentPinRule(
  call: AgentCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const agent = callerAgent(call.caller);
  const asked = readPin(input);

  if (agent === undefined) return Effect.succeed(agentToolRejected(RULE_REFUSAL.NO_AGENT));

  if (Result.isFailure(asked))
    return Effect.succeed(agentToolRejected(RULE_REFUSAL.UNREADABLE_PIN));
  const { text } = asked.success;
  const workspaceId = agent.organizationId;

  return orUnavailable(
    Effect.gen(function* () {
      const provenance = yield* pinProvenance(agent);

      if (provenance.memberId === undefined) {
        return agentToolRejected(provenance.refusal ?? RULE_REFUSAL.UNAVAILABLE);
      }

      const proposal = yield* proposalWithWords(workspaceId, text);

      const outcome = yield* addWorkspaceRule(workspaceId, provenance.memberId, text, {
        agentId: agent.id,
      });

      switch (outcome.kind) {
        case WORKSPACE_RULE_OUTCOME.PINNED:
          yield* settleRuleAsks(proposal, RULE_SETTLED.PINNED);

          return accepted(outcome.kind, outcome.rule);
        case WORKSPACE_RULE_OUTCOME.ALREADY_PINNED:
          return accepted(outcome.kind, outcome.rule, RULE_NOTE.ALREADY_PINNED);
        case WORKSPACE_RULE_OUTCOME.FULL:
          return agentToolRejected(RULE_REFUSAL.FULL_PIN);
        case WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS:
          return agentToolRejected(RULE_REFUSAL.UNREADABLE_PIN);
        case WORKSPACE_RULE_OUTCOME.NOT_FOUND:
          return agentToolRejected(RULE_REFUSAL.UNAVAILABLE);
      }
    }),
  );
}

function askPosted(
  call: AgentCall,
  rule: StoredWorkspaceRule,
  why: string | undefined,
  canPost: boolean,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord | undefined, never, DatabaseServices | SlackBot> {
  const agent = callerAgent(call.caller);

  if (agent === undefined) return Effect.succeed(undefined);
  const ask = ruleAskOf(rule.text);
  const body = ruleAskBody(rule.text, why);

  if (agent.kind === AGENT_KIND.MANAGER) {
    return chatAskPosted(call, ask, RULE_ASK_WORDS.TITLE, body, sandbox).pipe(
      Effect.catch(() => Effect.succeed(agentToolRejected(RULE_REFUSAL.UNAVAILABLE))),
    );
  }

  if (!canPost) return Effect.succeed(undefined);

  const { userId, taskId, id: agentId, organizationId, conversationId } = agent;

  return Effect.gen(function* () {
    const step = yield* workspaceStepOf(userId, organizationId);
    const to = writtenMention({ kind: MENTION_KIND.PERSON, userId }, "member", step);

    const posted = yield* postToInbox(
      { userId, taskId, agentId, organizationId, conversationId },
      unparsedWire({ key: `rule-${rule.id}`, title: RULE_ASK_WORDS.TITLE, body, ask, to }),
      sandbox,
    );

    return posted.status === ACTION_RESULT_STATUS.ACCEPTED
      ? {
          status: posted.status,
          ask: { id: posted.thread.id, key: posted.thread.key, status: posted.thread.status },
        }
      : agentToolRejected(posted.reason);
  }).pipe(
    Effect.catch((failure) =>
      Effect.as(logStoreFailure(failure), agentToolRejected(RULE_REFUSAL.UNAVAILABLE)),
    ),
  );
}

function askedRecord(posted: WireRecord | undefined): WireRecord {
  if (posted === undefined) return { note: RULE_NOTE.NO_ASK };

  if (posted.status !== ACTION_RESULT_STATUS.ACCEPTED) {
    return { ask_refused: posted.reason ?? RULE_REFUSAL.UNAVAILABLE, note: RULE_NOTE.NO_ASK };
  }

  return { asked: posted, note: RULE_NOTE.ASKED };
}

export function runAgentProposeRule(
  call: AgentCall,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
  canPost: boolean,
): Effect.Effect<WireRecord, never, DatabaseServices | SlackBot> {
  const agent = callerAgent(call.caller);
  const asked = readPropose(input);

  if (agent === undefined) return Effect.succeed(agentToolRejected(RULE_REFUSAL.NO_AGENT));

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(RULE_REFUSAL.UNREADABLE_PROPOSE));
  }

  const { text, why } = asked.success;
  const workspaceId = agent.organizationId;

  return orUnavailable(
    Effect.gen(function* () {
      const pinned = yield* listPinnedWorkspaceRules(workspaceId);

      if (pinned.length >= WORKSPACE_RULE_BOUNDS.MAX_PINNED) {
        return agentToolRejected(RULE_REFUSAL.FULL_PROPOSE);
      }

      const outcome = yield* proposeWorkspaceRule(workspaceId, text, { agentId: agent.id });

      switch (outcome.kind) {
        case WORKSPACE_RULE_OUTCOME.PROPOSED: {
          const posted = yield* askPosted(call, outcome.rule, why, canPost, sandbox);

          return { ...accepted(outcome.kind, outcome.rule), ...askedRecord(posted) };
        }

        case WORKSPACE_RULE_OUTCOME.ALREADY_PINNED:
          return accepted(outcome.kind, outcome.rule, RULE_NOTE.ALREADY_PINNED);
        case WORKSPACE_RULE_OUTCOME.ALREADY_PROPOSED: {
          const unasked =
            outcome.rule.agentId === agent.id && !(yield* ruleAskStands(outcome.rule));

          if (!unasked) return accepted(outcome.kind, outcome.rule, RULE_NOTE.ALREADY_PROPOSED);

          const posted = yield* askPosted(call, outcome.rule, why, canPost, sandbox);

          return { ...accepted(outcome.kind, outcome.rule), ...askedRecord(posted) };
        }

        case WORKSPACE_RULE_OUTCOME.TEXT_OUT_OF_BOUNDS:
          return agentToolRejected(RULE_REFUSAL.UNREADABLE_PROPOSE);
        case WORKSPACE_RULE_OUTCOME.NOT_FOUND:
          return agentToolRejected(RULE_REFUSAL.UNAVAILABLE);
      }
    }),
  );
}
