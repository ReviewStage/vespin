import assert from "node:assert/strict";
import { test } from "vitest";
import { agentWarmable, agentWarmSayer } from "./agent-warm.js";
import { AGENT_MACHINE, AGENT_STATUS } from "./agent-wire.js";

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

test("an agent on a member's Mac is warmed, so its paused VM wakes while the chat is open", () => {
  const agent = {
    machine: AGENT_MACHINE.DEVICE,
    mac: { name: "Studio" },
    status: AGENT_STATUS.COMPLETED,
  };

  assert.equal(agentWarmable(agent), true);
});
