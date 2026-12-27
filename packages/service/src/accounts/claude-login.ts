import { createHash, randomBytes } from "node:crypto";
import {
  type KeyRing,
  openClaudeLogin,
  sealClaudeLogin,
} from "@repo/database/models/provider-key-seal";
import { CLAUDE_LOGIN, type ClaudeLoginOutcome } from "@repo/features/provider-key-wire";
import { Clock, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import { sameText } from "../auth/signed-token.js";

export const CLAUDE_OAUTH = {
  CLIENT_ID: "9d1c250a-e61b-44d9-88ed-5944d1962f5e",
  AUTHORIZE_URL: "https://claude.com/cai/oauth/authorize",
  TOKEN_URL: "https://platform.claude.com/v1/oauth/token",
  REDIRECT_URI: "https://platform.claude.com/oauth/code/callback",
  SCOPE: "user:inference",
  CODE_REFUSED: "invalid_grant",
} as const;

export const CLAUDE_SETUP_TOKEN_PREFIX = "sk-ant-oat";

const CHALLENGE_LIFETIME = Duration.minutes(30);

const TOKEN_LIFETIME = Duration.days(365);

const EXCHANGE_TIMEOUT = Duration.seconds(20);

const HTTP_OK = 200;

const SECRET_BYTES = 32;

const CODE_STATE_MARK = "#";

const ChallengeSchema = Schema.Struct({
  codeVerifier: Schema.String,
  state: Schema.String,
  expiresAt: Schema.Number,
  workspaceId: Schema.String,
  placement: Schema.Struct({
    add: Schema.optionalKey(Schema.Boolean),
    subscriptionId: Schema.optionalKey(Schema.String),
  }),
});

type ClaudeLoginChallenge = typeof ChallengeSchema.Type;

const ChallengeJson = Schema.fromJsonString(ChallengeSchema);

const TokenAnswerSchema = Schema.Struct({
  access_token: Schema.Redacted(
    Schema.String.check(Schema.isStartingWith(CLAUDE_SETUP_TOKEN_PREFIX)),
  ),
});

const TokenRefusalSchema = Schema.Struct({ error: Schema.String });

type ClaudeCodeRefused = Exclude<ClaudeLoginOutcome, typeof CLAUDE_LOGIN.CONNECTED>;

const randomText = () => randomBytes(SECRET_BYTES).toString("base64url");

export const startClaudeLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  landing: Pick<ClaudeLoginChallenge, "workspaceId" | "placement">,
) {
  const codeVerifier = randomText();
  const state = randomText();
  const now = yield* Clock.currentTimeMillis;

  const challenge = Schema.encodeSync(ChallengeJson)({
    ...landing,
    codeVerifier,
    state,
    expiresAt: now + Duration.toMillis(CHALLENGE_LIFETIME),
  });

  const authorizeUrl = new URL(CLAUDE_OAUTH.AUTHORIZE_URL);
  authorizeUrl.search = new URLSearchParams({
    code: "true",
    client_id: CLAUDE_OAUTH.CLIENT_ID,
    response_type: "code",
    redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
    scope: CLAUDE_OAUTH.SCOPE,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    state,
  }).toString();

  return {
    authorizeUrl: authorizeUrl.toString(),
    challengeToken: sealClaudeLogin(ring, { userId }, Redacted.make(challenge)),
  };
});

export const openedClaudeLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  challengeToken: string,
) {
  const opened = openClaudeLogin(ring, { userId }, challengeToken);

  if (Result.isFailure(opened)) return Option.none<ClaudeLoginChallenge>();
  const now = yield* Clock.currentTimeMillis;

  return Option.filter(
    Schema.decodeUnknownOption(ChallengeJson)(Redacted.value(opened.success)),
    ({ expiresAt }) => expiresAt > now,
  );
});

const exchangeRefused = /* @__PURE__ */ Effect.fnUntraced(function* (
  response: HttpClientResponse.HttpClientResponse,
) {
  const error = yield* HttpClientResponse.schemaBodyJson(TokenRefusalSchema)(response).pipe(
    Effect.map((refusal) => refusal.error),
    Effect.orElseSucceed(() => undefined),
  );

  if (error === CLAUDE_OAUTH.CODE_REFUSED) return CLAUDE_LOGIN.REFUSED;

  yield* Effect.logError("Claude's token endpoint refused a sign-in").pipe(
    Effect.annotateLogs({ status: response.status }),
  );

  return CLAUDE_LOGIN.UNREACHABLE;
});

export const exchangedClaudeCode = /* @__PURE__ */ Effect.fnUntraced(function* (
  challenge: ClaudeLoginChallenge,
  pasted: string,
): Effect.fn.Return<
  Result.Result<Redacted.Redacted<string>, ClaudeCodeRefused>,
  never,
  HttpClient.HttpClient
> {
  const [code = "", state = "", ...rest] = pasted.replace(/\s/gu, "").split(CODE_STATE_MARK);

  if (code === "" || rest.length > 0 || !sameText(state, challenge.state)) {
    return Result.fail(CLAUDE_LOGIN.REFUSED);
  }

  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(CLAUDE_OAUTH.TOKEN_URL).pipe(
    HttpClientRequest.setHeader("accept", "application/json"),
    HttpClientRequest.bodyJsonUnsafe({
      grant_type: "authorization_code",
      code,
      redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
      client_id: CLAUDE_OAUTH.CLIENT_ID,
      code_verifier: challenge.codeVerifier,
      state,
      expires_in: Duration.toSeconds(TOKEN_LIFETIME),
    }),
  );

  return yield* Effect.gen(function* () {
    const response = yield* client.execute(request);

    if (response.status !== HTTP_OK) return Result.fail(yield* exchangeRefused(response));

    const answer = yield* HttpClientResponse.schemaBodyJson(TokenAnswerSchema)(response);

    return Result.succeed(answer.access_token);
  }).pipe(
    Effect.scoped,
    Effect.timeout(EXCHANGE_TIMEOUT),
    Effect.catch((failure) =>
      Effect.as(
        Effect.logError("Claude's token endpoint gave no usable answer").pipe(
          Effect.annotateLogs({ failure: failure._tag }),
        ),
        Result.fail(CLAUDE_LOGIN.UNREACHABLE),
      ),
    ),
  );
});
