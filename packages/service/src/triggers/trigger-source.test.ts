import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Redacted } from "effect";
import { describe, it } from "vitest";
import { hmacVerifier } from "./trigger-source.js";

/**
 * What every trigger source shares: an HMAC signature read in constant time
 * that fails closed. Synthetic secrets throughout.
 */

const BODY = new TextEncoder().encode('{"action":"created"}');

describe("an HMAC verifier", () => {
  const verify = hmacVerifier({ header: "X-Signature", encoding: "hex", prefix: "sha256=" });
  const secret = Redacted.make("synthetic-secret");
  const digest = createHmac("sha256", "synthetic-secret").update(BODY).digest("hex");

  it("takes the digest of the body's own bytes under its prefix, the header named in any case", () => {
    assert.equal(verify({ headers: { "x-signature": `sha256=${digest}` } }, BODY, secret), true);
  });

  it("refuses a digest without its prefix, cut short, under a blank secret, or with no header", () => {
    assert.equal(verify({ headers: { "x-signature": digest } }, BODY, secret), false);
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest.slice(0, 32)}` } }, BODY, secret),
      false,
    );
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest}` } }, BODY, Redacted.make("")),
      false,
    );
    assert.equal(verify({ headers: {} }, BODY, secret), false);
  });
});
