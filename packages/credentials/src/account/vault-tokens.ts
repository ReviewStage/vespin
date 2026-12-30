import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { Clock, Duration, Effect, type Layer, Result, Schema } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import { tokenExpiry } from "./token-expiry.js";

export const SHARE_TOKEN_LIFETIME_MS = 50 * 60 * 1000;

const RENEWAL_DEADLINE = Duration.seconds(20);

const VaultTokensSchema = Schema.Struct({
  accessToken: Schema.String,
  accessTokenExpiresAt: Schema.optional(Schema.Number),
  refreshToken: Schema.String,
  sessionToken: Schema.optionalKey(Schema.String),
  accountEmail: Schema.String,
});

type VaultTokens = typeof VaultTokensSchema.Type;

const RotatedPairSchema = Schema.Struct({
  access_token: Schema.String,
  refresh_token: Schema.optionalKey(Schema.String),
  expires_in: Schema.optionalKey(Schema.Number),
});

const decodeRotatedPair = Schema.decodeUnknownResult(Schema.fromJsonString(RotatedPairSchema));

const TOKEN_PATH = "/oauth2/token";

const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";

type VaultAccountTokens = Omit<VaultTokens, "accountEmail">;

const decodeVaultTokens = Schema.decodeUnknownResult(Schema.fromJsonString(VaultTokensSchema));

export function vaultText(tokens: VaultAccountTokens, accountEmail: string): string {
  return JSON.stringify({ ...tokens, accountEmail });
}

export function vaultTokensFor(text: string, accountEmail: string): VaultAccountTokens | undefined {
  const decoded = Result.getOrUndefined(decodeVaultTokens(text));

  if (decoded === undefined || decoded.accountEmail !== accountEmail) return undefined;
  const { accountEmail: _accountEmail, ...tokens } = decoded;

  return tokens;
}

interface RenewedShareSignIn {
  readonly vaultText: string;
  readonly accessToken: string;
  readonly expiresAt: number;
}

interface ShareSignIn {
  readonly keptToken: string | undefined;
  readonly vaultText: string | undefined;
  readonly keepRenewed: (renewed: RenewedShareSignIn) => Effect.Effect<void>;
  readonly accountBaseUrl: string;
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
}

function rotatedPair(
  sign: ShareSignIn,
  refreshToken: string,
): Effect.Effect<typeof RotatedPairSchema.Type | undefined> {
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: FIRST_PARTY_OAUTH_CLIENT_ID.IOS,
  });

  return HttpClient.execute(
    HttpClientRequest.post(`${sign.accountBaseUrl}${TOKEN_PATH}`, {
      body: HttpBody.raw(form.toString(), { contentType: FORM_CONTENT_TYPE }),
    }),
  ).pipe(
    Effect.flatMap((answer) => answer.text),
    Effect.map((answer) => Result.getOrUndefined(decodeRotatedPair(answer))),
    Effect.provide(sign.httpClient ?? FetchHttpClient.layer),
    Effect.timeout(RENEWAL_DEADLINE),
    Effect.orElseSucceed(() => undefined),
    Effect.catchDefect(() => Effect.succeed(undefined)),
  );
}

const renewedSignIn = /* @__PURE__ */ Effect.fnUntraced(function* (
  sign: ShareSignIn,
  vault: VaultTokens,
) {
  const pair = yield* rotatedPair(sign, vault.refreshToken);

  if (pair === undefined) return undefined;
  const { accountEmail, ...held } = vault;
  const accessToken = pair.access_token;
  const refreshToken = pair.refresh_token ?? vault.refreshToken;
  const now = yield* Clock.currentTimeMillis;

  yield* sign.keepRenewed({
    vaultText: vaultText(
      {
        ...held,
        accessToken,
        accessTokenExpiresAt: tokenExpiry(pair.expires_in, now),
        refreshToken,
      },
      accountEmail,
    ),
    accessToken,
    expiresAt: now + SHARE_TOKEN_LIFETIME_MS,
  });

  return accessToken;
});

export function shareSignInToken(sign: ShareSignIn): Effect.Effect<string | undefined> {
  if (sign.keptToken !== undefined) return Effect.succeed(sign.keptToken);

  const vault =
    sign.vaultText === undefined
      ? undefined
      : Result.getOrUndefined(decodeVaultTokens(sign.vaultText));

  return vault === undefined ? Effect.succeed(undefined) : renewedSignIn(sign, vault);
}
