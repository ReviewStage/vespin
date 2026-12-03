// signed-token.ts -- the one signed `<claims>.<signature>` token behind a page link and a preview link.
import { createHmac, timingSafeEqual } from "node:crypto";
import { Redacted } from "effect";

function signatureOf(key: Redacted.Redacted, purpose: string, claims: string): string {
  return createHmac("sha256", Redacted.value(key))
    .update(`${purpose}.${claims}`)
    .digest("base64url");
}

/** Whether two texts are equal, compared in constant time for equal lengths. */
export function sameText(offered: string, held: string): boolean {
  const left = Buffer.from(offered);
  const right = Buffer.from(held);

  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Signs a claims text under a key for one purpose. Note that the purpose is
 * signed but never carried, so a token minted for one purpose reads as
 * invalid under another, and that the token's bytes are what every link
 * already issued holds, so they must never change.
 */
export function signToken(key: Redacted.Redacted, purpose: string, claims: string): string {
  const body = Buffer.from(claims).toString("base64url");

  return `${body}.${signatureOf(key, purpose, body)}`;
}

/** The claims text a token carries, or undefined where it is malformed or its signature is not the key's for this purpose. */
export function verifyToken(
  key: Redacted.Redacted,
  purpose: string,
  token: string,
): string | undefined {
  const [body, signature, ...rest] = token.split(".");

  if (body === undefined || signature === undefined || rest.length > 0) return undefined;

  if (!sameText(signature, signatureOf(key, purpose, body))) return undefined;

  return Buffer.from(body, "base64url").toString("utf8");
}
