import { EXCESS_KEYS, unparsedWire } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { getVercelOidcTokenSync } from "@vercel/oidc";
import { Result, Schema } from "effect";

const OidcClaimsSchema = Schema.Struct({ project_id: Schema.String, owner_id: Schema.String });

const readClaims = readEither(OidcClaimsSchema, { excess: EXCESS_KEYS.DROP });

function claimsOf(token: string): typeof OidcClaimsSchema.Type {
  const payload = token.split(".")[1] ?? "";
  const decoded = Result.try(() => JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
  const claims = Result.isSuccess(decoded) ? readClaims(unparsedWire(decoded.success)) : decoded;

  if (Result.isFailure(claims)) throw new Error("the deployment's token names no project");

  return claims.success;
}

export function deploymentCredential() {
  return {
    get token(): string {
      return getVercelOidcTokenSync();
    },
    get teamId(): string {
      return claimsOf(getVercelOidcTokenSync()).owner_id;
    },
    get projectId(): string {
      return claimsOf(getVercelOidcTokenSync()).project_id;
    },
  };
}
