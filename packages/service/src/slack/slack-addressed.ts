import { hostMintedId } from "@repo/wire/host-ids";
import type { EventCallback, SharedFile } from "./slack-event-callback.js";
import type { SlackEdited } from "./slack-heard-edits.js";
import { readableFile } from "./slack-shared-files.js";

const SLACK_EVENT = { APP_MENTION: "app_mention", MESSAGE: "message" } as const;

const SLACK_FILE_SHARE = "file_share";

const SLACK_MESSAGE_KIND = "slack-message";

const SLACK_IM = "im";

const SLACK_THREAD_CHANNEL = { PUBLIC: "channel", PRIVATE: "group" } as const;

const SLACK_THREAD_CHANNELS: ReadonlySet<string> = new Set(Object.values(SLACK_THREAD_CHANNEL));

const DIRECT_CHANNEL_PREFIX = "D";

const USER_MENTION = /<@([A-Z0-9]+)(?:\|[^>]*)?>/gu;

export interface SlackAddressed {
  readonly teamId: string;
  readonly messageKey: string;
  readonly slackUserId: string;
  readonly botUserId: string | undefined;
  readonly channel: string;
  readonly ts: string;
  readonly threadTs: string | undefined;
  readonly text: string;
  readonly files: readonly SharedFile[];
  readonly overheard: boolean;
}

export function threadOf(addressed: SlackAddressed): string {
  return addressed.threadTs ?? addressed.ts;
}

function withoutBotMention(text: string, botUserId: string | undefined): string {
  return text
    .replace(USER_MENTION, (mention, id: string) => (id === botUserId ? "" : mention))
    .trim();
}

export const SLACK_DROP = {
  RETRY: "retry",
  UNREAD: "unread",
  NOT_ADDRESSED: "not_addressed",
  DIRECT_MENTION: "direct_mention",
  SUBTYPE: "subtype",
  FROM_BOT: "from_bot",
  EMPTY: "empty",
  MENTIONED: "mentioned",
  UNEDITED: "unedited",
} as const;

type SlackDrop = (typeof SLACK_DROP)[keyof typeof SLACK_DROP];

export const SLACK_HEARD = {
  APP_MENTION: "app_mention",
  DIRECT_MESSAGE: "message.im",
  CHANNEL_MESSAGE: "message",
  OTHER: "other",
} as const;

export function heardKind(
  event: EventCallback["event"],
): (typeof SLACK_HEARD)[keyof typeof SLACK_HEARD] {
  if (event.type === SLACK_EVENT.APP_MENTION) return SLACK_HEARD.APP_MENTION;

  if (event.type !== SLACK_EVENT.MESSAGE) return SLACK_HEARD.OTHER;

  return event.channel_type === SLACK_IM ? SLACK_HEARD.DIRECT_MESSAGE : SLACK_HEARD.CHANNEL_MESSAGE;
}

export function addressedOf(callback: EventCallback): SlackAddressed | SlackDrop {
  const { event } = callback;
  const botUserId = callback.authorizations?.[0]?.user_id;
  const kind = heardKind(event);

  if (kind === SLACK_HEARD.APP_MENTION && event.channel.startsWith(DIRECT_CHANNEL_PREFIX)) {
    return SLACK_DROP.DIRECT_MENTION;
  }

  const overheard =
    kind === SLACK_HEARD.CHANNEL_MESSAGE &&
    event.thread_ts !== undefined &&
    event.channel_type !== undefined &&
    SLACK_THREAD_CHANNELS.has(event.channel_type);

  if (kind !== SLACK_HEARD.APP_MENTION && kind !== SLACK_HEARD.DIRECT_MESSAGE && !overheard) {
    return SLACK_DROP.NOT_ADDRESSED;
  }

  if (
    overheard &&
    (botUserId === undefined ||
      [...(event.text ?? "").matchAll(USER_MENTION)].some(([, id]) => id === botUserId))
  ) {
    return SLACK_DROP.MENTIONED;
  }

  if (event.subtype !== undefined && event.subtype !== SLACK_FILE_SHARE) return SLACK_DROP.SUBTYPE;

  if (event.bot_id !== undefined || event.user === undefined || event.user === botUserId) {
    return SLACK_DROP.FROM_BOT;
  }

  const text = (event.text ?? "").trim();
  const files = (event.files ?? []).filter(readableFile);

  if (withoutBotMention(text, botUserId) === "" && files.length === 0) return SLACK_DROP.EMPTY;

  return {
    teamId: callback.team_id,
    messageKey: hostMintedId([SLACK_MESSAGE_KIND, event.channel, event.ts]),
    slackUserId: event.user,
    botUserId,
    channel: event.channel,
    ts: event.ts,
    threadTs: event.thread_ts,
    text,
    files,
    overheard,
  };
}

export function editedOf(callback: EventCallback): SlackEdited | SlackDrop {
  const { event } = callback;
  const changed = event.message;
  const botUserId = callback.authorizations?.[0]?.user_id;

  if (changed === undefined || changed.edited === undefined) return SLACK_DROP.UNEDITED;

  if (changed.bot_id !== undefined || changed.user === undefined || changed.user === botUserId) {
    return SLACK_DROP.FROM_BOT;
  }

  const text = withoutBotMention(changed.text ?? "", botUserId);
  const said = event.previous_message?.text;
  const before = said === undefined ? undefined : withoutBotMention(said, botUserId);

  if (text === "" || text === before) return SLACK_DROP.UNEDITED;

  return {
    teamId: callback.team_id,
    eventId: callback.event_id,
    channel: event.channel,
    ts: changed.ts,
    text,
    before,
  };
}

export function messageAt(addressed: SlackAddressed): string {
  return `channel \`${addressed.channel}\`, message \`${addressed.ts}\``;
}
