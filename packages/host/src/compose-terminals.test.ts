import { expect, it } from "@effect/vitest";
import { fixedBearer } from "@repo/features";
import {
  TERMINAL_CONNECTION,
  TERMINAL_REFUSAL,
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

type Read = RunActionOutputAnswer | { readonly failure: typeof TERMINAL_REFUSAL.NOT_FOUND };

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

const followedFor = (
  respond: (at: number | undefined, call: number) => Read,
  after: Duration.Duration,
) =>
  Effect.gen(function* () {
    const shown: string[] = [];
    const states: { readonly state: string; readonly code?: number | undefined }[] = [];
    let calls = 0;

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
        output: (_agentId, _terminalId, at) => Effect.sync(() => respond(at, calls++)),
      },
      openSocket: () => Effect.die("no socket"),
      sandboxOpened: () => Effect.succeed(true),
    });

    const connect = composed.methods[GATEWAY_METHOD.TERMINALS_CONNECT];

    if (connect === undefined) return yield* Effect.die("the terminals take no connect");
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

    return { shown: shown.join(""), states };
  }).pipe(Effect.scoped, Effect.provide(noNetwork));

function rerun(gap: number): (at: number | undefined, call: number) => Read {
  return (at, call) => {
    if (call === 0) return answered("first", "one\n", 0, true);

    if (call <= gap) return { failure: TERMINAL_REFUSAL.NOT_FOUND };

    if (at === undefined) return answered("second", "fresh\n", 0, true);

    return at === 4 ? answered("second", "stale", 4, true) : answered("second", "", at, true);
  };
}

it.effect("a log's bare line feeds reach a cloud run tab as returns and line feeds", () =>
  Effect.gen(function* () {
    const { shown } = yield* followedFor(
      () => answered("first", "one\ntwo\r\nthree\n", 0, true),
      Duration.millis(500),
    );

    expect(shown).toBe("one\r\ntwo\r\nthree\r\n");
  }),
);

it.effect.each([
  ["at once", 0],
  ["after its folder was briefly missing", 2],
] as const)("a rerun seen %s clears the tab and reads the new run from its tail", ([, gap]) =>
  Effect.gen(function* () {
    const { shown } = yield* followedFor(rerun(gap), Duration.seconds(6));

    expect(shown).toBe("one\r\n\u001bcfresh\r\n");
  }),
);

it.effect("a rerun that ended before the next read reports its own exit status", () =>
  Effect.gen(function* () {
    const { states } = yield* followedFor(
      (at, call) =>
        call === 0
          ? answered("first", "one\n", 0, false, 1)
          : answered("second", at === undefined ? "two\n" : "", at ?? 0, false, 2),
      Duration.seconds(8),
    );

    expect(states.at(-1)).toEqual({ state: TERMINAL_CONNECTION.EXITED, code: 2 });
  }),
);
