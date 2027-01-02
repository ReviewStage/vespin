import { Data, Duration, Effect, flow, identity, Option, Redacted, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { RATE_LIMIT_SCOPE, rateLimitRejected } from "../observability/rejections.js";

const SLACK_API_ORIGIN = "https://slack.com";

export const SLACK_CALL_DEADLINE = Duration.seconds(10);

export const SLACK_METHOD = {
  AUTH_TEST: "auth.test",
  AUTH_REVOKE: "auth.revoke",
  OAUTH_V2_ACCESS: "oauth.v2.access",
  TOOLING_TOKENS_ROTATE: "tooling.tokens.rotate",
  APPS_MANIFEST_CREATE: "apps.manifest.create",
  APPS_MANIFEST_UPDATE: "apps.manifest.update",
  APPS_ICON_SET: "apps.icon.set",
  USERS_LOOKUP_BY_EMAIL: "users.lookupByEmail",
  CHAT_POST_MESSAGE: "chat.postMessage",
  CHAT_UPDATE: "chat.update",
  CHAT_POST_EPHEMERAL: "chat.postEphemeral",
  CHAT_GET_PERMALINK: "chat.getPermalink",
  CONVERSATIONS_REPLIES: "conversations.replies",
  CONVERSATIONS_HISTORY: "conversations.history",
  USERS_INFO: "users.info",
  USERGROUPS_LIST: "usergroups.list",
  CONVERSATIONS_LIST: "conversations.list",
  CONVERSATIONS_INFO: "conversations.info",
  CONVERSATIONS_JOIN: "conversations.join",
  CONVERSATIONS_LEAVE: "conversations.leave",
  CONVERSATIONS_OPEN: "conversations.open",
  REACTIONS_ADD: "reactions.add",
  REACTIONS_REMOVE: "reactions.remove",
  FILES_GET_UPLOAD_URL_EXTERNAL: "files.getUploadURLExternal",
  FILES_COMPLETE_UPLOAD_EXTERNAL: "files.completeUploadExternal",
  FILES_INFO: "files.info",
} as const;

export type SlackMethod = (typeof SLACK_METHOD)[keyof typeof SLACK_METHOD];

export const SLACK_CALL_OUTCOME = {
  UNANSWERED: "unanswered",
  UNREADABLE: "unreadable",
  REFUSED: "refused",
} as const;

type SlackCallOutcome = (typeof SLACK_CALL_OUTCOME)[keyof typeof SLACK_CALL_OUTCOME];

const SLACK_CODE_PATTERN = /^[a-z][a-z0-9_]{0,62}$/u;

const AnswerSchema = Schema.Struct({
  ok: Schema.Boolean,
  error: Schema.optionalKey(Schema.String),
});

const ReasonsSchema = Schema.Struct({
  errors: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        message: Schema.optionalKey(Schema.String),
        pointer: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  response_metadata: Schema.optionalKey(
    Schema.Struct({ messages: Schema.optionalKey(Schema.Array(Schema.String)) }),
  ),
});

export const SLACK_RATE_LIMITED = "ratelimited";

export class SlackCallFailure extends Data.TaggedError("SlackCallFailure")<{
  readonly method: SlackMethod;
  readonly outcome: SlackCallOutcome;
  readonly code?: string;
  readonly reasons?: readonly string[];
}> {
  override get message(): string {
    return `Slack ${this.outcome} ${this.method}${this.code === undefined ? "" : `: ${this.code}`}`;
  }
}

export function slackCode(code: string | undefined): string | undefined {
  return code !== undefined && SLACK_CODE_PATTERN.test(code) ? code : undefined;
}

export type SlackCallAuth = (
  request: HttpClientRequest.HttpClientRequest,
) => HttpClientRequest.HttpClientRequest;

export const SLACK_CALL_AUTH = {
  bearer: (token: Redacted.Redacted<string>): SlackCallAuth =>
    HttpClientRequest.bearerToken(Redacted.value(token)),
  client: (clientId: string, clientSecret: Redacted.Redacted<string>): SlackCallAuth =>
    HttpClientRequest.basicAuth(clientId, Redacted.value(clientSecret)),
  none: (): SlackCallAuth => identity,
} as const;

function reasonsOf({ errors = [], response_metadata }: typeof ReasonsSchema.Type) {
  return [
    ...(response_metadata?.messages ?? []),
    ...errors.map(({ message, pointer }) => [pointer, message].filter(Boolean).join(" ")),
  ].filter((reason) => reason.length > 0);
}

function refusal(method: SlackMethod, error: string | undefined, reasons: readonly string[]) {
  const code = slackCode(error);

  return new SlackCallFailure({
    method,
    outcome: SLACK_CALL_OUTCOME.REFUSED,
    ...(code === undefined ? undefined : { code }),
    ...(reasons.length === 0 ? undefined : { reasons }),
  });
}

function readSlackAnswer<A>(method: SlackMethod, schema: Schema.Codec<A, unknown>) {
  return flow(
    Schema.decodeUnknownEffect(schema),
    Effect.mapError(() => new SlackCallFailure({ method, outcome: SLACK_CALL_OUTCOME.UNREADABLE })),
  );
}

export function slackCall(
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  auth: SlackCallAuth,
  deadline?: Duration.Duration,
): Effect.Effect<unknown, SlackCallFailure, HttpClient.HttpClient> {
  const request = HttpClientRequest.post(`${SLACK_API_ORIGIN}/api/${method}`).pipe(
    HttpClientRequest.acceptJson,
    HttpClientRequest.bodyUrlParams(args),
    auth,
  );

  return Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;

    const answered = client
      .execute(request)
      .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(Schema.Unknown)), Effect.scoped);

    const answer = yield* (
      deadline === undefined ? answered : Effect.timeout(answered, deadline)
    ).pipe(
      Effect.mapError(
        () => new SlackCallFailure({ method, outcome: SLACK_CALL_OUTCOME.UNANSWERED }),
      ),
    );

    const said = yield* readSlackAnswer(method, AnswerSchema)(answer);

    if (!said.ok) {
      if (said.error === SLACK_RATE_LIMITED) yield* rateLimitRejected(RATE_LIMIT_SCOPE.SLACK);

      const reasons = Option.match(Schema.decodeUnknownOption(ReasonsSchema)(answer), {
        onNone: () => [],
        onSome: reasonsOf,
      });

      return yield* Effect.fail(refusal(method, said.error, reasons));
    }

    return answer;
  });
}

export function slackCallReading<A>(
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  auth: SlackCallAuth,
  schema: Schema.Codec<A, unknown>,
  deadline?: Duration.Duration,
): Effect.Effect<A, SlackCallFailure, HttpClient.HttpClient> {
  return Effect.flatMap(slackCall(method, args, auth, deadline), readSlackAnswer(method, schema));
}
