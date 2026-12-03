/**
 * sentry-line.test.ts -- a reported line reaches Sentry at the level its words and its try call for, as our own words alone.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { ReportAttributes } from "./effect/seams.js";
import { type SentryLineSink, sendLineToSentry } from "./sentry-line.js";

/** What a fake Sentry was sent, by the call it was sent through. */
const sentTo = (message: string, attributes?: ReportAttributes) => {
  const sent: { call: string; message: string; data: ReportAttributes }[] = [];

  const sink: SentryLineSink = {
    captureMessage: (line, context) => {
      sent.push({ call: "error", message: line, data: context.extra });

      return "event";
    },
    logger: {
      info: (line, data) => sent.push({ call: "info", message: line, data }),
      warn: (line, data) => sent.push({ call: "warn", message: line, data }),
    },
  };

  sendLineToSentry(sink, message, attributes);

  return sent;
};

it("sends a line only up to what its step said of itself, leaving what a command printed behind", () => {
  assert.deepEqual(sentTo("this Mac's host: could not install it: curl: (6) host not found"), [
    { call: "error", message: "this Mac's host: could not install it", data: {} },
  ]);
});
