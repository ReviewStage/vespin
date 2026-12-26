import { createHash } from "node:crypto";
import { integrationAutomationListens } from "@repo/database/models/automation-store";
import {
  slackTeamWorkspaces,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
import { isSlackManagerAppId } from "@repo/database/models/slack-manager-app-store";
import {
  INTEGRATION_TRIGGER_FILTER,
  SLACK_TRIGGER_EVENT,
  TRIGGER_PROVIDER,
} from "@repo/features/trigger-catalog";
import { causeKind } from "@repo/runtime/effect";
import { Clock, Effect, Exit, Option } from "effect";
import { cadenceOrUnavailable } from "../automations/automation-cadence.js";
import { queueIntegrationEvent } from "../triggers/trigger-queue.js";
import { boundedSummary, type NormalizedEvent } from "../triggers/trigger-source.js";
import {
  SlackBot,
  type SlackBotFailure,
  type SlackBotService,
  type SlackWorkspaceBot,
} from "./slack-bot.js";

const SLACK_MESSAGE = "message";

const POST_CHANNELS: ReadonlySet<string> = new Set(["channel", "group"]);

const POST_SUBTYPES: ReadonlySet<string> = new Set(["file_share", "bot_message"]);

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const TITLE_CHARS = 120;

const TEXT_CHARS = 3_000;

export interface SlackPostCallback {
  readonly team_id: string;
  readonly event_id: string;
  readonly api_app_id?: string;
  readonly authorizations?: readonly { readonly user_id?: string }[];
  readonly event: {
    readonly type: string;
    readonly channel: string;
    readonly ts: string;
    readonly user?: string;
    readonly text?: string;
    readonly thread_ts?: string;
    readonly channel_type?: string;
    readonly bot_id?: string;
    readonly app_id?: string;
    readonly subtype?: string;
    readonly username?: string;
  };
}

interface SlackPost {
  readonly teamId: string;
  readonly eventId: string;
  readonly channel: string;
  readonly ts: string;
  readonly user: string | undefined;
  readonly appName: string | undefined;
  readonly appId: string | undefined;
  readonly text: string;
}

function postOf(callback: SlackPostCallback): SlackPost | undefined {
  const { event } = callback;
  const botUserId = callback.authorizations?.[0]?.user_id;

  if (event.type !== SLACK_MESSAGE || event.thread_ts !== undefined) return undefined;

  if (event.channel_type === undefined || !POST_CHANNELS.has(event.channel_type)) return undefined;

  if (event.subtype !== undefined && !POST_SUBTYPES.has(event.subtype)) return undefined;

  if (event.bot_id !== undefined) {
    const ourApp = callback.api_app_id;

    if (ourApp === undefined || event.app_id === undefined || event.app_id === ourApp) {
      return undefined;
    }
  } else if (event.user === undefined || botUserId === undefined || event.user === botUserId) {
    return undefined;
  }

  const app = event.bot_id !== undefined;

  return {
    teamId: callback.team_id,
    eventId: callback.event_id,
    channel: event.channel,
    ts: event.ts,
    user: app ? undefined : event.user,
    appName: app ? event.username : undefined,
    appId: app ? event.app_id : undefined,
    text: event.text ?? "",
  };
}

function field(label: string, value: string | undefined): readonly string[] {
  return value === undefined || value.trim() === "" ? [] : [`${label}: ${value}`];
}

function clipped(words: string, limit: number): string {
  const characters = Array.from(GRAPHEMES.segment(words), ({ segment }) => segment);

  return characters.length <= limit ? words : `${characters.slice(0, limit - 1).join("")}…`;
}

function writerWords(post: SlackPost, name: string | undefined): string | undefined {
  if (name === undefined) return undefined;

  return post.user === undefined ? `${name} (an app)` : `${name} (${post.user})`;
}

function titleOf(text: string): string | undefined {
  const first = text.trim().split("\n", 1)[0]?.trim() ?? "";

  if (first === "") return undefined;

  return clipped(first, TITLE_CHARS);
}

function unreadLeftOut(what: string, read: Effect.Effect<Option.Option<string>, SlackBotFailure>) {
  return read.pipe(
    Effect.map(Option.getOrUndefined),
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.as(
        Effect.logWarning(`A Slack trigger's event leaves out ${what} it could not read`, {
          failure: failure.message,
        }),
        undefined,
      ),
    ),
  );
}

const postEvent = Effect.fnUntraced(function* (bot: SlackWorkspaceBot, post: SlackPost) {
  const name = yield* unreadLeftOut("the channel's name", bot.channelName(post.channel));

  const writer =
    post.user === undefined
      ? post.appName
      : yield* unreadLeftOut("the writer's name", bot.userName(post.user));

  const link = yield* bot.permalink(post.channel, post.ts);
  const title = titleOf(post.text);
  const channelWords = name === undefined ? post.channel : `#${name} (${post.channel})`;

  const text = clipped(post.text, TEXT_CHARS);

  const event: NormalizedEvent = {
    event: SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
    dedupeKey: createHash("sha256").update(post.eventId).digest("hex"),
    subject: {
      id: post.ts,
      ...(title === undefined ? undefined : { title }),
      ...(Option.isNone(link) ? undefined : { url: link.value }),
    },
    attributes: {
      [INTEGRATION_TRIGGER_FILTER.CHANNEL]:
        name === undefined ? [post.channel] : [post.channel, name, `#${name}`],
    },
    summary: boundedSummary([
      `Channel: ${channelWords}`,
      ...field("From", writerWords(post, writer)),
      `Message ts: ${post.ts}`,
      ...field("Link", Option.getOrUndefined(link)),
      ...(text === "" ? [] : ["Words:", text]),
    ]),
  };

  return event;
});

const fireInWorkspace = Effect.fnUntraced(function* (
  slack: SlackBotService,
  organizationId: string,
  post: SlackPost,
  firedAt: number,
) {
  const heard = yield* integrationAutomationListens(
    organizationId,
    TRIGGER_PROVIDER.SLACK,
    SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
  );

  if (!heard) return;
  const installation = yield* workspaceSlackInstallation(organizationId);

  if (Option.isNone(installation) || installation.value.teamId !== post.teamId) return;
  const bot = yield* slack.forWorkspace(organizationId);

  if (!bot.connected) return;
  const event = yield* postEvent(bot, post);

  yield* cadenceOrUnavailable(
    queueIntegrationEvent(TRIGGER_PROVIDER.SLACK, organizationId, event, firedAt),
  );
});

const firePost = Effect.fnUntraced(function* (post: SlackPost) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;

  if (post.appId !== undefined && (yield* isSlackManagerAppId(post.appId))) return;
  const firedAt = yield* Clock.currentTimeMillis;

  const fired = yield* Effect.forEach(yield* slackTeamWorkspaces(post.teamId), (organizationId) =>
    Effect.exit(
      fireInWorkspace(slack, organizationId, post, firedAt).pipe(
        Effect.tapCause((cause) =>
          Effect.logWarning("a Slack channel post fired no automation in a workspace", {
            failure: causeKind(cause),
          }),
        ),
      ),
    ),
  );

  const failed = fired.find(Exit.isFailure);

  if (failed !== undefined) return yield* Effect.failCause(failed.cause);
});

export function slackPostFiring(callback: SlackPostCallback) {
  const post = postOf(callback);

  return post === undefined ? undefined : firePost(post);
}
