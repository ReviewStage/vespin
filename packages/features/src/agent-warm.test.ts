import assert from "node:assert/strict";
import { test } from "vitest";
import { agentWarmSayer } from "./agent-warm.js";

/** Lets every promise already settled run on, as far as the sayer's chain reaches. */
async function drained(): Promise<void> {
  for (let step = 0; step < 10; step += 1) await Promise.resolve();
}

test("a warm word goes only once the one before it was answered, and one that failed holds up none after it", async () => {
  const say = agentWarmSayer();
  const said: string[] = [];
  const answers: (() => void)[] = [];

  const word = (name: string) => () => {
    said.push(name);

    return new Promise<void>((resolve) => {
      answers.push(resolve);
    });
  };

  say(() => {
    said.push("refused");

    return Promise.reject(new Error("unreached"));
  });
  say(word("shown"));
  say(word("hidden"));

  await drained();
  assert.deepEqual(said, ["refused", "shown"]);

  answers[0]?.();
  await drained();
  assert.deepEqual(said, ["refused", "shown", "hidden"]);
});
