import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { readManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import {
  readAgentOriginsUngated,
  readOriginRunAutomation,
  type SubjectOrigin,
} from "@repo/database/models/origins";
import { slackThreadOfChatRoot } from "@repo/database/models/slack-installation-store";
import { readAccountNames } from "@repo/database/models/workspace-store";
import { ORIGIN_KIND } from "@repo/database/origin-vocabulary";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { Effect, Option } from "effect";
import { logStoreFailure } from "../../http/store-failure.js";
import { SlackBot } from "../../slack/slack-bot.js";
import { workspaceStepOf } from "../written-mentions.js";

const MARK = PRODUCT_NAME.toLowerCase();

export const FOOTER_MARK = {
  OPEN: `<!-- ${MARK}:started -->`,
  CLOSE: `<!-- /${MARK}:started -->`,
} as const;

const FOOTER_BOUNDS = { MAX_NAME_CHARS: 80 } as const;

const SEPARATOR = " · ";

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

function footerLine(parts: FooterParts): string {
  const started =
    parts.startedFrom === undefined
      ? []
      : [`Started from [${plainText(parts.startedFrom.label)}](${parts.startedFrom.url})`];

  const requested = parts.requestedBy === undefined ? [] : [`Requested by ${parts.requestedBy}`];
  const line = [...started, `[Agent in ${PRODUCT_NAME}](${parts.agentUrl})`, ...requested];

  return [FOOTER_MARK.OPEN, `<sub>${line.join(SEPARATOR)}</sub>`, FOOTER_MARK.CLOSE].join("\n");
}

const slackOrigin = (
  workspaceId: string,
  channel: string,
  ts: string,
): FooterEffect<Option.Option<string>> =>
  Effect.gen(function* () {
    const slack = yield* SlackBot;
    const bot = yield* slack.forWorkspace(workspaceId);

    return yield* bot.permalink(channel, ts);
  });

const chatLineSlackLink = (userId: string, managerId: string, root: string) =>
  Effect.gen(function* () {
    const thread = yield* slackThreadOfChatRoot(managerId, root);

    if (Option.isNone(thread)) return Option.none<string>();
    const manager = yield* readAgent(userId, managerId);

    if (Option.isNone(manager)) return Option.none<string>();
    const slack = yield* SlackBot;
    const bot = yield* slack.forAgent(manager.value);

    return yield* bot.permalink(thread.value.channelId, thread.value.threadTs);
  });

const chatOrigin = (
  userId: string,
  step: string,
  source: { readonly managerId: string; readonly chatId: string },
): FooterEffect<OriginReading> =>
  Effect.gen(function* () {
    const line = yield* readManagerChatMessage(userId, source.managerId, source.chatId);

    const root = Option.match(line, {
      onNone: () => source.chatId,
      onSome: (read) => read.threadRoot ?? read.id,
    });

    const slack = yield* chatLineSlackLink(userId, source.managerId, root);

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

    return { startedFrom, requesterName: Option.getOrUndefined(line)?.authorName };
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
  userId: string,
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
      return chatOrigin(userId, step, first.source);
    case ORIGIN_KIND.AUTOMATION_RUN:
      return runOrigin(step, first.source.runId);
  }
}

const requesterName = (agent: Agent, first: SubjectOrigin | undefined) =>
  Effect.gen(function* () {
    const requester = first?.requesterUserId ?? agent.userId;
    const names = yield* readAccountNames([requester]);

    return names.get(requester);
  });

const footerOf = (userId: string, agent: Agent): FooterEffect<string> =>
  Effect.gen(function* () {
    const step = yield* workspaceStepOf(userId, agent.organizationId);
    const [first] = yield* readAgentOriginsUngated(agent.id);
    const read = yield* readOrigin(userId, step, first);
    const name = read.requesterName ?? (yield* requesterName(agent, first));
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
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => undefined),
  );

export function withFooter(body: string, footer: string | undefined, maxChars: number): string {
  if (footer === undefined) return body;
  const kept = body.trimEnd();
  const footed = kept === "" ? footer : `${kept}\n\n${footer}`;

  return footed.length > maxChars ? body : footed;
}

export function beforeFooter(body: string, section: string): string | undefined {
  const at = body.lastIndexOf(`\n${FOOTER_MARK.OPEN}\n`);

  if (at === -1 && !body.startsWith(`${FOOTER_MARK.OPEN}\n`)) return undefined;
  const head = body.slice(0, Math.max(at, 0)).trimEnd();
  const footer = body.slice(Math.max(at + 1, 0));

  return head === "" ? `${section}\n\n${footer}` : `${head}\n\n${section}\n\n${footer}`;
}
