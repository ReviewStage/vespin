import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fixedBearer } from "@repo/features";
import {
  TERMINAL_CONNECTION,
  terminalOutputEventSchema,
  terminalStateEventSchema,
} from "@repo/features/terminal-view";
import type { RunActionOutputAnswer } from "@repo/features/terminal-wire";
import { GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { composeTerminals } from "./compose-terminals.js";

const CONNECTION = "connection-fixture";

const readOutput = Schema.decodeUnknownSync(terminalOutputEventSchema);

const readState = Schema.decodeUnknownSync(terminalStateEventSchema);

function answered(run: string, text: string, at: number, running: boolean, code?: number) {
  const bytes = Buffer.from(text, "utf8");

  return {
    run,
    data: bytes.toString("base64"),
    at,
    next: at + bytes.length,
    more: false,
    running,
    ...(code === undefined ? undefined : { exited: { code } }),
  } satisfies RunActionOutputAnswer;
}

it.effect(
  "a cloud run tab shows the log with each line returned, and a rerun clears it and reads the new run from its tail",
  () =>
    Effect.gen(function* () {
      const asked: (number | undefined)[] = [];
      const shown: string[] = [];
      const states: { readonly state: string; readonly code?: number | undefined }[] = [];

      const answers = [
        answered("first", "one\ntwo\r\n", 0, true),
        answered("second", "stale", 9, true),
        answered("second", "three\n", 0, false, 2),
      ];

      const composed = yield* composeTerminals({
        kernel: {
          hostedServiceBaseUrl: "https://app.test",
          runMode: { sendsNetwork: true },
          emit: (kind, payload) => {
            if (kind === GATEWAY_EVENT.TERMINAL_OUTPUT) {
              shown.push(Buffer.from(readOutput(payload).data, "base64").toString("utf8"));
            }

            if (kind === GATEWAY_EVENT.TERMINAL_STATE) {
              const { state, code } = readState(payload);
              states.push({ state, code });
            }
          },
        },
        account: { capabilitiesActive: () => true, credential: fixedBearer("token-fixture") },
        client: {
          list: () => Effect.die("no list"),
          kill: () => Effect.die("no kill"),
          resume: () => Effect.die("no resume"),
          output: (_agentId, _terminalId, at) =>
            Effect.sync(() => {
              asked.push(at);

              return answers.shift() ?? answered("second", "", 6, false, 2);
            }),
        },
        openSocket: () => Effect.die("no socket"),
        sandboxOpened: () => Effect.succeed(true),
      });

      yield* composed.methods[GATEWAY_METHOD.TERMINALS_CONNECT]({
        connectionId: CONNECTION,
        agentId: "agent-fixture",
        terminalId: "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d",
        cols: 80,
        rows: 24,
      });
      yield* TestClock.adjust(Duration.seconds(4));

      assert.deepEqual(asked, [undefined, 9, undefined, 6]);
      assert.equal(shown.join(""), "one\r\ntwo\r\n\u001bcthree\r\n");
      assert.deepEqual(states.at(-1), { state: TERMINAL_CONNECTION.EXITED, code: 2 });
    }).pipe(Effect.scoped, Effect.provide(noNetwork)),
);
