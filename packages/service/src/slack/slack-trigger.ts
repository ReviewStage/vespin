/**
 * slack-trigger.ts -- a new top-level message in a channel our Slack bot is in, read as the trigger catalog's `message-posted` and queued as the runs of each connected workspace's automations listening for it.
 *
 * Our Slack route hands every event callback here beside the bot's own
 * reading of it (`slack-agent-starts.ts`): a `message` at the top level of
 * a public or private channel, written by a person or by another app (a
 * survey's or a form's post among them), is a post. A thread's reply, an
 * edit, a join, and every other subtype but a file share and another app's
 * post are not, and nor is a message our own app wrote, so an automation's
 * agent posting in its channel never fires it again. A mention of the bot
 * in a post is a post too, beside the agent the mention starts.
 *
 * Every workspace connected to the event's team with its bot's token is
 * asked whether an enabled automation listens for a post, and only one
 * that has is read further, on its own token: the channel's name, which a
 * channel filter matches beside its id, the writer's name, and the
 * message's link. The run is keyed by Slack's event id, the same on
 * Slack's retry, so a retry queues nothing again. Its summary names the
 * channel, the writer, the message's `ts`, its link, and its words as the
 * event carried them; the run's prompt tells the agent to read the whole
 * message with `read_slack` and answer under it with `send_slack_message`
 * (`automation-runs.ts`), and the bot itself says nothing, as agent-driven
 * Slack has it. Slack's words reach the run's
 * agent alone, its prompt, transcript, and traces; a log line names a
 * failure by its kind.
 */

import { createHash } from "node:crypto";
import { slackTeamWorkspaces } from "@repo/database/models/slack-installation-store";
import {
  INTEGRATION_TRIGGER_FILTER,
  SLACK_TRIGGER_EVENT,
  TRIGGER_PROVIDER,
} from "@repo/features/trigger-catalog";
import { causeKind } from "@repo/runtime/effect";
import { Clock, Effect, Option } from "effect";
import { cadenceOrUnavailable } from "../automations/automation-cadence.js";
import { afterResponse } from "../http/after-response.js";
import { integrationEventHeard, queueIntegrationEvent } from "../triggers/trigger-queue.js";
import { boundedSummary, type NormalizedEvent } from "../triggers/trigger-source.js";
import { SlackBot, type SlackWorkspaceBot } from "./slack-bot.js";

/** The event type a channel's message arrives as. */
const SLACK_MESSAGE = "message";

/** The conversation types a post is heard in: a public channel and a private one. */
const POST_CHANNELS: ReadonlySet<string> = new Set(["channel", "group"]);

/** The subtypes a post may carry: a message sharing files, and an app's post through an incoming webhook; none is a person's or an app's plain message. */
const POST_SUBTYPES: ReadonlySet<string> = new Set(["file_share", "bot_message"]);

/** The longest a run's title spells of the message's first line. */
const TITLE_CHARS = 120;

/** The longest the message's words spell in a summary, which `read_slack` reads whole. */
const TEXT_CHARS = 3_000;

/** An event callback as far as a post is read from it. */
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

/** A new top-level message in a channel, as a trigger reads it. */
interface SlackPost {
  readonly teamId: string;
  readonly eventId: string;
  readonly channel: string;
  readonly ts: string;
  /** The person who wrote it; none for an app's post. */
  readonly user: string | undefined;
  /** The name an app's post goes by, where Slack names one. */
  readonly appName: string | undefined;
  readonly text: string;
}

/** The callback as a new top-level post in a channel, or nothing for any other event. */
function postOf(callback: SlackPostCallback): SlackPost | undefined {
  const { event } = callback;
  const botUserId = callback.authorizations?.[0]?.user_id;

  if (event.type !== SLACK_MESSAGE || event.thread_ts !== undefined) return undefined;

  if (event.channel_type === undefined || !POST_CHANNELS.has(event.channel_type)) return undefined;

  if (event.subtype !== undefined && !POST_SUBTYPES.has(event.subtype)) return undefined;

  // Note that our own app's message is never a post, because an automation's agent posting in its channel would fire it again.
  const ours =
    (botUserId !== undefined && event.user === botUserId) ||
    (callback.api_app_id !== undefined && event.app_id === callback.api_app_id);

  if (ours) return undefined;
  const app = event.bot_id !== undefined;

  if (!app && event.user === undefined) return undefined;

  return {
    teamId: callback.team_id,
    eventId: callback.event_id,
    channel: event.channel,
    ts: event.ts,
    user: app ? undefined : event.user,
    appName: app ? event.username : undefined,
    text: event.text ?? "",
  };
}

/** One summary line where its value is present. */
function field(label: string, value: string | undefined): readonly string[] {
  return value === undefined || value.trim() === "" ? [] : [`${label}: ${value}`];
}

/** Who wrote the post as its summary names them: a person by their name and Slack id, an app by its name; none where no name was read. */
function writerWords(post: SlackPost, name: string | undefined): string | undefined {
  if (name === undefined) return undefined;

  return post.user === undefined ? `${name} (an app)` : `${name} (${post.user})`;
}

/** The message's first line, bounded, which the run's history names it by; none where it has no words. */
function titleOf(text: string): string | undefined {
  const first = text.trim().split("\n", 1)[0]?.trim() ?? "";

  if (first === "") return undefined;

  return first.length <= TITLE_CHARS ? first : `${first.slice(0, TITLE_CHARS - 1)}…`;
}

/** The post as the catalog's `message-posted`, read further on the workspace's own bot. */
const postEvent = Effect.fnUntraced(function* (bot: SlackWorkspaceBot, post: SlackPost) {
  const name = Option.getOrUndefined(yield* bot.channelName(post.channel));

  const writer =
    post.user === undefined ? post.appName : Option.getOrUndefined(yield* bot.userName(post.user));

  const link = Option.getOrUndefined(yield* bot.permalink(post.channel, post.ts));
  const title = titleOf(post.text);
  const channelWords = name === undefined ? post.channel : `#${name} (${post.channel})`;

  const text =
    post.text.length <= TEXT_CHARS ? post.text : `${post.text.slice(0, TEXT_CHARS - 1)}…`;

  const event: NormalizedEvent = {
    event: SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
    // Note that the key is Slack's event id, the same on its retry, as its SHA-256 so a key of any length fits.
    dedupeKey: createHash("sha256").update(post.eventId).digest("hex"),
    subject: {
      id: post.ts,
      ...(title === undefined ? undefined : { title }),
      ...(link === undefined ? undefined : { url: link }),
    },
    attributes: {
      [INTEGRATION_TRIGGER_FILTER.CHANNEL]:
        name === undefined ? [post.channel] : [post.channel, name, `#${name}`],
    },
    summary: boundedSummary([
      `Channel: ${channelWords}`,
      ...field("From", writerWords(post, writer)),
      `Message ts: ${post.ts}`,
      ...field("Link", link),
      ...(text === "" ? [] : ["Words:", text]),
    ]),
  };

  return event;
});

/** The post queued as the runs of every connected workspace whose automations listen for one. */
const firePost = Effect.fnUntraced(function* (post: SlackPost) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;
  const firedAt = yield* Clock.currentTimeMillis;

  for (const organizationId of yield* slackTeamWorkspaces(post.teamId)) {
    const heard = yield* integrationEventHeard(
      TRIGGER_PROVIDER.SLACK,
      organizationId,
      SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
    );

    if (!heard) continue;
    const bot = yield* slack.forWorkspace(organizationId);

    // Note that a workspace holding no token is passed by, because its agents could neither read the message nor answer it.
    if (!bot.connected) continue;
    const event = yield* postEvent(bot, post);

    yield* cadenceOrUnavailable(
      queueIntegrationEvent(TRIGGER_PROVIDER.SLACK, organizationId, event, firedAt),
    );
  }
});

/**
 * The callback fired as a post once the answer has left, where it is one;
 * nothing for any other event. A failure is logged by its kind alone.
 */
export function fireOnSlackPost(callback: SlackPostCallback) {
  const post = postOf(callback);

  if (post === undefined) return Effect.void;

  return afterResponse(
    "a Slack channel post",
    firePost(post).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("a Slack channel post fired no automation", {
          failure: causeKind(cause),
        }),
      ),
    ),
  );
}
