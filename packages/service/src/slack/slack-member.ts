import { MemberDatabaseSchema } from "@repo/database/core/member-database";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readChosenIdHolder } from "@repo/database/models/agent-store";
import {
  recordSlackMemberLookup,
  slackMemberByEmail,
} from "@repo/database/models/slack-installation-store";
import { agentTable } from "@repo/database/schemas/agent";
import { eq } from "drizzle-orm";
import { Effect, Option, Result, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { SlackBot, type SlackBotFailure, type SlackWorkspaceBot } from "./slack-bot.js";
import { slackThreadBot } from "./slack-thread-bot.js";

export interface SlackPerson {
  readonly teamId: string;
  readonly slackUserId: string;
}

const findReachedAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentId }) => db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
});

export const memberOpensAgent = Effect.fnUntraced(function* (userId: string, agentId: string) {
  return Option.isSome(yield* findReachedAgent({ db: yield* memberDb(userId), agentId }));
});

export const memberIn = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  email: Effect.Effect<Option.Option<string>, SlackBotFailure>,
  organizationId: string,
  addressed: SlackPerson,
) {
  const kept = yield* bot.memberOf(addressed.teamId, addressed.slackUserId);

  if (Option.isSome(kept)) return kept;

  const held = yield* email.pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("a Slack person's email was not read, so no member is matched by it", {
          failure: failure.message,
        }),
        Option.none<string>(),
      ),
    ),
  );

  if (Option.isNone(held)) return Option.none<string>();
  const found = yield* slackMemberByEmail(organizationId, held.value);

  if (Option.isSome(found)) {
    yield* recordSlackMemberLookup(organizationId, found.value, addressed.slackUserId);
  }

  return found;
});

export const HEARING = {
  HEARD: "heard",
  NOT_SHARED: "not_shared",
  NO_MEMBER: "no_member",
  UNREAD: "unread",
  CLOSED: "closed",
} as const;

export type Hearing = (typeof HEARING)[keyof typeof HEARING];

export const agentHearing = Effect.fn("web/slackAgentHearing")(function* (
  agentId: string,
  person: SlackPerson | undefined,
): Effect.fn.Return<Hearing, StoreFailure, SlackBot | DatabaseServices> {
  const agent = yield* readChosenIdHolder(agentId);

  if (Option.isNone(agent)) return HEARING.CLOSED;

  if (!agent.value.isPrivate) return HEARING.HEARD;

  if (person === undefined) return HEARING.CLOSED;
  const { organizationId } = agent.value;
  const { bot } = yield* slackThreadBot(yield* SlackBot, agent.value, undefined);

  if (!bot.connected) return HEARING.CLOSED;

  const email = yield* Effect.cached(bot.userEmail(person.slackUserId));
  const member = yield* memberIn(bot, email, organizationId, person);

  if (Option.isNone(member)) {
    return Result.isFailure(yield* Effect.result(email)) ? HEARING.UNREAD : HEARING.NO_MEMBER;
  }

  return (yield* memberOpensAgent(member.value, agentId)) ? HEARING.HEARD : HEARING.NOT_SHARED;
});

export function agentHears(agentId: string, person: SlackPerson) {
  return Effect.map(agentHearing(agentId, person), (hearing) => hearing === HEARING.HEARD);
}
