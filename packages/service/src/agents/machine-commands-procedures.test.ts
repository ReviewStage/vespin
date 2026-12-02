/**
 * machine-commands-procedures.test.ts -- the Mac's held read and its posted results, byte for byte through the route, over a real dialect.
 *
 * The Mac's held read is answered with the command queued for its account
 * as soon as one waits, and with none once the hold ends; the result it
 * posts is kept for the agent's call. A read naming no kinds, or a kind
 * this service no longer queues, is handed shell commands alone; a call no
 * listening Mac can run is answered not run at once, and one the Mac
 * refuses is answered not run with the Mac's reason. Only the Mac's bearer
 * is read, never a cookie,
 * and before anything the body says. A command queued for one Mac the
 * member joined as a device is claimed by that Mac alone. Each refusal answers what the old
 * group answered. Over the sync hub, the held read answers within a coalesce
 * window of a command queued, and a call within one of the Mac settling it.
 *
 * Synthetic accounts, bearers, and commands throughout.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import {
  claimMachineCommands,
  machineCommandResult,
  macListeningSince,
  queueMachineCommand,
} from "@repo/database/models/machine-command-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import {
  COMPUTER_ACTION,
  COMPUTER_BOUNDS,
  MACHINE_COMMAND_BOUNDS,
  MACHINE_COMMAND_KIND,
  type MachineCommand,
  type MachineCommandResult,
} from "@repo/features/machine-command-wire";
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

/** What a Mac from before agents lost the Mac's Browser tabs names in its query: shell, and a kind this service no longer queues. */
const STALE_KINDS = "shell,browser";

const RESULT: MachineCommandResult = {
  exitCode: 0,
  stdout: "nothing to commit\n",
  stderr: "",
  truncated: false,
  timedOut: false,
};

/** The answer as it left the handler: its status, the two headers a caller reads, and its bytes. */
interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

/** A refusal's bytes, which carry no cache-control. */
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

/**
 * The route answering one request over the test's database, on the
 * fiber's own clock, so a held read waits on the test's. The resolver
 * names any `user-…` bearer, and would name a cookie's caller too, so a
 * refused cookie is the route's own doing.
 */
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

/** The commands a read was answered with, as the Mac reads its bytes. */
const commandsOf = (answer: Bytes): readonly MachineCommand[] => JSON.parse(answer.text).commands;

/** The Blob store every attachment the suite keeps stands in. */
const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("a command run on the developer's Mac", (it) => {
  it.effect(
    "a read naming no kinds, or a kind this service no longer queues, is handed shell commands",
    () =>
      Effect.gen(function* () {
        yield* account("user-older");
        const shell = { ...COMMAND, id: "44444444-4444-4444-8444-444444444444" };
        const later = { ...COMMAND, id: "33333333-3333-4333-8333-333333333333" };
        yield* queueMachineCommand("user-older", shell);

        const older = yield* bytes(request({ userId: "user-older" }));
        yield* queueMachineCommand("user-older", later);
        const stale = yield* bytes(request({ userId: "user-older", kinds: STALE_KINDS }));

        assert.deepEqual(commandsOf(older), [shell]);
        assert.deepEqual(commandsOf(stale), [later]);
      }),
  );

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

  it.effect("a result is refused as the old group refused it", () =>
    Effect.gen(function* () {
      yield* account("user-refused");

      const post = (body: string, length?: number) =>
        bytes(
          request({
            method: "POST",
            userId: "user-refused",
            body,
            ...(length === undefined ? undefined : { length }),
          }),
        );

      const settle = { id: COMMAND.id, result: RESULT };

      assert.deepEqual(
        yield* post(JSON.stringify(settle)),
        refused(HOSTED_HTTP_STATUS.NOT_FOUND, "not-found"),
      );
      assert.deepEqual(
        yield* post(JSON.stringify({ ...settle, extra: true })),
        refused(HOSTED_HTTP_STATUS.BAD_REQUEST, "invalid-request"),
      );
      assert.deepEqual(
        yield* post(JSON.stringify(settle), MACHINE_COMMAND_BOUNDS.MAX_RESULT_BYTES + 1),
        refused(HOSTED_HTTP_STATUS.PAYLOAD_TOO_LARGE, "request-too-large"),
      );
      assert.deepEqual(
        yield* bytes(request({ method: "PUT", userId: "user-refused" })),
        refused(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, "method-not-allowed"),
      );
    }),
  );

  it.effect("a window read at every bound the wire allows is taken and kept", () =>
    Effect.gen(function* () {
      yield* account("user-largest");

      const read: MachineCommand = {
        id: randomUUID(),
        kind: MACHINE_COMMAND_KIND.COMPUTER,
        conversationId: randomUUID(),
        action: {
          op: COMPUTER_ACTION.GET_APP_STATE,
          app: "Simulator",
          shots: [{ edge: COMPUTER_BOUNDS.MAX_SHOT_EDGE, quality: 1 }],
        },
        timeoutSeconds: 60,
      };

      yield* queueMachineCommand("user-largest", read);
      yield* claimMachineCommands("user-largest", new Date(0), [MACHINE_COMMAND_KIND.COMPUTER]);
      // Note that every word but base64 is a character UTF-8 spells in three bytes, the most a character the helper writes takes.
      const wide = (chars: number) => "…".repeat(chars);

      const shot = {
        width: COMPUTER_BOUNDS.MAX_SHOT_EDGE,
        height: COMPUTER_BOUNDS.MAX_SHOT_EDGE,
        jpeg: "A".repeat(COMPUTER_BOUNDS.MAX_SHOT_CHARS),
      };

      const largest: MachineCommandResult = {
        computer: {
          app: {
            name: wide(COMPUTER_BOUNDS.MAX_APP_CHARS),
            bundleId: wide(COMPUTER_BOUNDS.MAX_APP_CHARS),
            iconPng: "A".repeat(COMPUTER_BOUNDS.MAX_ICON_CHARS),
            refused: false,
          },
          window: { title: wide(COMPUTER_BOUNDS.MAX_TEXT_CHARS), x: 0, y: 0, width: 1, height: 1 },
          elements: wide(COMPUTER_BOUNDS.MAX_ELEMENTS_CHARS),
          truncated: true,
          shots: [shot, shot],
        },
      };

      const posted = yield* bytes(
        request({
          method: "POST",
          userId: "user-largest",
          body: JSON.stringify({ id: read.id, result: largest }),
        }),
      );

      assert.equal(posted.text, '{"settled":true}');
      assert.deepEqual(yield* machineCommandResult("user-largest", read.id), Option.some(largest));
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
