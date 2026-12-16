import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { IOS_UPDATES_PUBLISHER } from "@repo/features/ios-updates-wire";
import { Effect, Option } from "effect";
import type { PublisherKeys } from "../ios-updates/publisher-token.js";

export const PUBLISHER_KEY_ID = "actions-key";

export const PUBLISHER_NOW_SECONDS = 1_800_000_000;

type PublisherClaims = Readonly<Record<string, string | number | readonly string[]>>;

type TokenHeader = Readonly<Record<string, string>>;

export interface PublisherSigner {
  readonly keys: PublisherKeys;
  readonly publicKey: KeyObject;
  readonly mint: (claims?: PublisherClaims, header?: TokenHeader) => string;
  readonly mintWith: (
    privateKey: KeyObject,
    claims?: PublisherClaims,
    header?: TokenHeader,
  ) => string;
}

function segment(value: PublisherClaims | TokenHeader): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function rsaKeyPair(): { readonly publicKey: KeyObject; readonly privateKey: KeyObject } {
  return generateKeyPairSync("rsa", { modulusLength: 2048 });
}

function pinnedPublisherClaims() {
  return {
    iss: IOS_UPDATES_PUBLISHER.OIDC_ISSUER,
    aud: IOS_UPDATES_PUBLISHER.OIDC_AUDIENCE,
    iat: PUBLISHER_NOW_SECONDS - 10,
    nbf: PUBLISHER_NOW_SECONDS - 10,
    exp: PUBLISHER_NOW_SECONDS + 300,
    repository: IOS_UPDATES_PUBLISHER.REPOSITORY,
    ref: IOS_UPDATES_PUBLISHER.REF,
    job_workflow_ref: IOS_UPDATES_PUBLISHER.JOB_WORKFLOW_REF,
    sha: "0123456789abcdef0123456789abcdef01234567",
    run_id: "42",
    event_name: "push",
  } satisfies PublisherClaims;
}

export function publisherSigner(): PublisherSigner {
  const { publicKey, privateKey } = rsaKeyPair();

  const mintWith: PublisherSigner["mintWith"] = (key, claims = {}, header = {}) => {
    const signed = `${segment({ alg: "RS256", typ: "JWT", kid: PUBLISHER_KEY_ID, ...header })}.${segment({ ...pinnedPublisherClaims(), ...claims })}`;

    return `${signed}.${sign("RSA-SHA256", Buffer.from(signed, "utf8"), key).toString("base64url")}`;
  };

  return {
    publicKey,
    keys: (keyId) =>
      Effect.succeed(keyId === PUBLISHER_KEY_ID ? Option.some(publicKey) : Option.none()),
    mint: (claims, header) => mintWith(privateKey, claims, header),
    mintWith,
  };
}
