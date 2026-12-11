import { FIRST_PARTY_OAUTH_CLIENT_ID } from "@repo/features/oauth-client-ids";
import { Clock, Effect, type Layer, Option, Result, Schema } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import { AccountClient } from "./client.js";

export const SHARE_TOKEN_LIFETIME_MS = 50 * 60 * 1000;

const VaultTokensSchema = Schema.Struct({
  accessToken: Schema.String,
  refreshToken: Schema.String,
  sessionToken: Schema.optionalKey(Schema.String),
  accountEmail: Schema.String,
});

type VaultTokens = typeof VaultTokensSchema.Type;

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

const renewedSignIn = /* @__PURE__ */ Effect.fnUntraced(function* (
  sign: ShareSignIn,
  vault: VaultTokens,
) {
  const client = new AccountClient({
    baseUrl: sign.accountBaseUrl,
    clientId: FIRST_PARTY_OAUTH_CLIENT_ID.IOS,
    ...(sign.httpClient === undefined ? undefined : { httpClient: sign.httpClient }),
  });

  const renewed = yield* Effect.option(client.refresh(vault.refreshToken));

  if (Option.isNone(renewed)) return undefined;
  const { accountEmail, ...held } = vault;
  const now = yield* Clock.currentTimeMillis;
  const { accessToken } = renewed.value;

  yield* sign.keepRenewed({
    vaultText: vaultText({ ...held, ...renewed.value }, accountEmail),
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
