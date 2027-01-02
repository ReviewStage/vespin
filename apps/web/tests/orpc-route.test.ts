import assert from "node:assert/strict";
import { REDIS_ENVIRONMENT } from "@repo/database/core/redis";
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

const PLACEHOLDER_DATABASE_URL = "postgresql://orpc:route@127.0.0.1:5432/app";

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", PLACEHOLDER_DATABASE_URL);
  vi.stubEnv(REDIS_ENVIRONMENT.URL, "http://127.0.0.1:6379");
  vi.stubEnv(REDIS_ENVIRONMENT.TOKEN, "redis-placeholder");
  vi.stubEnv(POSTHOG_ENVIRONMENT.PROJECT_API_KEY, "posthog-placeholder");
});

afterEach(async () => {
  await disposeWebRuntime();
  vi.unstubAllEnvs();
});

const ORIGIN = "https://app.test";

const ORPC_ROUTES = new Map([[ORPC_ROUTE_KEY, orpcRoute]]);

const PATH_PARAMETER_VALUES: ReadonlyMap<string, string> = new Map([["seq", "3"]]);
const PATH_PARAMETER_ID = "3f0e6f5c-7d1a-4f6e-9a55-1b2c3d4e5f60";

const ADMIN_RESOURCE: keyof typeof hostedContract = "admin";

const CREDENTIAL_FREE: ReadonlySet<string> = new Set(["deviceAgents.startPairing"]);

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
