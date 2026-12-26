import { hkdfSync } from "node:crypto";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { Config, Effect, Option, Redacted, Schema } from "effect";
import { AUTH_SECRET_ENVIRONMENT } from "../auth/auth-deployment.js";
import { signToken, verifyToken } from "../auth/signed-token.js";
import { HostedEnvironment } from "../environment.js";

export const GIT_CREDENTIAL_PATH = HOSTED_SERVICE_PATH.GIT_CREDENTIAL;

const BOX_TOKEN_PURPOSE = "sandbox-git-credential-v1";

const BOX_PROXY_TOKEN_PURPOSE = "sandbox-git-proxy-v1";

const BOX_KEY = {
  INFO: "vespin sandbox git credential key v1",
  BYTES: 32,
} as const;

const BoxClaimsJson = Schema.fromJsonString(
  Schema.Struct({
    session: Schema.String,
    name: Schema.String,
    running: Schema.String,
  }),
);

export type BoxClaims = typeof BoxClaimsJson.Type;

export interface BoxGitCredential {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

function boxKeyOf(secret: Redacted.Redacted): Redacted.Redacted<string> {
  const derived = hkdfSync(
    "sha256",
    String(Redacted.value(secret)),
    Buffer.alloc(0),
    BOX_KEY.INFO,
    BOX_KEY.BYTES,
  );

  return Redacted.make(Buffer.from(derived).toString("base64url"));
}

export const boxGitCredentialKey: Effect.Effect<Option.Option<Redacted.Redacted<string>>> =
  Config.option(Config.Redacted(AUTH_SECRET_ENVIRONMENT.SESSION_SECRET)).pipe(
    Effect.map(Option.filter((secret) => String(Redacted.value(secret)).trim() !== "")),
    Effect.map(Option.map(boxKeyOf)),
    Effect.orElseSucceed(() => Option.none()),
  );

const tokenFor =
  (purpose: string) =>
  (key: Redacted.Redacted<string>, claims: BoxClaims): Redacted.Redacted<string> =>
    Redacted.make(signToken(key, purpose, Schema.encodeSync(BoxClaimsJson)(claims)));

const claimsFor =
  (purpose: string) =>
  (key: Redacted.Redacted<string>, token: string): BoxClaims | undefined => {
    const claims = verifyToken(key, purpose, token);

    if (claims === undefined) return undefined;

    return Option.getOrUndefined(Schema.decodeUnknownOption(BoxClaimsJson)(claims));
  };

export const boxGitCredentialToken = tokenFor(BOX_TOKEN_PURPOSE);

export const boxGitCredentialClaims = claimsFor(BOX_TOKEN_PURPOSE);

export const boxGitProxyToken = tokenFor(BOX_PROXY_TOKEN_PURPOSE);

export const boxGitProxyClaims = claimsFor(BOX_PROXY_TOKEN_PURPOSE);

export const boxGitCredential = (
  claims: BoxClaims,
): Effect.Effect<BoxGitCredential | undefined, never, HostedEnvironment> =>
  Effect.gen(function* () {
    const { deploymentOrigin: origin } = yield* HostedEnvironment;
    const key = yield* boxGitCredentialKey;

    if (origin === undefined || Option.isNone(key)) {
      yield* Effect.logWarning(
        "a sandbox's git credential helper was not set up: the deployment has no origin or no session secret",
      );

      return undefined;
    }

    return {
      url: new URL(GIT_CREDENTIAL_PATH, origin).href,
      token: boxGitCredentialToken(key.value, claims),
    };
  });
