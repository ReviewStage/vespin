import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readChosenIdHolder, readVisibleAgent } from "@repo/database/models/agent-store";
import {
  recordSlackMemberLookup,
  slackMemberByEmail,
} from "@repo/database/models/slack-installation-store";
import { Effect, Option } from "effect";
import { SlackBot, type SlackBotFailure, type SlackWorkspaceBot } from "./slack-bot.js";

export interface SlackPerson {
  readonly teamId: string;
  readonly slackUserId: string;
}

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

export const agentHears = Effect.fn("web/slackAgentHears")(function* (
  agentId: string,
  person: SlackPerson | undefined,
): Effect.fn.Return<boolean, StoreFailure, SlackBot | DatabaseServices> {
  const agent = yield* readChosenIdHolder(agentId);

  if (Option.isNone(agent)) return false;

  if (!agent.value.isPrivate) return true;

  if (person === undefined) return false;
  const { organizationId } = agent.value;
  const bot = yield* (yield* SlackBot).forAgent(agent.value);

  if (!bot.connected) return false;

  const member = yield* memberIn(bot, bot.userEmail(person.slackUserId), organizationId, person);

  if (Option.isNone(member)) return false;

  return Option.isSome(yield* readVisibleAgent(member.value, agentId));
});
