/**
 * slack-trigger.ts -- a new top-level message in a channel our Slack bot is in, read as the trigger catalog's `message-posted` and queued as the runs of each connected workspace's automations listening for it.
 *
 * Our Slack route hands every event callback here beside the bot's own
 * reading of it (`slack-agent-starts.ts`): a `message` at the top level of
 * a public or private channel, written by a person or by another app (a
 * survey's or a form's post among them), is a post. A thread's reply, an
 * edit, a join, and every other subtype but a file share and another app's
 * post are not, and nor is a message our own app wrote, so an automation's
 * agent posting in its channel never fires it again: an app's post counts
 * only where Slack names its app and it is not ours, and a person's only
 * where Slack names our bot's user and it is not them, so a post Slack
 * names too little of is passed by rather than risk a loop. A mention of the bot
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
import {
  slackTeamWorkspaces,
  workspaceSlackInstallation,
} from "@repo/database/models/slack-installation-store";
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
import { SlackBot, type SlackBotService, type SlackWorkspaceBot } from "./slack-bot.js";

/** The event type a channel's message arrives as. */
const SLACK_MESSAGE = "message";

/** The conversation types a post is heard in: a public channel and a private one. */
const POST_CHANNELS: ReadonlySet<string> = new Set(["channel", "group"]);

/** The subtypes a post may carry: a message sharing files, and an app's post through an incoming webhook; none is a person's or an app's plain message. */
const POST_SUBTYPES: ReadonlySet<string> = new Set(["file_share", "bot_message"]);

/** What the words are cut between: what a reader sees as one character, so a family emoji or a flag is never cut through. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: "grapheme" });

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

  // Note that an app's post fires only where it names an app other than ours, and a person's only where they are not our bot, because an automation's agent posting in its channel would fire it again; an app's post that names no app is passed by, unsure.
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
    text: event.text ?? "",
  };
}

/** One summary line where its value is present. */
function field(label: string, value: string | undefined): readonly string[] {
  return value === undefined || value.trim() === "" ? [] : [`${label}: ${value}`];
}

/** The words cut to at most `limit` characters as a reader sees them, never inside one, ending with an ellipsis where they were cut; a store refuses half of an emoji. */
function clipped(words: string, limit: number): string {
  const characters = Array.from(GRAPHEMES.segment(words), ({ segment }) => segment);

  return characters.length <= limit ? words : `${characters.slice(0, limit - 1).join("")}…`;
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

  return clipped(first, TITLE_CHARS);
}

/** The post as the catalog's `message-posted`, read further on the workspace's own bot. */
const postEvent = Effect.fnUntraced(function* (bot: SlackWorkspaceBot, post: SlackPost) {
  const name = Option.getOrUndefined(yield* bot.channelName(post.channel));

  const writer =
    post.user === undefined ? post.appName : Option.getOrUndefined(yield* bot.userName(post.user));

  const link = Option.getOrUndefined(yield* bot.permalink(post.channel, post.ts));
  const title = titleOf(post.text);
  const channelWords = name === undefined ? post.channel : `#${name} (${post.channel})`;

  const text = clipped(post.text, TEXT_CHARS);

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

/** The post queued as the runs of one workspace's automations listening for one, where any does and its bot's token is held. */
const fireInWorkspace = Effect.fnUntraced(function* (
  slack: SlackBotService,
  organizationId: string,
  post: SlackPost,
  firedAt: number,
) {
  const heard = yield* integrationEventHeard(
    TRIGGER_PROVIDER.SLACK,
    organizationId,
    SLACK_TRIGGER_EVENT.MESSAGE_POSTED,
  );

  if (!heard) return;
  const installation = yield* workspaceSlackInstallation(organizationId);

  // Note that a workspace connected to another team since the post came hears nothing of it, because its message is that team's alone.
  if (Option.isNone(installation) || installation.value.teamId !== post.teamId) return;
  const bot = yield* slack.forWorkspace(organizationId);

  // Note that a workspace holding no token is passed by, because its agents could neither read the message nor answer it.
  if (!bot.connected) return;
  const event = yield* postEvent(bot, post);

  yield* cadenceOrUnavailable(
    queueIntegrationEvent(TRIGGER_PROVIDER.SLACK, organizationId, event, firedAt),
  );
});

/** The post queued as the runs of every connected workspace whose automations listen for one. */
const firePost = Effect.fnUntraced(function* (post: SlackPost) {
  const slack = yield* SlackBot;

  if (!slack.configured) return;
  const firedAt = yield* Clock.currentTimeMillis;

  for (const organizationId of yield* slackTeamWorkspaces(post.teamId)) {
    // Note that one workspace's failure is logged and the rest still hear the post, since Slack was answered already.
    yield* fireInWorkspace(slack, organizationId, post, firedAt).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("a Slack channel post fired no automation in a workspace", {
          failure: causeKind(cause),
        }),
      ),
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
