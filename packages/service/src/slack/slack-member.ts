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
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { SlackBot, type SlackBotFailure, type SlackWorkspaceBot } from "./slack-bot.js";

export interface SlackPerson {
  readonly teamId: string;
  readonly slackUserId: string;
}

const findReachedAgent = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, agentId: Schema.String }),
  Result: Schema.Struct({ id: Schema.String }),
  execute: ({ db, agentId }) => db.selectAgents({ id: agentTable.id }, eq(agentTable.id, agentId)),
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

export const memberOpening = Effect.fn("web/slackMemberOpening")(function* (
  agentId: string,
  person: SlackPerson | undefined,
): Effect.fn.Return<Option.Option<string>, StoreFailure, SlackBot | DatabaseServices> {
  const agent = yield* readChosenIdHolder(agentId);

  if (Option.isNone(agent) || person === undefined) return Option.none();
  const { organizationId } = agent.value;
  const bot = yield* (yield* SlackBot).forAgent(agent.value);

  if (!bot.connected) return Option.none();

  const member = yield* memberIn(bot, bot.userEmail(person.slackUserId), organizationId, person);

  if (Option.isNone(member)) return member;

  const db = yield* memberDb(member.value);
  const opened = yield* findReachedAgent({ db, agentId });

  return Option.isSome(opened) ? member : Option.none();
});

export const agentHears = Effect.fn("web/slackAgentHears")(function* (
  agentId: string,
  person: SlackPerson,
): Effect.fn.Return<boolean, StoreFailure, SlackBot | DatabaseServices> {
  const agent = yield* readChosenIdHolder(agentId);

  if (Option.isNone(agent)) return false;

  return !agent.value.isPrivate || Option.isSome(yield* memberOpening(agentId, person));
});
