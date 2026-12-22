import {
  recordSlackMemberLookup,
  slackMemberByEmail,
} from "@repo/database/models/slack-installation-store";
import { Effect, Option } from "effect";
import type { SlackBotFailure, SlackWorkspaceBot } from "./slack-bot.js";

export const memberIn = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  email: Effect.Effect<Option.Option<string>, SlackBotFailure>,
  organizationId: string,
  addressed: { readonly teamId: string; readonly slackUserId: string },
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
