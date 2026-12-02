import { Effect } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import { describe, expect, it } from "vitest";
import { feedbackProcedures, refusedPlatformProcedures } from "../act-port/index.js";
import { CLIENT_PARITY } from "./client-parity.js";

describe("CLIENT_PARITY", () => {
  it("offers on iOS no platform kind, which the iOS host refuses", () => {
    const answered = feedbackProcedures(
      HttpClient.make(() => Effect.die("Nothing is sent.")),
      "https://vespin.dev",
    );

    const refused = refusedPlatformProcedures();

    const offered = Object.entries(CLIENT_PARITY).flatMap(([kind, row]) =>
      kind in refused && !(kind in answered) && row.ios.offered ? [kind] : [],
    );

    expect(offered).toEqual([]);
  });
});
