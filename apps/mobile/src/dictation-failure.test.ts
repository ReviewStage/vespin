import { FAILURE_KIND } from "@repo/features/shown-failure";
import { expect, it } from "vitest";
import { DICTATION_STEP, dictationFailureReport } from "./dictation-failure.js";

const WORDS = "Ship the secret launch";

it.each([DICTATION_STEP.TRANSCRIBE, DICTATION_STEP.SEND])(
  "reports a thrown %s by its codes, without the dictated words",
  (step) => {
    const cause = Object.assign(
      new Error(`Expected a number, got ${WORDS}`, {
        cause: Object.assign(new TypeError(WORDS), { status: 500, text: WORDS }),
      }),
      { code: "ERR_DECODE", input: { text: WORDS } },
    );

    const report = dictationFailureReport(step, cause, undefined);

    expect(JSON.stringify(report)).not.toContain(WORDS);
    expect(report).toMatchObject({ kind: FAILURE_KIND.UNEXPECTED, act: step });
    expect(report.cause).toEqual({
      name: "Error",
      code: "ERR_DECODE",
      cause: { name: "TypeError", status: 500 },
    });
  },
);

it("keeps what the microphone said went wrong", () => {
  const cause = new Error("no input device");

  expect(dictationFailureReport(DICTATION_STEP.OPEN_MICROPHONE, cause, undefined).cause).toBe(
    cause,
  );
});
