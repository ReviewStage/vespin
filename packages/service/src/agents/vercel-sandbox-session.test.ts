import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Sandbox } from "@repo/sandbox";
import { Effect } from "effect";
import { runnerSandboxApi } from "../testing/runner-sandbox-fake.js";

const CREATE_ASK = {
  name: "luke-native-fixture",
  from: { image: "agent-image:fixture" },
  tags: {},
  vcpus: 2,
  env: {},
} as const;

const commandStarted = Effect.gen(function* () {
  const fake = runnerSandboxApi();
  const api = yield* Effect.provide(Effect.service(Sandbox), fake.layer);
  const opened = yield* api.create(CREATE_ASK);
  const ref = { name: opened.name, running: opened.running };
  const commandId = yield* api.start(ref, { command: "node", args: ["runner.js"], sudo: false });
  const command = fake.commands.find((each) => each.id === commandId);
  assert.ok(command !== undefined);

  return { fake, api, ref, command };
});

it.effect(
  "a command that died is said by the tail of its stderr, every secret it was handed and every token-shaped run redacted, and one that printed nothing by none",
  () =>
    Effect.gen(function* () {
      const { api, ref, command } = yield* commandStarted;
      command.exitCode = 1;
      command.stderr = `agent-runner: RunnerFailed: was sk-ant-oat01-abcdefghijklmnopqrstuvwxyz0123\nbearer was a/b+c\n`;
      const silent = yield* commandStarted;
      silent.command.exitCode = 1;

      assert.equal(
        yield* api.commandStderrTail(ref, command.id, ["a/b+c"]),
        "agent-runner: RunnerFailed: was [redacted] bearer was [redacted]",
      );
      assert.equal(yield* silent.api.commandStderrTail(silent.ref, silent.command.id), undefined);
    }),
);
