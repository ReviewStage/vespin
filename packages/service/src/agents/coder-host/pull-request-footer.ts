import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import {
  readAgentOriginsUngated,
  readOriginRunAutomation,
  type SubjectOrigin,
} from "@repo/database/models/origins";
import { slackThreadOfChatRoot } from "@repo/database/models/slack-installation-store";
import { readWorkspacePullRequestFooter } from "@repo/database/models/workspace-preference-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { escapePattern } from "@repo/features/text-escape";
import { Effect, Option, Predicate } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { SlackBot, type SlackBotFailure } from "../../slack/slack-bot.js";
import { workspaceStepOf } from "../written-mentions.js";

const MARK = PRODUCT_NAME.toLowerCase();

const FOOTER_MARK = {
  OPEN: `<!-- ${MARK}:started -->`,
  CLOSE: `<!-- /${MARK}:started -->`,
} as const;

const FOOTER_BOUNDS = { MAX_NAME_CHARS: 80, DEADLINE: "5 seconds" } as const;

const SEPARATOR = " · ";

const STANDING_FOOTER = new RegExp(
  `(?<=^|\\n)${escapePattern(FOOTER_MARK.OPEN)}\\n<sub>[^\\n]*</sub>\\n${escapePattern(FOOTER_MARK.CLOSE)}\\s*$`,
  "u",
);

const STARTED_LABEL = {
  SLACK: "Slack message",
  CHAT: `${PRODUCT_NAME} chat`,
  AUTOMATION: "automation",
} as const;

const MARKDOWN_SPECIAL = /[\\`*_[\]()<>#!|~@&]/gu;

interface StartedFrom {
  readonly label: string;
  readonly url: string;
}

interface FooterParts {
  readonly startedFrom: StartedFrom | undefined;
  readonly agentUrl: string;
  readonly requestedBy: string | undefined;
}

interface OriginReading {
  readonly startedFrom: StartedFrom | undefined;
  readonly requesterName: string | undefined;
}

type FooterEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices | SlackBot>;

const NOTHING_READ: OriginReading = { startedFrom: undefined, requesterName: undefined };

function plainText(text: string): string {
  return text
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, FOOTER_BOUNDS.MAX_NAME_CHARS)
    .replace(MARKDOWN_SPECIAL, (each) => `\\${each}`);
}

function askedPart({ startedFrom, requestedBy }: FooterParts): readonly string[] {
  if (requestedBy === undefined) {
    return startedFrom === undefined
      ? []
      : [`Started from [${plainText(startedFrom.label)}](${startedFrom.url})`];
  }

  return startedFrom === undefined
    ? [`Requested by ${requestedBy}`]
    : [`[Requested by ${requestedBy}](${startedFrom.url})`];
}

function footerLine(parts: FooterParts): string {
  const line = [...askedPart(parts), `[Agent in ${PRODUCT_NAME}](${parts.agentUrl})`];

  return [FOOTER_MARK.OPEN, `<sub>${line.join(SEPARATOR)}</sub>`, FOOTER_MARK.CLOSE].join("\n");
}

function slackLinkOrNone(link: Effect.Effect<Option.Option<string>, SlackBotFailure>) {
  return link.pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning(
          "A pull request's footer leaves out the Slack link it could not read",
          failure.message,
        ),
        Option.none<string>(),
      ),
    ),
  );
}

const slackOrigin = (
  workspaceId: string,
  channel: string,
  ts: string,
): FooterEffect<Option.Option<string>> =>
  Effect.gen(function* () {
    const slack = yield* SlackBot;
    const bot = yield* slack.forWorkspace(workspaceId);

    return yield* slackLinkOrNone(bot.permalink(channel, ts));
  });

const chatLineSlackLink = (readerId: string, managerId: string, root: string) =>
  Effect.gen(function* () {
    const thread = yield* slackThreadOfChatRoot(managerId, root);

    if (Option.isNone(thread)) return Option.none<string>();
    const manager = yield* readAgent(readerId, managerId);

    if (Option.isNone(manager)) return Option.none<string>();
    const slack = yield* SlackBot;
    const bot = yield* slack.forAgent(manager.value);

    return yield* slackLinkOrNone(bot.permalink(thread.value.channelId, thread.value.threadTs));
  });

const chatLineOf = (
  readers: readonly string[],
  source: { readonly managerId: string; readonly chatId: string },
) =>
  Effect.gen(function* () {
    for (const readerId of new Set(readers)) {
      const line = yield* readManagerChatMessage(readerId, source.managerId, source.chatId);

      if (Option.isSome(line)) return Option.some({ readerId, line: line.value });
    }

    return Option.none();
  });

const chatOrigin = (
  readers: readonly string[],
  step: string,
  source: { readonly managerId: string; readonly chatId: string },
): FooterEffect<OriginReading> =>
  Effect.gen(function* () {
    const found = yield* chatLineOf(readers, source);

    if (Option.isNone(found)) return NOTHING_READ;
    const { readerId, line } = found.value;
    const root = line.threadRoot ?? line.id;
    const slack = yield* chatLineSlackLink(readerId, source.managerId, root);

    const startedFrom = Option.match(slack, {
      onSome: (url): StartedFrom => ({ label: STARTED_LABEL.SLACK, url }),
      onNone: (): StartedFrom => ({
        label: STARTED_LABEL.CHAT,
        url: linkOf(
          { kind: LINK_DESTINATION.MESSAGE, agentId: source.managerId, messageId: source.chatId },
          step,
        ),
      }),
    });

    return { startedFrom, requesterName: line.authorName };
  });

const runOrigin = (step: string, runId: string): FooterEffect<OriginReading> =>
  Effect.map(readOriginRunAutomation(runId), (found) => ({
    startedFrom: Option.match(found, {
      onNone: () => undefined,
      onSome: (run): StartedFrom => ({
        label: `${run.name} ${STARTED_LABEL.AUTOMATION}`,
        url: linkOf(
          { kind: LINK_DESTINATION.AUTOMATION_RUN, automationId: run.automationId, runId },
          step,
        ),
      }),
    }),
    requesterName: undefined,
  }));

function readOrigin(
  callerId: string,
  step: string,
  first: SubjectOrigin | undefined,
): FooterEffect<OriginReading> {
  switch (first?.source.kind) {
    case undefined:
    case ORIGIN_KIND.INITIATIVE:
      return Effect.succeed(NOTHING_READ);
    case ORIGIN_KIND.SLACK_MESSAGE: {
      const { workspaceId, channel, ts } = first.source;

      return Effect.map(slackOrigin(workspaceId, channel, ts), (url) => ({
        startedFrom: Option.match(url, {
          onNone: () => undefined,
          onSome: (found): StartedFrom => ({ label: STARTED_LABEL.SLACK, url: found }),
        }),
        requesterName: undefined,
      }));
    }

    case ORIGIN_KIND.MEMBER_MESSAGE:
      return chatOrigin(
        first.requesterUserId === null ? [callerId] : [first.requesterUserId, callerId],
        step,
        first.source,
      );
    case ORIGIN_KIND.AUTOMATION_RUN:
      return runOrigin(step, first.source.runId);
  }
}

const requesterName = (agent: Agent, first: SubjectOrigin | undefined) =>
  Effect.gen(function* () {
    const requester = first === undefined ? agent.userId : first.requesterUserId;

    if (requester === null) return undefined;
    const names = yield* readAccountNames([requester]);

    const name = names.get(requester);

    return name === undefined || name.trim() === "" ? undefined : name;
  });

const footerOf = (userId: string, agent: Agent): FooterEffect<string | undefined> =>
  Effect.gen(function* () {
    if (!(yield* readWorkspacePullRequestFooter(agent.organizationId))) return undefined;

    const step = yield* workspaceStepOf(userId, agent.organizationId);

    const [first] = yield* readAgentOriginsUngated(agent.id);
    const read = yield* readOrigin(userId, step, first);
    const name = (yield* requesterName(agent, first)) ?? read.requesterName;
    const requestedBy = name === undefined || name.trim() === "" ? undefined : plainText(name);

    return footerLine({
      startedFrom: read.startedFrom,
      agentUrl: linkOf({ kind: LINK_DESTINATION.AGENT, agentId: agent.id }, step),
      requestedBy,
    });
  });

export const pullRequestFooter = (
  userId: string,
  agent: Agent,
): Effect.Effect<string | undefined, never, DatabaseServices | SlackBot> =>
  footerOf(userId, agent).pipe(
    Effect.timeout(FOOTER_BOUNDS.DEADLINE),
    Effect.tapError((failure) =>
      Predicate.isTagged(failure, "TimeoutError")
        ? Effect.logWarning("A pull request's footer was not read in time")
        : logStoreFailure(failure),
    ),
    Effect.orElseSucceed(() => undefined),
  );

export function withFooter(body: string, footer: string | undefined, maxChars: number): string {
  if (footer === undefined) return body;
  const kept = body.trimEnd();
  const footed = kept === "" ? footer : `${kept}\n\n${footer}`;

  return footed.length > maxChars ? body : footed;
}

function trailingFooter(body: string): RegExpExecArray | null {
  return STANDING_FOOTER.exec(body);
}

export function withoutFooter(body: string): string {
  const found = trailingFooter(body);

  return found === null ? body : body.slice(0, found.index).trimEnd();
}

export function beforeFooter(body: string, section: string): string | undefined {
  const found = trailingFooter(body);

  if (found === null) return undefined;
  const head = body.slice(0, found.index).trimEnd();
  const footer = found[0].trim();

  return head === "" ? `${section}\n\n${footer}` : `${head}\n\n${section}\n\n${footer}`;
}
