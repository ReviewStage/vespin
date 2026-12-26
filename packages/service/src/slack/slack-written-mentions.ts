import { isWorkspaceMember } from "@repo/database/models/workspace-store";
import {
  decodeMention,
  MENTION_KIND,
  type Mention,
  memberMentionOf,
  mentionLinksIn,
  mentionName,
} from "@repo/features/mention-link";
import { Effect, Option } from "effect";
import { type SlackWorkspaceBot, slackFailureWords } from "./slack-bot.js";

export const namedMember = Effect.fn("web/namedSlackMember")(function* (
  named: string,
  organizationId: string,
) {
  const mention = memberMentionOf(named);
  const userId = mention?.kind === MENTION_KIND.PERSON ? mention.userId : named;

  return (yield* isWorkspaceMember(userId, organizationId))
    ? Option.some(userId)
    : Option.none<string>();
});

const writtenInSlack = Effect.fnUntraced(function* (
  bot: Pick<SlackWorkspaceBot, "memberSlackId">,
  organizationId: string,
  found: Map<string, Option.Option<string>>,
  mention: Mention | undefined,
  label: string,
) {
  if (mention?.kind === MENTION_KIND.SLACK_USER) return `<@${mention.slackUserId}>`;

  if (mention?.kind === MENTION_KIND.SLACK_USERGROUP)
    return `<!subteam^${mention.slackUsergroupId}>`;

  if (mention?.kind !== MENTION_KIND.PERSON) return undefined;
  let slackId = found.get(mention.userId);

  if (slackId === undefined) {
    const member = yield* namedMember(mention.userId, organizationId);
    slackId = Option.isSome(member)
      ? yield* bot.memberSlackId(mention.userId).pipe(
          Effect.catch((failure) =>
            Effect.as(
              Effect.logWarning("A member's Slack id was not read, so they are named in words", {
                failure: slackFailureWords(failure),
              }),
              Option.none<string>(),
            ),
          ),
        )
      : Option.none<string>();
    found.set(mention.userId, slackId);
  }

  return Option.match(slackId, {
    onNone: () => mentionName(label),
    onSome: (id) => `<@${id}>`,
  });
});

export const withSlackMentions = Effect.fn("web/slackMentions")(function* (
  bot: Pick<SlackWorkspaceBot, "memberSlackId">,
  organizationId: string,
  text: string,
) {
  let out = "";
  let at = 0;
  const found = new Map<string, Option.Option<string>>();

  for (const link of mentionLinksIn(text)) {
    const mention = decodeMention(link.target, null);
    const written = yield* writtenInSlack(bot, organizationId, found, mention, link.label);

    if (written === undefined) continue;
    out += text.slice(at, link.start) + written;
    at = link.end;
  }

  return out + text.slice(at);
});
