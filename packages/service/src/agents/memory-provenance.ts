import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  lineSendersOf,
  RUNNING_TURN_STATUSES,
} from "@repo/database/models/agent-store";
import type { MemorySource } from "@repo/database/models/memory-store";
import {
  latestTurnOf,
  listTurnOpeners,
  type MessageListRead,
  readMessageByClientId,
} from "@repo/database/models/message-reads";
import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  AGENT_TOOL,
  CLAUDE_CODE_TOOL,
  CODEX_TOOL,
  CURSOR_TOOL,
  GEMINI_TOOL,
  isGeminiWebTool,
} from "@repo/features/agent-tools";
import { automationRun } from "@repo/features/model-label";
import { toolPartName } from "@repo/wire/ui-messages";
import { Effect, Predicate } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { CODER_TOOL_SET, RETIRED_CODER_TOOL } from "./coder-host/tool-set.js";
import { heardSlackTeammate, SLACK_TEAMMATE } from "./slack-teammate-turn.js";

const MEMORY_PROVENANCE_REFUSAL = {
  AUTOMATION:
    "Not remembered: an automation opened this turn, so no member " +
    "settled what it holds. Keep a fact on a turn a member's own words open, if it still matters then.",
  WEB_READ:
    "Not remembered: this turn read the web, and a page's words are no settled fact of the " +
    "team's. Keep a fact on a later turn, from what a member said or the code shows.",
  SLACK_TEAMMATE:
    "Not remembered: someone with no account in this workspace wrote on this turn from Slack, " +
    "so no member settled what it holds. Keep a fact on a turn a member's own words open.",
  SLACK_COLLEAGUE:
    "Not remembered: a colleague of your owner wrote on this turn from Slack, " +
    "so the turn is not your owner's alone. Keep a fact on a turn your owner's own words open.",
  UNREADABLE: "Not remembered: couldn't verify who wrote this turn. Carry on without it.",
} as const;

const FORGET_PROVENANCE_REFUSAL = {
  AUTOMATION:
    "Not forgotten: an automation opened this turn, so no member asked for it. Forget a " +
    "memory on the turn a member's own words open, such as their answer on your thread.",
  WEB_READ:
    "Not forgotten: this turn read the web, and a page's words may not delete what the " +
    "team kept. Forget it on a later turn a member's own words open, if they still ask.",
  SLACK_TEAMMATE:
    "Not forgotten: someone with no account in this workspace wrote on this turn from Slack, " +
    "so no member asked for it. Forget a memory on a turn a member's own words open.",
  SLACK_COLLEAGUE:
    "Not forgotten: a colleague of your owner wrote on this turn from Slack, " +
    "so the turn is not your owner's alone. Forget a memory on a turn your owner's own words open.",
  UNREADABLE: "Not forgotten: couldn't verify who wrote this turn. Carry on without it.",
} as const;

const PIN_ASK = 'Save it without pinned, and ask the member in chat, "Pin this?"';

const PIN_PROVENANCE_REFUSAL = {
  AUTOMATION: `Not saved: an automation opened this turn, so no member asked to pin this. ${PIN_ASK}`,
  WEB_READ: `Not saved: this turn read the web, and a page's words may not pin a memory into every agent's prompt. ${PIN_ASK}`,
  SLACK_TEAMMATE: `Not saved: someone with no account in this workspace wrote on this turn from Slack, so no member asked to pin this. ${PIN_ASK}`,
  SLACK_COLLEAGUE: `Not saved: a colleague of your owner wrote on this turn from Slack, so the turn is not your owner's alone. ${PIN_ASK}`,
  UNREADABLE: `Not saved: couldn't verify who wrote this turn. ${PIN_ASK}`,
  NOT_MEMBER: `Not saved: no member's own words opened this turn. ${PIN_ASK}`,
} as const;

interface ProvenanceRefusals {
  readonly AUTOMATION: string;
  readonly WEB_READ: string;
  readonly SLACK_TEAMMATE: string;
  readonly SLACK_COLLEAGUE: string;
  readonly UNREADABLE: string;
}

const WEB_READS: ReadonlySet<string> = new Set([
  AGENT_TOOL.READ_WEB_PAGE,
  AGENT_TOOL.WEB_SEARCH,
  AGENT_TOOL.BROWSER,
  AGENT_TOOL.COMPUTER,
  RETIRED_CODER_TOOL.WEB_FETCH,
  RETIRED_CODER_TOOL.SEARCH_WEB,
  CLAUDE_CODE_TOOL.WEB_FETCH,
  CLAUDE_CODE_TOOL.WEB_SEARCH,
  CODEX_TOOL.WEB_SEARCH,
  CURSOR_TOOL.WEB_SEARCH,
  CURSOR_TOOL.WEB_FETCH,
]);

function calledTool(part: {
  readonly type: string;
  readonly toolName?: unknown;
}): string | undefined {
  if (part.type === "dynamic-tool")
    return Predicate.isString(part.toolName) ? part.toolName : undefined;

  return toolPartName(part.type);
}

function readsWeb(part: {
  readonly type: string;
  readonly toolName?: unknown;
  readonly input?: unknown;
}): boolean {
  const tool = calledTool(part);

  if (tool === undefined) return false;

  if (tool !== GEMINI_TOOL.TOOL) return WEB_READS.has(tool);

  return (
    Predicate.hasProperty(part.input, "name") &&
    Predicate.isString(part.input.name) &&
    isGeminiWebTool(part.input.name)
  );
}

const automationLine = (agent: Agent, messageId: string) =>
  Effect.map(
    lineSendersOf({ userId: agent.userId, conversationId: agent.conversationId }, [messageId]),
    (senders) => {
      const sent = senders.get(messageId);

      return sent === undefined
        ? automationRun(agent) !== undefined
        : sent.kind === MESSAGE_SENDER.AUTOMATION;
    },
  );

interface TurnUnderWay {
  readonly id: string;
  readonly openers: MessageListRead;
}

const turnUnderWay = (
  agent: Agent,
): Effect.Effect<TurnUnderWay | undefined, StoreFailure, DatabaseServices> =>
  Effect.gen(function* () {
    const turn = yield* latestTurnOf(agent.userId, agent.conversationId);

    if (turn === undefined || !RUNNING_TURN_STATUSES.has(turn.status)) return undefined;

    const openers = yield* listTurnOpeners(agent.userId, agent.conversationId, CODER_TOOL_SET, [
      turn.id,
    ]);

    return { id: turn.id, openers };
  });

function sourceOf(agent: Agent, turn: TurnUnderWay | undefined): MemorySource {
  const opener = turn?.openers.ok === true ? turn.openers.value[0] : undefined;

  return { agentId: agent.id, messageId: opener?.id ?? null };
}

const openedByAutomation = (agent: Agent, openers: MessageListRead) =>
  Effect.gen(function* () {
    if (!openers.ok) return undefined;
    const opener = openers.value[0];

    if (opener === undefined) return false;

    return yield* automationLine(agent, opener.id);
  });

const readTheWeb = (agent: Agent, turnId: string) =>
  Effect.map(
    readMessageByClientId(agent.userId, agent.conversationId, CODER_TOOL_SET, turnId),
    (journal) => {
      if (!journal.ok) return undefined;

      return journal.value.some((record) => record.message.parts.some(readsWeb));
    },
  );

export interface MemoryProvenance {
  readonly refusal: string | undefined;
  readonly source: MemorySource;
}

const refusalOf = (agent: Agent, turn: TurnUnderWay | undefined, words: ProvenanceRefusals) =>
  Effect.gen(function* () {
    if (turn === undefined) return undefined;

    const target = { userId: agent.userId, conversationId: agent.conversationId };

    const [automation, web, slack] = yield* Effect.all(
      [
        openedByAutomation(agent, turn.openers),
        readTheWeb(agent, turn.id),
        heardSlackTeammate(target),
      ],
      { concurrency: "unbounded" },
    );

    if (automation === true) return words.AUTOMATION;

    if (slack === SLACK_TEAMMATE.COLLEAGUE) return words.SLACK_COLLEAGUE;

    if (slack === SLACK_TEAMMATE.NO_ACCOUNT) return words.SLACK_TEAMMATE;

    if (web === true) return words.WEB_READ;

    if (automation === undefined || web === undefined) return words.UNREADABLE;

    return undefined;
  });

export function rememberProvenance(
  agent: Agent,
): Effect.Effect<MemoryProvenance, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turn = yield* turnUnderWay(agent);

    return {
      refusal: yield* refusalOf(agent, turn, MEMORY_PROVENANCE_REFUSAL),
      source: sourceOf(agent, turn),
    };
  });
}

export function forgetProvenance(
  agent: Agent,
): Effect.Effect<MemoryProvenance, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turn = yield* turnUnderWay(agent);

    return {
      refusal: yield* refusalOf(agent, turn, FORGET_PROVENANCE_REFUSAL),
      source: sourceOf(agent, turn),
    };
  });
}

const openerMember = (agent: Agent, openers: MessageListRead) =>
  Effect.gen(function* () {
    const opener = openers.ok ? openers.value[0] : undefined;

    if (opener === undefined) return undefined;

    const senders = yield* lineSendersOf(
      { userId: agent.userId, conversationId: agent.conversationId },
      [opener.id],
    );

    const sent = senders.get(opener.id);

    return sent?.kind === MESSAGE_SENDER.MEMBER ? sent.member?.userId : undefined;
  });

export function pinProvenance(
  agent: Agent,
): Effect.Effect<MemoryProvenance, StoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const turn = yield* turnUnderWay(agent);
    const source = sourceOf(agent, turn);

    if (turn === undefined) return { refusal: PIN_PROVENANCE_REFUSAL.NOT_MEMBER, source };
    const refusal = yield* refusalOf(agent, turn, PIN_PROVENANCE_REFUSAL);

    if (refusal !== undefined) return { refusal, source };
    const opener = yield* openerMember(agent, turn.openers);

    const member = opener !== undefined && (yield* isWorkspaceMember(opener, agent.organizationId));

    return { refusal: member ? undefined : PIN_PROVENANCE_REFUSAL.NOT_MEMBER, source };
  });
}

export function recallSource(agent: Agent): Effect.Effect<MemorySource, never, DatabaseServices> {
  return Effect.catch(
    Effect.map(turnUnderWay(agent), (turn) => sourceOf(agent, turn)),
    (failure) => Effect.as(logStoreFailure(failure), { agentId: agent.id, messageId: null }),
  );
}
