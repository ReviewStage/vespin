import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { Viewer } from "@repo/wire";
import { Duration, Redacted } from "effect";
import { describe, it } from "vitest";
import { hmacVerifier } from "./trigger-source.js";

const BODY = new TextEncoder().encode('{"action":"created"}');

describe("an HMAC verifier", () => {
  const verify = hmacVerifier({
    source: "sentry",
    header: "X-Signature",
    encoding: "hex",
    prefix: "sha256=",
  });

  const secret = Redacted.make("synthetic-secret");
  const viewer = Viewer.cases.Webhook.make({ source: "sentry" });
  const digest = createHmac("sha256", "synthetic-secret").update(BODY).digest("hex");

  it("names the webhook's source, and nothing of its secret, where the signature holds", () => {
    const signed = { headers: { "x-signature": `sha256=${digest}` } };

    assert.deepEqual(verify(signed, BODY, secret), viewer);
  });

  it("refuses a digest without its prefix, cut short, or with no header", () => {
    assert.equal(verify({ headers: { "x-signature": digest } }, BODY, secret), undefined);
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest.slice(0, 32)}` } }, BODY, secret),
      undefined,
    );
    assert.equal(verify({ headers: {} }, BODY, secret), undefined);
  });

  it("refuses a blank secret, even over a digest made under it", () => {
    const madeUnder = createHmac("sha256", "  ").update(BODY).digest("hex");
    const signed = { headers: { "x-signature": `sha256=${madeUnder}` } };

    assert.equal(verify(signed, BODY, Redacted.make("  ")), undefined);
  });

  it("refuses a digest not spelled whole in its encoding", () => {
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest}0` } }, BODY, secret),
      undefined,
    );
    assert.equal(
      verify({ headers: { "x-signature": `sha256=${digest}zz` } }, BODY, secret),
      undefined,
    );
  });

  it("holds a timestamped signature only within its tolerance of a finite clock, at a finite instant", () => {
    const signedAt = 1_800_000_000_000;

    const timed = hmacVerifier({
      source: "sentry",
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

    assert.deepEqual(timed(request, BODY, secret, signedAt + 60_000), viewer);
    assert.equal(timed(request, BODY, secret, signedAt + 6 * 60_000), undefined);
    assert.equal(timed(request, BODY, secret), undefined);
    assert.equal(timed(request, BODY, secret, Number.NaN), undefined);
    assert.equal(timed(unreadable, BODY, secret, signedAt), undefined);
  });
});
