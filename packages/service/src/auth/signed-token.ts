import { createHmac, timingSafeEqual } from "node:crypto";
import { type Option, Redacted, Schema } from "effect";

function signatureOf(key: Redacted.Redacted, purpose: string, claims: string): string {
  return createHmac("sha256", Redacted.value(key))
    .update(`${purpose}.${claims}`)
    .digest("base64url");
}

export function sameText(offered: string, held: string): boolean {
  const left = Buffer.from(offered);
  const right = Buffer.from(held);

  return left.length === right.length && timingSafeEqual(left, right);
}

export function signToken(key: Redacted.Redacted, purpose: string, claims: string): string {
  const body = Buffer.from(claims).toString("base64url");

  return `${body}.${signatureOf(key, purpose, body)}`;
}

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

export function verifiedClaims<Claims>(
  key: Redacted.Redacted,
  purpose: string,
  claims: Schema.Codec<Claims, string>,
  token: string,
): Option.Option<Claims> {
  return Schema.decodeUnknownOption(claims)(verifyToken(key, purpose, token));
}
