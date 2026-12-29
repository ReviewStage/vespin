import { expect, test } from "vitest";
import { keptFirst } from "./kept-first.js";

type Answer = { readonly from: string } | { readonly failure: string };

const HELD: Answer = { from: "device" };

const SERVED: Answer = { from: "service" };

const FAILURE: Answer = { failure: "unanswered" };

async function drawn(kept: Answer, served: Answer) {
  const answers: Answer[] = [];
  let failed = false;

  try {
    const read = keptFirst({
      kept: () => Promise.resolve(kept),
      served: () => Promise.resolve(served),
    });

    for await (const answer of read) answers.push(answer);
  } catch {
    failed = true;
  }

  return { answers, failed };
}

test.each([
  { name: "both", kept: HELD, served: SERVED, answers: [HELD, SERVED], failed: false },
  { name: "the service alone", kept: FAILURE, served: SERVED, answers: [SERVED], failed: false },
  { name: "the device alone", kept: HELD, served: FAILURE, answers: [HELD], failed: true },
  { name: "neither", kept: FAILURE, served: FAILURE, answers: [FAILURE], failed: false },
])(
  "answered by $name, a read draws what it was answered and fails only over the device's",
  async ({ kept, served, answers, failed }) => {
    expect(await drawn(kept, served)).toEqual({ answers, failed });
  },
);

test("a read the service answers first is drawn without waiting on the device", async () => {
  const read = keptFirst<Answer>({
    kept: () => new Promise(() => undefined),
    served: () => Promise.resolve(SERVED),
  });

  const answers: Answer[] = [];

  for await (const answer of read) answers.push(answer);

  expect(answers).toEqual([SERVED]);
});
