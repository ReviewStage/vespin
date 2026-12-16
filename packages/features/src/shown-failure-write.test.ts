import { expect, it } from "vitest";
import { HostedUnanswered } from "./hosted-link.js";
import {
  FAILURE_KIND,
  refusedAnswer,
  type ShownFailureSentry,
  sendShownFailure,
  writeFailureReport,
} from "./shown-failure.js";

const SIGNED_IN = {
  network: { online: true },
  account: { status: "signed-in" },
} as const;

it("reports a write iOS showed as failed with the shared words: an unanswered one as an error line and an issue, a refused answer as a warning line naming only its failure", () => {
  const lines: { level: string; message: string; attributes: unknown }[] = [];
  const issues: Error[] = [];

  const sentry: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error);

      return "";
    },
    logger: {
      warn: (message, attributes) => lines.push({ level: "warn", message, attributes }),
      error: (message, attributes) => lines.push({ level: "error", message, attributes }),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "0".repeat(32) }) }),
  };

  const unanswered = new TypeError("Network request failed");
  sendShownFailure(
    sentry,
    writeFailureReport({ cause: unanswered, kind: FAILURE_KIND.UNEXPECTED }, SIGNED_IN),
  );
  const answer = { failure: "not_found", agent: { name: "Quarterly numbers", status: "running" } };
  sendShownFailure(sentry, writeFailureReport(refusedAnswer(answer), SIGNED_IN));

  expect(lines).toEqual([
    {
      level: "error",
      message: "A failure was shown on act: TypeError",
      attributes: {
        "failure.surface": "act",
        "failure.kind": "unexpected",
        "failure.code": "TypeError",
        "error.name": "TypeError",
        "error.message": "Network request failed",
        "app.online": true,
        "app.account": "signed-in",
      },
    },
    {
      level: "warn",
      message: "A failure was shown on act: not_found",
      attributes: {
        "failure.surface": "act",
        "failure.kind": "refused",
        "failure.code": "not_found",
        "error.code": "not_found",
        "app.online": true,
        "app.account": "signed-in",
      },
    },
  ]);
  expect(issues.map((issue) => issue.name)).toEqual(["TypeError"]);
});

it("reports a failure the service refused as needing an update as a warning line, never an issue, even once the app no longer reads that it needs one", () => {
  const lines: string[] = [];
  const issues: Error[] = [];

  const sentry: ShownFailureSentry = {
    captureException: (error) => {
      issues.push(error);

      return "";
    },
    logger: {
      warn: () => lines.push("warn"),
      error: () => lines.push("error"),
    },
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "0".repeat(32) }) }),
  };

  const refused = new HostedUnanswered({ code: "host-upgrade-needed", status: 426 });

  sendShownFailure(
    sentry,
    writeFailureReport({ cause: refused, kind: FAILURE_KIND.UNEXPECTED }, SIGNED_IN),
  );

  expect(lines).toEqual(["warn"]);
  expect(issues).toEqual([]);
});
