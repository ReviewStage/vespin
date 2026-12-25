import { Duration, Effect, Option, Result, Schedule, Schema } from "effect";
import { BlobStore, logBlobStoreFailure } from "../storage/blob-store.js";
import {
  type SlackBotFailure,
  type SlackFileBody,
  SlackFileFailure,
  type SlackFileTransfer,
  type SlackMessage,
  type SlackMessageContent,
  type SlackSendFailure,
  SlackShareUnread,
  type SlackUpload,
  type SlackWebApi,
} from "./slack-bot-contract.js";
import { readAnswer } from "./slack-bot-reads.js";
import { SLACK_METHOD } from "./slack-web-api.js";

const PostedSchema = Schema.Struct({ channel: Schema.String, ts: Schema.String });

const UploadUrlSchema = Schema.Struct({ upload_url: Schema.String, file_id: Schema.String });

const FileSharesSchema = Schema.Record(
  Schema.String,
  Schema.Array(Schema.Struct({ ts: Schema.String })),
);

const FileInfoSchema = Schema.Struct({
  file: Schema.Struct({
    shares: Schema.optional(
      Schema.Struct({
        public: Schema.optional(FileSharesSchema),
        private: Schema.optional(FileSharesSchema),
      }),
    ),
  }),
});

const SHARE_READ = {
  SPACED: Duration.millis(500),
  TIMES: 10,
} as const;

export function contentArgs(content: SlackMessageContent) {
  return { text: content.text, blocks: JSON.stringify(content.blocks) } satisfies Record<
    string,
    string
  >;
}

function voiceArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  const sender = customizes && ownFace === undefined ? content.sender : undefined;

  return {
    ...(sender === undefined ? undefined : { username: sender.name }),
    ...(sender?.iconUrl === undefined ? undefined : { icon_url: sender.iconUrl }),
    ...(ownFace === undefined ? undefined : { icon_url: ownFace }),
  } satisfies Record<string, string>;
}

function postArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  return {
    ...contentArgs(content),
    unfurl_links: "false",
    unfurl_media: "false",
    ...voiceArgs(content, customizes, ownFace),
  } satisfies Record<string, string>;
}

function shareArgs(content: SlackMessageContent, customizes: boolean, ownFace?: string) {
  return {
    ...(content.blocks.length === 0
      ? { initial_comment: content.text }
      : { blocks: JSON.stringify(content.blocks) }),
    ...voiceArgs(content, customizes, ownFace),
  } satisfies Record<string, string>;
}

function byteCountOf(file: SlackUpload): number {
  return "bytes" in file ? file.bytes.byteLength : file.stored.byteCount;
}

function openedBody(file: SlackUpload): Effect.Effect<SlackFileBody, SlackFileFailure> {
  if ("bytes" in file) {
    const { bytes } = file;

    return Effect.sync(() => ({
      stream: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        },
      }),
      byteCount: bytes.byteLength,
    }));
  }

  return Effect.gen(function* () {
    const store = yield* BlobStore;

    const found = yield* store.stream(file.stored.blobKey).pipe(
      Effect.tapError(logBlobStoreFailure),
      Effect.mapError(() => new SlackFileFailure()),
    );

    if (Option.isNone(found)) return yield* Effect.fail(new SlackFileFailure());

    if (found.value.size !== file.stored.byteCount) {
      yield* Effect.promise(() => found.value.stream.cancel().catch(() => undefined));

      return yield* Effect.fail(new SlackFileFailure());
    }

    return { stream: found.value.stream, byteCount: file.stored.byteCount };
  });
}

function bodySent(
  files: SlackFileTransfer,
  url: string,
  file: SlackUpload,
): Effect.Effect<void, SlackFileFailure> {
  return Effect.acquireUseRelease(
    openedBody(file),
    (body) => files.send(url, body),
    (body) => Effect.promise(() => body.stream.cancel().catch(() => undefined)),
  );
}

function sentFile(
  api: SlackWebApi,
  files: SlackFileTransfer,
  file: SlackUpload,
): Effect.Effect<{ readonly id: string; readonly title: string }, SlackSendFailure> {
  return api(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, {
    filename: file.name,
    length: String(byteCountOf(file)),
  }).pipe(
    Effect.flatMap((answer) =>
      readAnswer(SLACK_METHOD.FILES_GET_UPLOAD_URL_EXTERNAL, UploadUrlSchema)(answer),
    ),
    Effect.tap((answer) => bodySent(files, answer.upload_url, file)),
    Effect.map((answer) => ({ id: answer.file_id, title: file.title ?? file.name })),
  );
}

interface SlackPlace {
  readonly channel: string;
  readonly threadTs: string | undefined;
}

export interface SlackVoice {
  readonly customizes: boolean;
  readonly ownFace: string | undefined;
}

function threadArgs(place: SlackPlace) {
  return place.threadTs === undefined ? undefined : { thread_ts: place.threadTs };
}

export function postedMessage(
  api: SlackWebApi,
  place: SlackPlace,
  content: SlackMessageContent,
  voice: SlackVoice,
): Effect.Effect<SlackMessage, SlackBotFailure> {
  return api(SLACK_METHOD.CHAT_POST_MESSAGE, {
    channel: place.channel,
    ...threadArgs(place),
    ...postArgs(content, voice.customizes, voice.ownFace),
  }).pipe(
    Effect.flatMap(readAnswer(SLACK_METHOD.CHAT_POST_MESSAGE, PostedSchema)),
    Effect.map((message): SlackMessage => ({ channel: message.channel, ts: message.ts })),
  );
}

function sharedTs(
  api: SlackWebApi,
  fileId: string,
  channel: string,
): Effect.Effect<string, SlackBotFailure | SlackShareUnread> {
  return api(SLACK_METHOD.FILES_INFO, { file: fileId }).pipe(
    Effect.flatMap(readAnswer(SLACK_METHOD.FILES_INFO, FileInfoSchema)),
    Effect.flatMap(({ file }) => {
      const shares = file.shares?.public?.[channel] ?? file.shares?.private?.[channel] ?? [];
      const ts = shares.at(-1)?.ts;

      return ts === undefined ? Effect.fail(new SlackShareUnread()) : Effect.succeed(ts);
    }),
    Effect.retry({ schedule: Schedule.spaced(SHARE_READ.SPACED), times: SHARE_READ.TIMES }),
  );
}

function withUnsentSaid(
  content: SlackMessageContent,
  unsent: readonly SlackUpload[],
): SlackMessageContent {
  return unsent.length === 0 || content.withUnsent === undefined
    ? content
    : { ...content, ...content.withUnsent(unsent) };
}

const messageWithFiles = Effect.fnUntraced(function* (
  api: SlackWebApi,
  transfer: SlackFileTransfer,
  place: SlackPlace,
  wanted: SlackMessageContent,
  voice: SlackVoice,
) {
  const uploads = wanted.files ?? [];

  const outcomes = yield* Effect.forEach(uploads, (file) =>
    sentFile(api, transfer, file).pipe(
      Effect.map(Option.some),
      Effect.catch((failure) =>
        Effect.as(
          Effect.logWarning(
            "The Slack bot could not upload a file, so the message says it was not sent",
            failure.message,
          ),
          Option.none<{ readonly id: string; readonly title: string }>(),
        ),
      ),
    ),
  );

  const sent = outcomes.flatMap((one) => (Option.isSome(one) ? [one.value] : []));

  const content = withUnsentSaid(
    wanted,
    uploads.filter((_, index) => Option.isNone(outcomes[index] ?? Option.none())),
  );

  const [first] = sent;

  if (first === undefined) return yield* postedMessage(api, place, content, voice);
  const files = JSON.stringify(sent);

  const shared = yield* Effect.result(
    api(SLACK_METHOD.FILES_COMPLETE_UPLOAD_EXTERNAL, {
      files,
      channel_id: place.channel,
      ...threadArgs(place),
      ...shareArgs(content, voice.customizes, voice.ownFace),
    }),
  );

  if (Result.isSuccess(shared) || shared.failure.code === undefined) {
    const ts = yield* sharedTs(api, first.id, place.channel);

    return { channel: place.channel, ts } satisfies SlackMessage;
  }

  yield* Effect.logWarning("The Slack bot could not share files in one message", shared.failure);
  const message = yield* postedMessage(api, place, withUnsentSaid(wanted, uploads), voice);
  yield* api(SLACK_METHOD.FILES_COMPLETE_UPLOAD_EXTERNAL, {
    files,
    channel_id: message.channel,
    thread_ts: place.threadTs ?? message.ts,
  }).pipe(
    Effect.catchTag("SlackBotFailure", (failure) =>
      Effect.logWarning(
        "The Slack bot posted a message but could not share its files under it",
        failure.message,
      ),
    ),
  );

  return message;
});

export function sentMessage(
  api: SlackWebApi,
  transfer: SlackFileTransfer | undefined,
  place: SlackPlace,
  content: SlackMessageContent,
  voice: SlackVoice,
): Effect.Effect<SlackMessage, SlackBotFailure | SlackShareUnread> {
  const files = content.files ?? [];

  if (files.length === 0) return postedMessage(api, place, content, voice);

  return transfer === undefined
    ? postedMessage(api, place, withUnsentSaid(content, files), voice)
    : messageWithFiles(api, transfer, place, content, voice);
}
