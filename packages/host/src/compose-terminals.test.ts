import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { fixedBearer } from "@repo/features";
import {
  TERMINAL_CONNECTION,
  terminalOutputEventSchema,
  terminalStateEventSchema,
} from "@repo/features/terminal-view";
import type { RunActionOutputAnswer } from "@repo/features/terminal-wire";
import { GATEWAY_CLIENT_ROLE, GATEWAY_EVENT, GATEWAY_METHOD } from "@repo/gateway";
import { noNetwork } from "@repo/wire/testing";
import { Duration, Effect, Schema } from "effect";
import { TestClock } from "effect/testing";
import { composeTerminals } from "./compose-terminals.js";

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

const followedFor = (answers: RunActionOutputAnswer[], after: Duration.Duration) =>
  Effect.gen(function* () {
    const asked: (number | undefined)[] = [];
    const shown: string[] = [];
    const states: { readonly state: string; readonly code?: number | undefined }[] = [];
    const last = answers.at(-1);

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
            const next = answers.shift();

            if (next !== undefined) return next;
            assert.ok(last !== undefined);

            return { ...last, data: "", at: last.next };
          }),
      },
      openSocket: () => Effect.die("no socket"),
      sandboxOpened: () => Effect.succeed(true),
    });

    const connect = composed.methods[GATEWAY_METHOD.TERMINALS_CONNECT];
    assert.ok(connect !== undefined);
    yield* connect(
      {
        connectionId: "connection-fixture",
        agentId: "agent-fixture",
        terminalId: "8b3c7a1e-2f4d-4c6b-9e0a-1d2f3a4b5c6d",
        cols: 80,
        rows: 24,
      },
      { client: { clientId: "panel-fixture", role: GATEWAY_CLIENT_ROLE.OPERATOR } },
    );
    yield* TestClock.adjust(after);

    return { asked, shown: shown.join(""), states };
  }).pipe(Effect.scoped, Effect.provide(noNetwork));

it.effect("an answer whose bytes do not decode is read again from the same place", () =>
  Effect.gen(function* () {
    const { asked, shown } = yield* followedFor(
      [
        answered("first", "one\n", 0, true),
        { ...answered("first", "two\n", 4, true), data: "not base64!" },
        answered("first", "two\n", 4, true),
      ],
      Duration.millis(2_500),
    );

    assert.deepEqual(asked.slice(0, 3), [undefined, 4, 4]);
    assert.equal(shown, "one\ntwo\n");
  }),
);

it.effect("a rerun clears the tab and reads the new run from its tail", () =>
  Effect.gen(function* () {
    const { asked, shown } = yield* followedFor(
      [
        answered("first", "one\n", 0, true),
        answered("second", "stale", 4, true),
        answered("second", "fresh\n", 0, true),
      ],
      Duration.millis(1_500),
    );

    assert.deepEqual(asked, [undefined, 4, undefined]);
    assert.equal(shown, "one\n\u001bcfresh\n");
  }),
);

it.effect("a rerun that ended before the next read reports its own exit status", () =>
  Effect.gen(function* () {
    const { states } = yield* followedFor(
      [
        answered("first", "one\n", 0, false, 1),
        answered("second", "two\n", 4, false, 2),
        answered("second", "two\n", 0, false, 2),
      ],
      Duration.seconds(4),
    );

    assert.deepEqual(states.at(-1), { state: TERMINAL_CONNECTION.EXITED, code: 2 });
  }),
);
