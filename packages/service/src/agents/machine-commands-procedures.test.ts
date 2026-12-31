import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAttachmentBlobTombstones } from "@repo/database/models/attachment-blob-tombstones";
import {
  claimMachineCommand,
  macListeningSince,
  queueMachineCommand,
  withdrawMachineCommand,
} from "@repo/database/models/machine-command-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import {
  COMPUTER_ACTION,
  MACHINE_COMMAND_KIND,
  type MachineCommand,
} from "@repo/features/machine-command-wire";
import { mp4Bytes } from "@repo/wire/testing";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { purgeAttachmentBlobs } from "../storage/attachment-blob-purge.js";
import { readMachineRecording } from "../storage/machine-recordings.js";
import { type MemoryBlobStore, memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { machineCommandsProcedures } from "./machine-commands-procedures.js";

const ORIGIN = "https://app.test";
const MACHINE_COMMANDS = "/api/mac-commands";
const CLAIM = "/api/mac-commands/claim";
const RECORDING = "/api/mac-commands/recording";
const LISTENING = "/api/mac-commands/listening";
const JSON_TYPE = "application/json";

const COMMAND: MachineCommand = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: MACHINE_COMMAND_KIND.SHELL,
  command: "git status",
  timeoutSeconds: 60,
};

const STALE_KINDS = "shell,browser";

interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

function refused(status: number, error: string): Bytes {
  return {
    status,
    contentType: JSON_TYPE,
    cacheControl: null,
    text: JSON.stringify({ error }),
  };
}

function request(
  init: { method?: string; userId?: string; cookie?: boolean; body?: string; path?: string } = {},
): Request {
  const headers: Record<string, string> = {};

  if (init.userId !== undefined) headers.authorization = `Bearer ${init.userId}`;

  if (init.cookie === true) headers.cookie = "session=s1";

  if (init.body !== undefined) headers["content-type"] = JSON_TYPE;
  const url = new URL(init.path ?? MACHINE_COMMANDS, ORIGIN);

  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body === undefined ? undefined : { body: init.body }),
  });
}

const bytes = (incoming: Request, blobs: MemoryBlobStore = memoryBlobStore()) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      blobs.layer,
    );

    const context = yield* Effect.context<SqlClient.SqlClient>().pipe(Effect.provide(services));

    const handle = hostedFetchAsClient({
      machineCommands: machineCommandsProcedures({
        resolveUserId: (asked) =>
          Effect.succeed(
            Option.fromNullishOr(
              asked.headers.get("authorization")?.match(/^Bearer (user-.+)$/u)?.[1] ??
                (asked.headers.has("cookie") ? "user-cookie" : undefined),
            ),
          ),
      }),
    });

    // SAFETY: the procedures yield the database and the clock alone, which is all a test provides of the web runtime's services.
    const webServices = context as Context.Context<WebServices>;
    const response = yield* Effect.promise(() => handle(incoming, webServices));

    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      cacheControl: response.headers.get("cache-control"),
      text: yield* Effect.promise(() => response.text()),
    } satisfies Bytes;
  });

const account = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  });

it.layer(getTestDB())("a command run on the developer's Mac", (it) => {
  it.effect(
    "only the Mac's bearer is read, never a cookie, and before anything the body says",
    () =>
      Effect.gen(function* () {
        const invalidToken = refused(HOSTED_HTTP_STATUS.UNAUTHORIZED, "invalid-token");
        assert.deepEqual(yield* bytes(request()), invalidToken);
        assert.deepEqual(yield* bytes(request({ cookie: true })), invalidToken);
        assert.deepEqual(
          yield* bytes(request({ method: "POST", body: '{"id":"not-a-command"}' })),
          invalidToken,
        );
      }),
  );

  it.effect(
    "a command heard of live is claimed by its id once, by its own account, and answered with what to run",
    () =>
      Effect.gen(function* () {
        yield* account("user-claims");
        yield* account("user-claims-other");
        const queued = { ...COMMAND, id: randomUUID() };
        yield* queueMachineCommand("user-claims", queued);

        const claim = (userId: string, body: string) =>
          bytes(request({ method: "POST", path: CLAIM, userId, body }));

        const asked = JSON.stringify({ id: queued.id });
        const notFound = refused(HOSTED_HTTP_STATUS.NOT_FOUND, "not-found");

        assert.deepEqual(yield* claim("user-claims-other", asked), notFound);
        assert.deepEqual(yield* claim("user-claims", asked), {
          status: HOSTED_HTTP_STATUS.OK,
          contentType: JSON_TYPE,
          cacheControl: "private, no-store",
          text: JSON.stringify({ command: queued }),
        });
        assert.deepEqual(yield* claim("user-claims", asked), notFound, "claimed once");
        assert.deepEqual(
          yield* claim("user-claims", '{"id":"not-an-id"}'),
          refused(HOSTED_HTTP_STATUS.BAD_REQUEST, "invalid-request"),
        );
        assert.deepEqual(
          yield* bytes(request({ method: "POST", path: CLAIM, cookie: true, body: asked })),
          refused(HOSTED_HTTP_STATUS.UNAUTHORIZED, "invalid-token"),
          "never on a cookie",
        );
      }),
  );

  it.effect(
    "a Mac that says it listens is counted listening, whatever kinds it names, for its own account alone",
    () =>
      Effect.gen(function* () {
        yield* account("user-listens");
        yield* account("user-silent");
        const since = new Date(yield* Clock.currentTimeMillis);

        assert.deepEqual(
          yield* bytes(
            request({
              method: "POST",
              path: LISTENING,
              userId: "user-listens",
              body: JSON.stringify({ kinds: STALE_KINDS }),
            }),
          ),
          {
            status: HOSTED_HTTP_STATUS.OK,
            contentType: JSON_TYPE,
            cacheControl: "private, no-store",
            text: '{"listening":true}',
          },
        );
        assert.equal(yield* macListeningSince("user-listens", since), true);
        assert.equal(yield* macListeningSince("user-silent", since), false);
      }),
  );

  it.effect(
    "a recording is kept in Blob for its own account alone, and its object goes once replaced, refused, or answered",
    () =>
      Effect.gen(function* () {
        yield* account("user-records");
        yield* account("user-records-other");
        const blobs = memoryBlobStore();
        const since = new Date(yield* Clock.currentTimeMillis);

        const queued: MachineCommand = {
          id: randomUUID(),
          kind: MACHINE_COMMAND_KIND.COMPUTER,
          conversationId: randomUUID(),
          action: { op: COMPUTER_ACTION.STOP_RECORDING },
          timeoutSeconds: 60,
        };

        yield* queueMachineCommand("user-records", queued);
        yield* claimMachineCommand(yield* memberDb("user-records"), queued.id, since, [
          MACHINE_COMMAND_KIND.COMPUTER,
        ]);

        const post = (userId: string, mp4: Uint8Array) =>
          bytes(
            request({
              method: "POST",
              path: RECORDING,
              userId,
              body: JSON.stringify({ id: queued.id, mp4: Buffer.from(mp4).toString("base64") }),
            }),
            blobs,
          );

        const read = (userId: string) =>
          readMachineRecording(userId, queued.id).pipe(Effect.provide(blobs.layer));

        const purge = Effect.provide(purgeAttachmentBlobs(), blobs.layer);

        assert.deepEqual(
          yield* post("user-records-other", mp4Bytes(64, 48)),
          refused(HOSTED_HTTP_STATUS.NOT_FOUND, "not-found"),
        );
        assert.equal((yield* post("user-records", mp4Bytes(64, 48))).status, HOSTED_HTTP_STATUS.OK);
        assert.equal((yield* post("user-records", mp4Bytes(80, 60))).status, HOSTED_HTTP_STATUS.OK);
        assert.equal(blobs.objects.size, 3);

        assert.equal(yield* purge, 2, "the refused and the replaced recordings go");
        assert.deepEqual(yield* read("user-records"), Option.some(mp4Bytes(80, 60)));
        assert.deepEqual(yield* read("user-records-other"), Option.none());

        yield* withdrawMachineCommand("user-records-other", queued.id);
        assert.equal(yield* purge, 0, "another account withdraws nothing");
        assert.deepEqual(yield* read("user-records"), Option.some(mp4Bytes(80, 60)));

        yield* withdrawMachineCommand("user-records", queued.id);
        assert.equal(yield* purge, 1, "the answered command's recording goes with its row");
        assert.equal(blobs.objects.size, 0);
        assert.deepEqual(yield* readAttachmentBlobTombstones(10), []);
      }),
  );
});
