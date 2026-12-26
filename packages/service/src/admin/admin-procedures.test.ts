import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type { AdminMetrics } from "@repo/features/admin-answer-wire";
import { ADMIN_ERROR } from "@repo/features/admin-wire";
import { type Context, Effect, Layer, Logger } from "effect";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import type { AdminViewer } from "./admin-access.js";
import { type AdminProcedureSeams, adminProcedures } from "./admin-procedures.js";

const ORIGIN = "https://app.test";
const ADMIN: AdminViewer = { userId: "admin-1", role: "admin" };
const MEMBER: AdminViewer = { userId: "user-1", role: "user" };
const JSON_TYPE = "application/json";
const NO_STORE = "no-store";

const SECRET = "sk-admin-leaked-0123456789abcdef and the developer said ship it";

const SIGNED_OUT = null;

function seams(asked: string[], viewer: AdminViewer | null = ADMIN): AdminProcedureSeams {
  const behind = (name: string) => () => {
    asked.push(name);

    return Effect.die(new Error(`${name} ran behind the gate`));
  };

  return {
    resolveViewer: () => Effect.succeed(viewer ?? undefined),
    readCatalog: behind("catalog"),
    readMetrics: behind("metrics"),
    readCost: behind("cost"),
    readBilling: behind("billing"),
    readUsers: behind("users"),
    readUser: behind("user"),
    readDay: behind("day"),
    readWorkspaces: behind("workspaces"),
    readWorkspace: behind("workspace"),
    readReliability: behind("reliability"),
    writeFavorite: behind("favorite"),
  };
}

interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

const send = (handed: AdminProcedureSeams, request: Request, logged: string[] = []) =>
  Effect.gen(function* () {
    const capture = Logger.make((options) => {
      logged.push(JSON.stringify(options.message), String(options.cause));
    });

    const services = yield* Effect.context<DatabaseServices>().pipe(
      Effect.provide(Layer.merge(noDatabase, Logger.layer([capture]))),
    );

    // SAFETY: the admin procedures yield the database alone, which is all a test provides of the web runtime's services.
    const webServices = services as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      hostedFetchAsClient({ admin: adminProcedures(handed) })(request, webServices),
    );

    return {
      status: response.status,
      contentType: response.headers.get("content-type"),
      cacheControl: response.headers.get("cache-control"),
      text: yield* Effect.promise(() => response.text()),
    } satisfies Bytes;
  });

function request(path: string, method = "GET"): Request {
  return new Request(new URL(path, ORIGIN), { method });
}

function refused(status: number, error: string): Bytes {
  return { status, contentType: JSON_TYPE, cacheControl: NO_STORE, text: `{"error":"${error}"}` };
}

it.effect("the gate answers 503, 401, and 403 as distinct refusals, each no-store", () =>
  Effect.gen(function* () {
    const asked: string[] = [];

    const outage = {
      ...seams(asked),
      resolveViewer: () => Effect.die(new Error("auth is down")),
    };

    assert.deepEqual(
      yield* send(outage, request("/api/admin/metrics")),
      refused(503, ADMIN_ERROR.UNAVAILABLE),
    );
    assert.deepEqual(
      yield* send(seams(asked, SIGNED_OUT), request("/api/admin/metrics")),
      refused(401, ADMIN_ERROR.NOT_SIGNED_IN),
    );
    assert.deepEqual(
      yield* send(seams(asked, MEMBER), request("/api/admin/users")),
      refused(403, ADMIN_ERROR.NOT_AUTHORIZED),
    );
    assert.deepEqual(asked, []);
  }),
);

it.effect("what the gate admits runs on the admin's own system handle", () =>
  Effect.gen(function* () {
    const jobs: unknown[] = [];

    const reading: AdminProcedureSeams = {
      ...seams([]),
      readMetrics: () =>
        Database.use((db) =>
          Effect.sync(() => {
            jobs.push("job" in db ? db.job : undefined);

            // SAFETY: the route never reads the answer's fields; it writes the object it was handed.
            return { generatedAt: 1 } as AdminMetrics;
          }),
        ),
    };

    assert.equal((yield* send(reading, request("/api/admin/metrics"))).status, 200);
    assert.deepEqual(jobs, ["admin"]);
  }),
);

it.effect("nothing behind the gate runs for a caller it refuses, a write included", () =>
  Effect.gen(function* () {
    const asked: string[] = [];

    for (const path of [
      "/api/admin/catalog",
      "/api/admin/metrics",
      "/api/admin/cost",
      "/api/admin/reliability",
      "/api/admin/users",
      "/api/admin/user?id=user-2",
      "/api/admin/day?date=2026-10-01",
      "/api/admin/workspaces",
    ]) {
      assert.equal((yield* send(seams(asked, MEMBER), request(path))).status, 403);
    }

    for (const method of ["PUT", "DELETE"]) {
      const answer = yield* send(
        seams(asked, MEMBER),
        request("/api/admin/favorite?id=user-2", method),
      );

      assert.equal(answer.status, 403);
    }

    assert.deepEqual(asked, []);
  }),
);

it.effect(
  "an auth seam or a read that died is logged by its kind, and nothing its error said",
  () =>
    Effect.gen(function* () {
      const logged: string[] = [];

      const auth = yield* send(
        { ...seams([]), resolveViewer: () => Effect.die(new TypeError(SECRET)) },
        request("/api/admin/metrics"),
        logged,
      );

      assert.equal(auth.status, 503);

      const readFailed = yield* send(
        { ...seams([]), readMetrics: () => Effect.die(new RangeError(SECRET)) },
        request("/api/admin/metrics"),
        logged,
      );

      assert.deepEqual(readFailed, refused(503, ADMIN_ERROR.UNAVAILABLE));

      assert.ok(
        logged.some((line) => line.includes("TypeError")),
        logged.join("\n"),
      );
      assert.ok(
        logged.some((line) => line.includes("RangeError")),
        logged.join("\n"),
      );

      for (const line of logged) assert.ok(!line.includes(SECRET), line);
    }),
);
