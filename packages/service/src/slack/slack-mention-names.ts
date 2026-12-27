import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type SlackManagerOfBot,
  slackManagerOfBotUser,
} from "@repo/database/models/slack-manager-app-store";
import { readAccountName } from "@repo/database/models/workspace-store";
import {
  insideCode,
  MENTION_KIND,
  slackUsergroupMention,
  slackUserMention,
} from "@repo/features/mention-link";
import { agentName } from "@repo/features/model-label";
import { Effect, Option } from "effect";
import { workspaceStepOf, writtenMention } from "../agents/written-mentions.js";
import type { SlackTeammate, SlackWorkspaceBot } from "./slack-bot.js";
import { memberIn } from "./slack-member.js";

const SLACK_USER_MENTION = /<@([A-Z0-9]+)(?:\|[^>]*)?>/gu;

const SLACK_CHANNEL_MENTION = /<#[A-Z0-9]+\|([^>]+)>/gu;

const SLACK_BROADCAST = /<!(here|channel|everyone)(?:\|[^>]*)?>/gu;

const SLACK_USERGROUP = /<!subteam\^([A-Z0-9]+)(?:\|@?([^>]+))?>/gu;

const MARKDOWN_PUNCTUATION = /[\\`*_[\]()<>#~|!]/gu;

const SLACK_USER_ID = /^[UW][A-Z0-9]+$/u;

const NAMES_LOOKED_UP = 20;

export interface SlackMentionNaming {
  readonly workspace: string;
  readonly managerOf: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<SlackManagerOfBot>, StoreFailure, DatabaseServices>;
  readonly memberOf: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;
  readonly slackCard: SlackWorkspaceBot["userCard"];
  readonly usergroupHandles: SlackWorkspaceBot["usergroupHandles"];
}

export const slackMentionNaming = Effect.fnUntraced(function* (
  bot: SlackWorkspaceBot,
  organizationId: string,
  userId: string,
  teamId: string | undefined,
) {
  const db = yield* memberDb(userId);

  const naming: SlackMentionNaming = {
    workspace: yield* workspaceStepOf(userId, organizationId),
    managerOf: (slackUserId) => slackManagerOfBotUser(db, organizationId, slackUserId),
    memberOf: (slackUserId) =>
      teamId === undefined
        ? Effect.succeedNone
        : memberIn(bot, bot.userEmail(slackUserId), organizationId, { teamId, slackUserId }),
    slackCard: bot.userCard,
    usergroupHandles: bot.usergroupHandles,
  };

  return naming;
});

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
  const manager = yield* naming.managerOf(slackUserId);

  if (Option.isSome(manager)) {
    const mention = { kind: MENTION_KIND.AGENT, agentId: manager.value.agentId } as const;

    return writtenMention(mention, agentName(manager.value), naming.workspace);
  }

  const member = yield* naming.memberOf(slackUserId);

  if (Option.isSome(member)) {
    const accountName = yield* readAccountName(member.value);

    const name =
      accountName ??
      Option.match(yield* cardOrNone(naming, slackUserId), {
        onNone: () => "",
        onSome: (found) => found.name,
      });

    const mention = { kind: MENTION_KIND.PERSON, userId: member.value } as const;

    return writtenMention(mention, name === "" ? slackUserId : name, naming.workspace);
  }

  return yield* writtenSlackUser(naming, slackUserId);
});

function unnamedSlackUser(workspace: string, slackUserId: string): string {
  return SLACK_USER_ID.test(slackUserId)
    ? writtenMention(slackUserMention(slackUserId, undefined), slackUserId, workspace)
    : `@${slackUserId}`;
}

const writtenSlackUser = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  slackUserId: string,
) {
  const named = Option.filter(
    Option.map(yield* cardOrNone(naming, slackUserId), (found) => ({
      ...found,
      name: oneLine(found.name),
    })),
    (found) => found.name !== "" && SLACK_USER_ID.test(slackUserId),
  );

  return Option.match(named, {
    onNone: () => unnamedSlackUser(naming.workspace, slackUserId),
    onSome: (found) =>
      writtenMention(slackUserMention(slackUserId, found.avatar), found.name, naming.workspace),
  });
});

const writtenPeople = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  ids: ReadonlySet<string>,
) {
  const people = new Map<string, string>();

  for (const id of [...ids].slice(0, NAMES_LOOKED_UP)) {
    people.set(id, yield* writtenPerson(naming, id));
  }

  return people;
});

function outsideCode(text: string, pattern: RegExp) {
  return [...text.matchAll(pattern)].filter((match) => !insideCode(text, match.index));
}

const usergroupsNamed = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  texts: readonly string[],
) {
  const unlabeled = texts.some((text) =>
    outsideCode(text, SLACK_USERGROUP).some(([, , label]) => label === undefined),
  );

  const handles = unlabeled ? yield* handlesOrNone(naming) : new Map<string, string>();

  return texts.map((text) =>
    text.replace(SLACK_USERGROUP, (mention, id: string, label: string | undefined, at: number) =>
      insideCode(text, at)
        ? mention
        : writtenMention(
            slackUsergroupMention(id),
            oneLine(label ?? handles.get(id) ?? id),
            naming.workspace,
          ),
    ),
  );
});

function peopleNamed(
  workspace: string,
  people: ReadonlyMap<string, string>,
  texts: readonly string[],
) {
  return texts.map((text) =>
    text.replace(SLACK_USER_MENTION, (mention, id: string, at: number) =>
      insideCode(text, at) ? mention : (people.get(id) ?? unnamedSlackUser(workspace, id)),
    ),
  );
}

const slackWordsNamed = Effect.fnUntraced(function* (naming: SlackMentionNaming, markdown: string) {
  const ids = new Set(outsideCode(markdown, SLACK_USER_MENTION).map(([, id]) => id ?? ""));
  const people = yield* writtenPeople(naming, ids);

  const [named = markdown] = yield* usergroupsNamed(naming, [markdown]);
  const [written = named] = peopleNamed(naming.workspace, people, [named]);

  return written;
});

export function slackMentionsNamed<E, R>(
  naming: Effect.Effect<SlackMentionNaming, E, R>,
  markdown: string,
): Effect.Effect<string, E | StoreFailure, R | DatabaseServices> {
  if (
    outsideCode(markdown, SLACK_USERGROUP).length === 0 &&
    outsideCode(markdown, SLACK_USER_MENTION).length === 0
  )
    return Effect.succeed(markdown);

  return Effect.flatMap(naming, (found) => slackWordsNamed(found, markdown));
}

export const slackTextsNamed = Effect.fnUntraced(function* (
  naming: SlackMentionNaming,
  texts: readonly string[],
) {
  const ids = new Set(
    texts.flatMap((text) => [...text.matchAll(SLACK_USER_MENTION)].map(([, id]) => id ?? "")),
  );

  const people = yield* writtenPeople(naming, ids);

  const groups = yield* usergroupsNamed(naming, texts);

  return peopleNamed(naming.workspace, people, groups).map((text) =>
    text
      .replace(SLACK_CHANNEL_MENTION, (_mention, name: string) => `#${plainName(name)}`)
      .replace(SLACK_BROADCAST, (_mention, broadcast: string) => `@${broadcast}`),
  );
});
