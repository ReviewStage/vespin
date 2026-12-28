import { Effect, flow, Schema } from "effect";
import {
  SlackBotFailure,
  type SlackThreadMessage,
  type SlackWebApi,
} from "./slack-bot-contract.js";
import { SLACK_METHOD, type SlackMethod } from "./slack-web-api.js";

export const RepliesSchema = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      ts: Schema.String,
      thread_ts: Schema.optional(Schema.String),
      user: Schema.optional(Schema.String),
      bot_id: Schema.optional(Schema.String),
      text: Schema.optional(Schema.String),
      reactions: Schema.optional(
        Schema.Array(
          Schema.Struct({
            name: Schema.String,
            count: Schema.Number,
            users: Schema.Array(Schema.String),
          }),
        ),
      ),
    }),
  ),
  response_metadata: Schema.optional(
    Schema.Struct({ next_cursor: Schema.optional(Schema.String) }),
  ),
});

export const THREAD_PAGE_READ = "1000";

const THREAD_PAGES_READ = 10;

export function readAnswer<A>(method: SlackMethod, schema: Schema.Codec<A, unknown>) {
  return flow(
    Schema.decodeUnknownEffect(schema),
    Effect.mapError(() => new SlackBotFailure({ method })),
  );
}

export function threadMessagesOf(answer: typeof RepliesSchema.Type): readonly SlackThreadMessage[] {
  return answer.messages.map(
    (message): SlackThreadMessage => ({
      ts: message.ts,
      ...(message.user === undefined ? undefined : { user: message.user }),
      bot: message.bot_id !== undefined,
      text: message.text ?? "",
      ...(message.reactions === undefined ? undefined : { reactions: message.reactions }),
    }),
  );
}

export const latestInThread = Effect.fnUntraced(function* (
  api: SlackWebApi,
  channel: string,
  threadTs: string,
  limit: number,
) {
  let root: readonly SlackThreadMessage[] = [];
  let kept: readonly SlackThreadMessage[] = [];
  let cursor: string | undefined;

  for (let page = 0; page < THREAD_PAGES_READ; page += 1) {
    const answer = yield* api(SLACK_METHOD.CONVERSATIONS_REPLIES, {
      channel,
      ts: threadTs,
      limit: THREAD_PAGE_READ,
      ...(cursor === undefined ? undefined : { cursor }),
    }).pipe(Effect.flatMap(readAnswer(SLACK_METHOD.CONVERSATIONS_REPLIES, RepliesSchema)));

    const messages = threadMessagesOf(answer);

    if (page === 0) root = messages.filter((message) => message.ts === threadTs);

    kept = [...kept, ...messages].slice(-limit);
    cursor = answer.response_metadata?.next_cursor;

    if (cursor === undefined || cursor === "") break;
  }

  return { root, latest: kept };
});
