/**
 * orpc-route.test.ts -- the oRPC route as the platform reaches it, through rewrite and dispatcher.
 *
 * The oRPC route as the platform reaches it: a client's URL rewritten by a
 * table the generator wrote, dispatched by the grouped function, and
 * answered by the hosted router behind it. Every path that is no route
 * file's reaches the router through the one fallback rewrite, which carries
 * the whole public path, segments and all, and the router matches it;
 * `/api/models` answers its refusals through the committed
 * table exactly as its old group did (`packages/service/src/accounts/models-procedures.test.ts`
 * holds the signed-in read, which needs a catalog and a database), and a plan's routes refuse the
 * same way, an unsigned caller before its body is read (`tasks-app.test.ts` holds the signed-in
 * reads and writes), and the inbox's paths reach theirs the same way, each with an id among
 * its segments. And every procedure the contract declares is reached the same way and refuses
 * a caller who names no account as unauthenticated, over the deployment's own seams, so a
 * procedure built without a caller check answers something else and is named; the one that
 * reads no credential by design, a box's pairing start, is named here and answers a caller
 * with no daemon version as needing an upgrade.
 */

import assert from "node:assert/strict";
import { ADMIN_ERROR } from "@repo/features/admin-wire";
import type { hostedContract } from "@repo/features/contract";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "@repo/service/http/http";
import { POSTHOG_ENVIRONMENT } from "@repo/service/providers/posthog";
import { afterEach, beforeEach, test, vi } from "vitest";
import { hostedProcedureRoutes, type ProcedureRoute } from "../server/api-callers.js";
import { ORPC_ROUTE_KEY } from "../server/function-dispatch.js";
import { orpcRoute } from "../server/orpc-route.js";
import { disposeWebRuntime } from "../server/runtime.js";
import { dispatched } from "./support/platform-landing.js";

/** The web runtime's layer names a database; nothing here queries it, so it is never dialed. */
const PLACEHOLDER_DATABASE_URL = "postgresql://orpc:route@127.0.0.1:5432/app";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", PLACEHOLDER_DATABASE_URL);
  // The deployed route reads the runtime's services once for its instance's life, so whichever test reaches it first fixes the environment its procedures read.
  // A deployment that names an analytics project takes the desktop's batch, so that procedure asks for its caller; one that names none refuses every caller first (`events-procedures.ts`).
  vi.stubEnv(POSTHOG_ENVIRONMENT.PROJECT_API_KEY, "posthog-placeholder");
});

afterEach(async () => {
  await disposeWebRuntime();
  vi.unstubAllEnvs();
});

const ORIGIN = "https://app.test";

/** The grouped function as it is deployed: the oRPC route under its key, which the fallback lands every other path on. */
const ORPC_ROUTES = new Map([[ORPC_ROUTE_KEY, orpcRoute]]);

/** The value a path parameter is written as: an id, but for a revision's number, which reads as one before its caller is asked for. */
const PATH_PARAMETER_VALUES: ReadonlyMap<string, string> = new Map([["seq", "3"]]);
const PATH_PARAMETER_ID = "3f0e6f5c-7d1a-4f6e-9a55-1b2c3d4e5f60";

/** The dashboard's resource, which answers a signed-out caller in its own words. */
const ADMIN_RESOURCE: keyof typeof hostedContract = "admin";

/** The procedures that read no credential, by key: a box starting a pairing, which answers a caller who names no daemon version as needing an upgrade. */
const CREDENTIAL_FREE: ReadonlySet<string> = new Set(["deviceAgents.startPairing"]);

/** A procedure's public path, every parameter written as a value it reads. */
function readablePath(procedure: ProcedureRoute): string {
  return procedure.path.replaceAll(
    /\{\+?([^{}]+)\}/gu,
    (_parameter, name: string) => PATH_PARAMETER_VALUES.get(name) ?? PATH_PARAMETER_ID,
  );
}

test("every procedure the contract declares is reached through the committed fallback and the deployed router, and refuses a caller who names no account as unauthenticated", async () => {
  const unauthenticated = {
    status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
    text: JSON.stringify({ error: HOSTED_API_ERROR.INVALID_TOKEN }),
  };

  const signedOut = {
    status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
    text: JSON.stringify({ error: ADMIN_ERROR.NOT_SIGNED_IN }),
  };

  const upgradeNeeded = {
    status: HOSTED_HTTP_STATUS.UPGRADE_REQUIRED,
    error: HOSTED_API_ERROR.HOST_UPGRADE_NEEDED,
  };

  const procedures = hostedProcedureRoutes();
  assert.ok(procedures.length > 0);

  for (const procedure of procedures) {
    const answer = await dispatched(
      new Request(`${ORIGIN}${readablePath(procedure)}`, { method: procedure.method }),
      ORPC_ROUTES,
    );

    const [resource] = procedure.key;
    const key = procedure.key.join(".");
    const text = await answer.text();

    if (CREDENTIAL_FREE.has(key)) {
      assert.deepEqual(
        { status: answer.status, error: JSON.parse(text).error },
        upgradeNeeded,
        key,
      );
      continue;
    }

    assert.deepEqual(
      { status: answer.status, text },
      resource === ADMIN_RESOURCE ? signedOut : unauthenticated,
      key,
    );
  }
});
