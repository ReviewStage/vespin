/**
 * admin-procedures.test.ts -- the admin dashboard's routes, byte for byte, through the hosted oRPC handler.
 *
 * The admin resource answered as the web route answers it: the gate's 503,
 * 401, and 403 before any read runs or any input is read, a method an
 * address does not answer refused, each read's own refusals before its seam
 * is touched, a failed seam a 503 logged by its kind alone, and every answer,
 * refusals included, marked `no-store`. The seams are fakes; nothing here
 * reads a database.
 *
 * Synthetic accounts throughout.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { noDatabase } from "@repo/database/testing/no-database";
import type {
  AdminMetrics,
  AdminReliability,
  AdminUserDetail,
  AdminWorkspaceDetail,
  AdminWorkspaceList,
} from "@repo/features/admin-answer-wire";
import type { AdminBilling } from "@repo/features/admin-billing-wire";
import type { AdminCatalog } from "@repo/features/admin-catalog-wire";
import type { AdminCost } from "@repo/features/admin-cost-wire";
import { ADMIN_ERROR } from "@repo/features/admin-wire";
import { type Context, Effect, Layer, Logger } from "effect";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import type { AdminViewer } from "./admin-access.js";
import { buildAdminDayDetail } from "./admin-day.js";
import { type AdminProcedureSeams, adminProcedures } from "./admin-procedures.js";
import { buildAdminUserList } from "./admin-users.js";

const ORIGIN = "https://app.test";
const ADMIN: AdminViewer = { userId: "admin-1", role: "admin" };
const MEMBER: AdminViewer = { userId: "user-1", role: "user" };
const JSON_TYPE = "application/json";
const NO_STORE = "no-store";

/** Words an outage's error may carry that no log line may: a credential and an account's own. */
const SECRET = "sk-admin-leaked-0123456789abcdef and the developer said ship it";

/**
 * A read's answer as the seam hands it over: the route writes it as it came,
 * so a marker object stands in for the whole answer.
 */
function answerOf<Answer>(marker: { readonly generatedAt: number }): Answer {
  // SAFETY: the route never reads the answer's fields; it writes the object it was handed.
  return marker as Answer;
}

const CATALOG = answerOf<AdminCatalog>({ generatedAt: 7 });
const METRICS = answerOf<AdminMetrics>({ generatedAt: 1 });
const COST = answerOf<AdminCost>({ generatedAt: 2 });
const RELIABILITY = answerOf<AdminReliability>({ generatedAt: 3 });
const WORKSPACES = answerOf<AdminWorkspaceList>({ generatedAt: 4 });
const USER = answerOf<AdminUserDetail>({ generatedAt: 5 });
const WORKSPACE = answerOf<AdminWorkspaceDetail>({ generatedAt: 6 });
const BILLING = answerOf<AdminBilling>({ generatedAt: 8 });

/** No signed-in browser session. */
const SIGNED_OUT = null;

/** Every seam answering, each read recording what it was asked in `asked`. */
function seams(asked: string[], viewer: AdminViewer | null = ADMIN): AdminProcedureSeams {
  const record = <Answer>(line: string, answer: Answer) =>
    Effect.sync(() => {
      asked.push(line);

      return answer;
    });

  return {
    resolveViewer: () => Effect.succeed(viewer ?? undefined),
    readCatalog: () => record("catalog", CATALOG),
    readMetrics: (_now, scope, windowDays) => record(`metrics ${scope} ${windowDays}`, METRICS),
    readCost: (_now, scope, windowDays) => record(`cost ${scope} ${windowDays}`, COST),
    readBilling: (month) => record(`billing ${month}`, BILLING),
    readUsers: (now, scope, viewerId, windowDays, search) =>
      record(
        `users ${scope} ${viewerId} ${windowDays} ${search}`,
        buildAdminUserList(
          {
            total: 0,
            signIn: { accounts: 0, methods: { github: 0, google: 0, other: 0 } },
            rows: [],
          },
          now,
          windowDays,
          search,
        ),
      ),
    readUser: (userId, _now, windowDays) =>
      record(`user ${userId} ${windowDays}`, userId === "user-2" ? USER : undefined),
    readDay: (day, now, scope) =>
      record(
        `day ${day} ${scope}`,
        buildAdminDayDetail(
          {
            activity: {
              features: {
                agentsStarted: 0,
                descriptionRevisions: 0,
                inboxAnswered: 0,
                automationRuns: 0,
              },
              activeDevelopers: 0,
              accounts: [],
            },
            hosted: { accounts: [], totals: { accounts: 0, calls: 0 } },
          },
          now,
          day,
        ),
      ),
    readWorkspaces: (_now, scope, kind, search) =>
      record(`workspaces ${scope} ${kind} ${search}`, WORKSPACES),
    readWorkspace: (id) => record(`workspace ${id}`, id === "workspace-2" ? WORKSPACE : undefined),
    readReliability: (_now, scope, windowDays) =>
      record(`reliability ${scope} ${windowDays}`, RELIABILITY),
    writeFavorite: (adminId, userId, favorite) =>
      record(`favorite ${adminId} ${userId} ${favorite}`, userId !== "gone"),
  };
}

/** The answer as it left the handler: its status, the two headers a caller reads, and its bytes. */
interface Bytes {
  readonly status: number;
  readonly contentType: string | null;
  readonly cacheControl: string | null;
  readonly text: string;
}

/** One request through the admin resource over the seams handed in, every line it logs kept in `logged`. */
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

/** A refusal's bytes, as the old group answered it. */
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
