import { createHash, randomBytes } from "node:crypto";
import {
  type ClaudeLoginOwner,
  type KeyRing,
  openClaudeLogin,
  sealClaudeLogin,
} from "@repo/database/models/provider-key-seal";
import { PROVIDER_KEY_REJECTION } from "@repo/features/provider-key-wire";
import { Clock, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

export const CLAUDE_OAUTH = {
  CLIENT_ID: "9d1c250a-e61b-44d9-88ed-5944d1962f5e",
  AUTHORIZE_URL: "https://claude.com/cai/oauth/authorize",
  TOKEN_URL: "https://platform.claude.com/v1/oauth/token",
  REDIRECT_URI: "https://platform.claude.com/oauth/code/callback",
  SCOPE: "user:inference",
} as const;

const CHALLENGE_LIFETIME = Duration.minutes(30);

const TOKEN_LIFETIME = Duration.days(365);

const EXCHANGE_TIMEOUT = Duration.seconds(20);

const HTTP_OK = 200;

const HTTP_BAD_REQUEST = 400;

const ChallengeJson = Schema.fromJsonString(
  Schema.Struct({
    codeVerifier: Schema.String,
    state: Schema.String,
    expiresAt: Schema.Number,
  }),
);

const TokenAnswerSchema = Schema.Struct({ access_token: Schema.Redacted(Schema.String) });

const INVALID = { rejection: PROVIDER_KEY_REJECTION.INVALID };

const UNREACHABLE = { rejection: PROVIDER_KEY_REJECTION.UNREACHABLE };

const randomText = () => randomBytes(32).toString("base64url");

export const startClaudeLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: ClaudeLoginOwner,
  ring: KeyRing,
) {
  const codeVerifier = randomText();
  const state = randomText();

  const challenge = Schema.encodeSync(ChallengeJson)({
    codeVerifier,
    state,
    expiresAt: (yield* Clock.currentTimeMillis) + Duration.toMillis(CHALLENGE_LIFETIME),
  });

  const asked = new URLSearchParams({
    code: "true",
    client_id: CLAUDE_OAUTH.CLIENT_ID,
    response_type: "code",
    redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
    scope: CLAUDE_OAUTH.SCOPE,
    code_challenge: createHash("sha256").update(codeVerifier).digest("base64url"),
    code_challenge_method: "S256",
    state,
  });

  return {
    authorizeUrl: `${CLAUDE_OAUTH.AUTHORIZE_URL}?${asked}`,
    challengeToken: sealClaudeLogin(ring, owner, Redacted.make(challenge)),
  };
});

export const finishedClaudeLogin = /* @__PURE__ */ Effect.fnUntraced(function* (
  owner: ClaudeLoginOwner,
  ring: KeyRing,
  pasted: { readonly challengeToken: string; readonly code: string },
) {
  const challenge = Option.flatMap(
    Result.getSuccess(openClaudeLogin(ring, owner, pasted.challengeToken)),
    (opened) => Schema.decodeUnknownOption(ChallengeJson)(Redacted.value(opened)),
  );

  const [code, state] = pasted.code.trim().split("#");

  if (
    Option.isNone(challenge) ||
    challenge.value.expiresAt <= (yield* Clock.currentTimeMillis) ||
    challenge.value.state !== state
  ) {
    return INVALID;
  }

  const client = yield* HttpClient.HttpClient;

  const request = HttpClientRequest.post(CLAUDE_OAUTH.TOKEN_URL).pipe(
    HttpClientRequest.setHeader("accept", "application/json"),
    HttpClientRequest.bodyJsonUnsafe({
      grant_type: "authorization_code",
      code,
      redirect_uri: CLAUDE_OAUTH.REDIRECT_URI,
      client_id: CLAUDE_OAUTH.CLIENT_ID,
      code_verifier: challenge.value.codeVerifier,
      state,
      expires_in: Duration.toSeconds(TOKEN_LIFETIME),
    }),
  );

  return yield* Effect.gen(function* () {
    const response = yield* client.execute(request);

    if (response.status !== HTTP_OK) {
      return {
        ...(response.status === HTTP_BAD_REQUEST ? INVALID : UNREACHABLE),
        upstreamStatus: response.status,
      };
    }

    const answer = yield* HttpClientResponse.schemaBodyJson(TokenAnswerSchema)(response);

    return { token: answer.access_token };
  }).pipe(
    Effect.scoped,
    Effect.timeout(EXCHANGE_TIMEOUT),
    Effect.orElseSucceed(() => UNREACHABLE),
  );
});
