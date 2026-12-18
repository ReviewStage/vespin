import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { MENTION_KIND, slackUserMention } from "@repo/features/mention-link";
import { Effect, Option } from "effect";
import { writtenMention } from "../agents/written-mentions.js";
import type { SlackBotFailure, SlackTeammate } from "./slack-bot.js";

const SLACK_USER_MENTION = /<@([A-Z0-9]+)(?:\|[^>]*)?>/gu;

const SLACK_CHANNEL_MENTION = /<#[A-Z0-9]+\|([^>]+)>/gu;

const SLACK_BROADCAST = /<!(here|channel|everyone)(?:\|[^>]*)?>/gu;

const SLACK_USERGROUP = /<!subteam\^([A-Z0-9]+)(?:\|@?([^>]+))?>/gu;

const MARKDOWN_PUNCTUATION = /[\\`*_[\]()<>#~|!]/gu;

const SLACK_USER_ID = /^[UW][A-Z0-9]+$/u;

const NAMES_LOOKED_UP = 20;

export interface SlackNamedAgent {
  readonly agentId: string;
  readonly name: string;
}

export interface SlackMentionNaming {
  readonly workspace: string;
  readonly agents: ReadonlyMap<string, SlackNamedAgent>;
  readonly memberOf: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;
  readonly slackCard: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<SlackTeammate>, SlackBotFailure>;
  readonly usergroupHandles: Effect.Effect<ReadonlyMap<string, string>, SlackBotFailure>;
}

function cardOrNone(naming: SlackMentionNaming, slackUserId: string) {
  return naming.slackCard(slackUserId).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("a Slack mention keeps its id, since the person was not read", {
          failure: failure.message,
        }),
        Option.none<SlackTeammate>(),
      ),
    ),
  );
}

function handlesOrNone(naming: SlackMentionNaming) {
  return naming.usergroupHandles.pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning("a Slack user group keeps its id, since its handle was not read", {
          failure: failure.message,
        }),
        new Map<string, string>(),
      ),
    ),
  );
}

function oneLine(name: string): string {
  return name.replace(/\s+/gu, " ").trim();
}

function plainName(name: string): string {
  return oneLine(name).replace(MARKDOWN_PUNCTUATION, "\\$&");
}

const writtenPerson = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  slackUserId: string,
) {
  const agent = naming.agents.get(slackUserId);

  if (agent !== undefined) {
    const mention = { kind: MENTION_KIND.AGENT, agentId: agent.agentId } as const;

    return writtenMention(mention, agent.name, naming.workspace);
  }

  const member = yield* naming.memberOf(slackUserId);

  if (Option.isSome(member)) {
    const accountName = (yield* readAccountNames([member.value])).get(member.value);

    const name =
      accountName ??
      Option.match(yield* cardOrNone(naming, slackUserId), {
        onNone: () => "",
        onSome: (found) => found.name,
      });

    const mention = { kind: MENTION_KIND.PERSON, userId: member.value } as const;

    return writtenMention(mention, name === "" ? slackUserId : name, naming.workspace);
  }

  const named = Option.filter(
    Option.map(yield* cardOrNone(naming, slackUserId), (found) => ({
      ...found,
      name: oneLine(found.name),
    })),
    (found) => found.name !== "" && SLACK_USER_ID.test(slackUserId),
  );

  return Option.match(named, {
    onNone: () => `<@${slackUserId}>`,
    onSome: (found) =>
      writtenMention(slackUserMention(slackUserId, found.avatar), found.name, naming.workspace),
  });
});

export const slackTextsNamed = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  texts: readonly string[],
) {
  const ids = new Set(
    texts.flatMap((text) => [...text.matchAll(SLACK_USER_MENTION)].map(([, id]) => id ?? "")),
  );

  const people = new Map<string, string>();

  for (const id of [...ids].slice(0, NAMES_LOOKED_UP)) {
    people.set(id, yield* writtenPerson(naming, id));
  }

  const unlabeled = texts.some((text) =>
    [...text.matchAll(SLACK_USERGROUP)].some(([, , label]) => label === undefined),
  );

  const handles = unlabeled ? yield* handlesOrNone(naming) : new Map<string, string>();

  return texts.map((text) =>
    text
      .replace(SLACK_USER_MENTION, (mention, id: string) => people.get(id) ?? mention)
      .replace(SLACK_CHANNEL_MENTION, (_mention, name: string) => `#${plainName(name)}`)
      .replace(SLACK_BROADCAST, (_mention, broadcast: string) => `@${broadcast}`)
      .replace(
        SLACK_USERGROUP,
        (_mention, id: string, label: string | undefined) =>
          `@${plainName(label ?? handles.get(id) ?? id)}`,
      ),
  );
});
