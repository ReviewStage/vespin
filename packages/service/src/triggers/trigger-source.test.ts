import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Duration, Redacted } from "effect";
import { describe, it } from "vitest";
import { hmacVerifier } from "./trigger-source.js";

/**
 * What every signed delivery shares: an HMAC signature read in constant
 * time that fails closed. Synthetic secrets throughout.
 */

const BODY = new TextEncoder().encode('{"action":"created"}');

describe("an HMAC verifier", () => {
  const verify = hmacVerifier({ header: "X-Signature", encoding: "hex", prefix: "sha256=" });
  const secret = Redacted.make("synthetic-secret");
  const digest = createHmac("sha256", "synthetic-secret").update(BODY).digest("hex");

  it("refuses a digest without its prefix, cut short, or with no header", () => {
    assert.equal(verify({ headers: { "x-signature": digest } }, BODY, secret), false);
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest.slice(0, 32)}` } }, BODY, secret),
      false,
    );
    assert.equal(verify({ headers: {} }, BODY, secret), false);
  });

  it("refuses a blank secret, even over a digest made under it", () => {
    const madeUnder = createHmac("sha256", "  ").update(BODY).digest("hex");
    const signed = { headers: { "x-signature": `sha256=${madeUnder}` } };

    assert.equal(verify(signed, BODY, Redacted.make("  ")), false);
  });

  it("refuses a digest not spelled whole in its encoding", () => {
    assert.equal(verify({ headers: { "x-signature": `sha256=${digest}0` } }, BODY, secret), false);
    assert.equal(verify({ headers: { "x-signature": `sha256=${digest}zz` } }, BODY, secret), false);
  });

  it("holds a timestamped signature only within its tolerance of a finite clock, at a finite instant", () => {
    const signedAt = 1_800_000_000_000;

    const timed = hmacVerifier({
      header: "X-Signature",
      encoding: "hex",
      timestamp: {
        read: (request) => request.headers["x-timestamp"],
        instant: Number,
        signedAhead: (spelled) => `${spelled}.`,
        tolerance: Duration.minutes(5),
      },
    });

    const request = {
      headers: {
        "x-timestamp": String(signedAt),
        "x-signature": createHmac("sha256", "synthetic-secret")
          .update(`${signedAt}.`)
          .update(BODY)
          .digest("hex"),
      },
    };

    const unreadable = {
      headers: {
        "x-timestamp": "soon",
        "x-signature": createHmac("sha256", "synthetic-secret")
          .update("soon.")
          .update(BODY)
          .digest("hex"),
      },
    };

    assert.equal(timed(request, BODY, secret, signedAt + 60_000), true);
    assert.equal(timed(request, BODY, secret, signedAt + 6 * 60_000), false);
    assert.equal(timed(request, BODY, secret), false);
    assert.equal(timed(request, BODY, secret, Number.NaN), false);
    assert.equal(timed(unreadable, BODY, secret, signedAt), false);
  });
});
