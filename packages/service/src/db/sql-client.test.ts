import { Duplex } from "node:stream";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Reactivity from "effect/reactivity/Reactivity";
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

function answersOneRow(value: string): () => Duplex {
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
          else if (type === "S") server.push(READY);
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
    const rows = yield* client<{ readonly parts: string }>`select parts from comms.messages`;

    expect(rows.map((row) => row.parts.length)).toEqual([PARTS_BYTES]);
  }).pipe(Effect.scoped, Effect.provide(Reactivity.layer)),
);
