import type { DatabaseServices } from "@repo/database/core/query";
import {
  currentInboxRanking,
  type InboxRankStanding,
  type InboxRankToKeep,
  keepInboxRanking,
} from "@repo/database/models/inbox-rankings";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  INBOX_PRIORITY_BOUNDS,
  INBOX_PRIORITY_TIER,
  type InboxReadAsk,
} from "@repo/features/inbox-wire";
import { filledText } from "@repo/features/text-schema";
import { isChiefOfStaff } from "@repo/features/workspace-managers-model";
import type { WireRecord } from "@repo/wire";
import { describeWire } from "@repo/wire/effect";
import { Clock, Effect, Option, Result, Schema } from "effect";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, wireUuidSchema } from "../../core.js";
import { memberOpenAsks, type OpenAskRow } from "../../inbox/inbox-store.js";
import {
  type AgentReadCall,
  agentToolRejected,
  callerAgent,
  orStoreRefusal,
} from "../agent-tools.js";

const RANK_INBOX_BOUNDS = {
  MAX_ITEMS: 200,
} as const;

const MINUTE_MILLIS = 60_000;

const RANK_REFUSAL = {
  NOT_CHIEF: "Not run: only a member's Chief of Staff ranks that member's Inbox.",
  UNREADABLE_LIST: `Not listed: ${AGENT_TOOL.LIST_OPEN_ASKS} takes no input.`,
  UNREADABLE_RANK:
    "Not ranked: pass items, each an itemId, a tier of now, next, or later, a reason, " +
    `and optionally why and bundle, at most ${RANK_INBOX_BOUNDS.MAX_ITEMS} items.`,
  NONE_KEPT: `Not ranked: none of the items is open in your member's Inbox in this workspace; read them again with ${AGENT_TOOL.LIST_OPEN_ASKS}.`,
} as const;

const DROPPED = {
  NOT_OPEN: "not open in your member's Inbox in this workspace",
  REPEATED: "ranked twice; its first place is kept",
} as const;

const LIST_OPEN_ASKS_INPUT = Schema.Struct({});

const RANKED_ITEM = Schema.Struct({
  itemId: describeWire(
    wireUuidSchema,
    `The Inbox item's id, as ${AGENT_TOOL.LIST_OPEN_ASKS} answered it.`,
  ),
  tier: describeWire(
    Schema.Literals(Object.values(INBOX_PRIORITY_TIER)),
    "now: the member should act on it first. next: after those. later: it can wait.",
  ),
  reason: describeWire(
    filledText(INBOX_PRIORITY_BOUNDS.MAX_REASON_CHARS),
    "Why it sits where it does, in a few words the member reads on the item, such as Unblocks release.",
  ),
  why: Schema.optionalKey(
    describeWire(
      filledText(INBOX_PRIORITY_BOUNDS.MAX_WHY_CHARS),
      "One sentence on why now, shown when the member opens the item.",
    ),
  ),
  bundle: Schema.optionalKey(
    describeWire(
      filledText(INBOX_PRIORITY_BOUNDS.MAX_BUNDLE_CHARS),
      "A short key shared by items the member can settle together, such as release-approvals; items with the same key draw as one card.",
    ),
  ),
});

const RANK_INBOX_INPUT = Schema.Struct({
  items: describeWire(
    Schema.Array(RANKED_ITEM).check(Schema.isMaxLength(RANK_INBOX_BOUNDS.MAX_ITEMS)),
    "The whole ranking, most pressing first: array order is the rank.",
  ),
});

type RankInboxInput = typeof RANK_INBOX_INPUT.Type;

export const LIST_OPEN_ASKS_TOOL = {
  name: AGENT_TOOL.LIST_OPEN_ASKS,
  description:
    "List your member's open Inbox items in this workspace, oldest first, to rank them: " +
    "each with its itemId, title, task, the agent that asked, when it was posted and how many minutes ago, " +
    "the open ask's options, steps, or fields, whom it waits on where that is someone else, " +
    "the tasks its task blocks, the asking agent's pull requests, and where your current ranking placed it.",
  inputSchema: LIST_OPEN_ASKS_INPUT,
} as const;

export const RANK_INBOX_TOOL = {
  name: AGENT_TOOL.RANK_INBOX,
  description:
    "Rank your member's open Inbox items in this workspace, which orders their Inbox. " +
    `Pass the whole ranking at once, most pressing first, from what ${AGENT_TOOL.LIST_OPEN_ASKS} answered; it replaces your last one. ` +
    "An item you leave out shows as not ranked yet. " +
    "It answers which items it dropped, as not open or ranked twice, and which open items you left out.",
  inputSchema: RANK_INBOX_INPUT,
} as const;

const readList = Schema.decodeUnknownResult(LIST_OPEN_ASKS_INPUT);

const readRank = Schema.decodeUnknownResult(RANK_INBOX_INPUT);

function askWords(ask: InboxReadAsk): WireRecord {
  if ("options" in ask) {
    return {
      type: ask.type,
      options: ask.options.map((option) => option.label),
      ...(ask.multiple === true ? { multiple: true } : undefined),
    };
  }

  if ("steps" in ask) return { type: ask.type, steps: ask.steps };

  if ("fields" in ask && ask.fields !== undefined) {
    return { type: ask.type, fields: ask.fields.map((field) => field.label) };
  }

  if ("card" in ask) return { type: ask.type, title: ask.title };

  return { type: ask.type };
}

function openAskLine(
  row: OpenAskRow,
  memberId: string,
  now: number,
  rank: InboxRankStanding | undefined,
): WireRecord {
  const { ask, pullRequests, blocks } = row;

  return {
    itemId: row.id,
    title: row.title,
    ...(row.taskId === null
      ? undefined
      : { task: { taskId: row.taskId, name: row.taskName ?? "" } }),
    agent: { agentId: row.agentId, name: row.agentName },
    postedAt: row.postedAt.toISOString(),
    minutesOpen: Math.max(0, Math.floor((now - row.postedAt.getTime()) / MINUTE_MILLIS)),
    ...(ask === null ? undefined : { ask: askWords(ask) }),
    ...(row.waitsOn === memberId
      ? undefined
      : { waitsOn: { userId: row.waitsOn, name: row.waitsOnName ?? "a former member" } }),
    ...(blocks.length === 0 ? undefined : { blocks }),
    ...(pullRequests.length === 0
      ? undefined
      : {
          pullRequests: pullRequests.map(({ title, ...pullRequest }) => ({
            ...pullRequest,
            ...(title === null ? undefined : { title }),
          })),
        }),
    ...(rank === undefined
      ? undefined
      : { ranked: { position: rank.position, tier: rank.tier, reason: rank.reason } }),
  };
}

interface ChiefOfStaff {
  readonly memberId: string;
  readonly agentId: string;
  readonly workspaceId: string;
}

function chiefOf(call: AgentReadCall): ChiefOfStaff | undefined {
  const agent = callerAgent(call.caller);

  if (agent === undefined || !isChiefOfStaff(agent)) return undefined;

  return { memberId: agent.userId, agentId: agent.id, workspaceId: agent.organizationId };
}

export function runListOpenAsks(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const chief = chiefOf(call);

  if (chief === undefined) return Effect.succeed(agentToolRejected(RANK_REFUSAL.NOT_CHIEF));

  if (Result.isFailure(readList(input ?? {}))) {
    return Effect.succeed(agentToolRejected(RANK_REFUSAL.UNREADABLE_LIST));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const [rows, ranking, now] = yield* Effect.all([
        memberOpenAsks(chief.memberId, chief.workspaceId),
        currentInboxRanking(chief.memberId, chief.agentId),
        Clock.currentTimeMillis,
      ]);

      const ranks = new Map(
        Option.match(ranking, {
          onNone: () => [],
          onSome: (standing) => standing.ranks.map((rank) => [rank.itemId, rank] as const),
        }),
      );

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        ...Option.match(ranking, {
          onNone: () => undefined,
          onSome: (standing) => ({ rankedAt: standing.rankedAt.toISOString() }),
        }),
        items: rows.map((row) => openAskLine(row, chief.memberId, now, ranks.get(row.id))),
      };
    }),
  );
}

interface Sorted {
  readonly kept: readonly InboxRankToKeep[];
  readonly dropped: readonly { readonly itemId: string; readonly why: string }[];
}

function sortedRanks(asked: RankInboxInput, open: ReadonlySet<string>): Sorted {
  const seen = new Set<string>();
  const kept: InboxRankToKeep[] = [];
  const dropped: { itemId: string; why: string }[] = [];

  for (const item of asked.items) {
    if (seen.has(item.itemId)) {
      dropped.push({ itemId: item.itemId, why: DROPPED.REPEATED });
    } else if (!open.has(item.itemId)) {
      seen.add(item.itemId);
      dropped.push({ itemId: item.itemId, why: DROPPED.NOT_OPEN });
    } else {
      seen.add(item.itemId);
      kept.push(item);
    }
  }

  return { kept, dropped };
}

export function runRankInbox(
  call: AgentReadCall,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  const chief = chiefOf(call);

  if (chief === undefined) return Effect.succeed(agentToolRejected(RANK_REFUSAL.NOT_CHIEF));
  const asked = readRank(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(agentToolRejected(RANK_REFUSAL.UNREADABLE_RANK));
  }

  return orStoreRefusal(
    Effect.gen(function* () {
      const rows = yield* memberOpenAsks(chief.memberId, chief.workspaceId);
      const open = new Set(rows.map((row) => row.id));
      const { kept, dropped } = sortedRanks(asked.success, open);

      if (kept.length === 0 && asked.success.items.length > 0) {
        return { ...agentToolRejected(RANK_REFUSAL.NONE_KEPT), dropped };
      }

      const ranking = yield* keepInboxRanking(chief.memberId, chief.agentId, kept);
      const ranked = new Set(kept.map((rank) => rank.itemId));
      const unranked = rows.flatMap((row) => (ranked.has(row.id) ? [] : [row.id]));

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        rankingId: ranking.rankingId,
        ranked: kept.length,
        ...(dropped.length === 0 ? undefined : { dropped }),
        ...(unranked.length === 0 ? undefined : { unranked }),
      };
    }),
  );
}
