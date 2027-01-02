import { Duplex } from "node:stream";
import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Fiber } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
import { TestClock } from "effect/testing";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { webPgClient } from "./sql-client.js";

const TEXT_TYPE = 25;

const BINARY_FORMAT = 1;

const PARTS_BYTES = 17 * 1024 ** 2;

function message(type: string, body: Buffer): Buffer {
  const header = Buffer.alloc(5);
  header.write(type, 0, "latin1");
  header.writeInt32BE(body.length + 4, 1);

  return Buffer.concat([header, body]);
}

function int16(value: number): Buffer {
  const bytes = Buffer.alloc(2);
  bytes.writeInt16BE(value);

  return bytes;
}

function int32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32BE(value);

  return bytes;
}

const READY = message("Z", Buffer.from("I"));

const ROW_DESCRIPTION = message(
  "T",
  Buffer.concat([
    int16(1),
    Buffer.from("parts\0"),
    int32(0),
    int16(0),
    int32(TEXT_TYPE),
    int16(-1),
    int32(-1),
    int16(BINARY_FORMAT),
  ]),
);

function answersOneRow(
  value: string,
  onSync: (answer: () => void) => void = (answer) => answer(),
): () => Duplex {
  const row = message("D", Buffer.concat([int16(1), int32(value.length), Buffer.from(value)]));
  const selected = message("C", Buffer.from("SELECT 1\0"));

  return () => {
    let pending = Buffer.alloc(0);
    let started = false;

    const server: Duplex = new Duplex({
      read: () => undefined,
      write: (chunk: Buffer, _encoding, done) => {
        pending = Buffer.concat([pending, chunk]);

        if (!started && pending.length >= 4) {
          const length = pending.readInt32BE(0);

          if (pending.length < length) return done();
          pending = pending.subarray(length);
          started = true;
          server.push(Buffer.concat([message("R", int32(0)), READY]));
        }

        while (started && pending.length >= 5) {
          const type = String.fromCharCode(pending[0] ?? 0);
          const length = pending.readInt32BE(1);

          if (pending.length < length + 1) break;
          const body = pending.subarray(5, length + 1);
          pending = pending.subarray(length + 1);

          if (type === "P") server.push(message("1", Buffer.alloc(0)));
          else if (type === "B") server.push(message("2", Buffer.alloc(0)));
          else if (type === "C") server.push(message("3", Buffer.alloc(0)));
          else if (type === "D" && body[0] === "S".charCodeAt(0)) {
            server.push(Buffer.concat([message("t", int16(0)), ROW_DESCRIPTION]));
          } else if (type === "D") server.push(ROW_DESCRIPTION);
          else if (type === "E") server.push(Buffer.concat([row, selected]));
          else if (type === "S") onSync(() => server.push(READY));
          else if (type === "Q")
            server.push(Buffer.concat([ROW_DESCRIPTION, row, selected, READY]));
          else if (type === "X") server.push(null);
        }

        return done();
      },
    });

    return server;
  };
}

it.effect("reads a stored row past 16 MiB, as a long turn's open message grows", () =>
  Effect.gen(function* () {
    const parts = "a".repeat(PARTS_BYTES);
    const client = yield* webPgClient({ stream: answersOneRow(parts) });
    const rows = yield* client<{ readonly parts: string }>`select parts from messages`;

    expect(rows.map((row) => row.parts.length)).toEqual([PARTS_BYTES]);
  }).pipe(Effect.scoped, Effect.provide(Reactivity.layer)),
);

it.effect("a query reports its time, and a slow one names its statement and never its values", () =>
  Effect.gen(function* () {
    const secret = "fixture-member-words";
    const inlined = "fixture-inlined-words";

    const ranFor = Effect.fnUntraced(function* (millis: number) {
      const asked = yield* Deferred.make<() => void>();

      const stream = answersOneRow(secret, (answer) => {
        Deferred.doneUnsafe(asked, Effect.succeed(answer));
      });

      const client = yield* webPgClient({ stream });

      const running = yield* Effect.forkChild(
        client`select "title" from "task" join "agent" on true where "title" = ${secret} or "title" = '${client.literal(inlined)}' or "title" = 'from "${client.literal(inlined)}"'`,
      );

      const answer = yield* Deferred.await(asked);
      yield* TestClock.adjust(millis);
      answer();
      yield* Fiber.join(running);
    }, Effect.scoped);

    const seen = yield* sentTelemetry(
      Effect.andThen(ranFor(250), ranFor(251)).pipe(
        Effect.annotateLogs({ procedure: "tasks.list", traceId: "fixture-trace" }),
        Effect.provide(Reactivity.layer),
      ),
    );

    expect(seen.metrics("app.db.query_ms")).toEqual([
      { value: 250, unit: "millisecond", attributes: { operation: "select" } },
      { value: 251, unit: "millisecond", attributes: { operation: "select" } },
    ]);
    expect(seen.metrics("app.db.pool.wait_ms")).toHaveLength(2);
    expect(seen.warnings).toEqual([
      {
        message: "a database query ran slow",
        statement: "select task, agent",
        queryMs: 251,
        procedure: "tasks.list",
        traceId: "fixture-trace",
      },
    ]);
    expect(seen.text).not.toContain(secret);
    expect(seen.text).not.toContain(inlined);
  }),
);
