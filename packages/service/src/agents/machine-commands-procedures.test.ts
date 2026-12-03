import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  macListeningSince,
  queueMachineCommand,
} from "@repo/database/models/machine-command-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { MACHINE_COMMAND_KIND, type MachineCommand } from "@repo/features/machine-command-wire";
import { Clock, type Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { machineCommandsProcedures } from "./machine-commands-procedures.js";

const ORIGIN = "https://app.test";
const MACHINE_COMMANDS = "/api/mac-commands";
const CLAIM = "/api/mac-commands/claim";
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
  init: {
    method?: string;
    userId?: string;
    cookie?: boolean;
    body?: string;
    length?: number;
    kinds?: string;
    path?: string;
  } = {},
): Request {
  const headers: Record<string, string> = {};

  if (init.userId !== undefined) headers.authorization = `Bearer ${init.userId}`;

  if (init.cookie === true) headers.cookie = "session=s1";

  if (init.body !== undefined) headers["content-type"] = JSON_TYPE;

  if (init.length !== undefined) headers["content-length"] = String(init.length);
  const url = new URL(init.path ?? MACHINE_COMMANDS, ORIGIN);

  if (init.kinds !== undefined) url.searchParams.set("kinds", init.kinds);

  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body === undefined ? undefined : { body: init.body }),
  });
}

const bytes = (incoming: Request) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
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

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("a command run on the developer's Mac", (it) => {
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
});
