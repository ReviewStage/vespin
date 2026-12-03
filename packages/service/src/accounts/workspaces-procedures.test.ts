import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { HOSTED_SERVICE_PATH } from "@repo/features";
import { HTTP_METHOD } from "@repo/wire";
import { Context, Effect, Option } from "effect";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { workspacesProcedures } from "./workspaces-procedures.js";

const ORIGIN = "https://app.test";
const USER_ID = "user-1";

const UNREACHED = (): never => assert.fail("the request reached the workspace store");

// SAFETY: every seam fails the test as soon as it is called, and no refusal here calls one.
const workspaces = new Proxy({}, { get: () => UNREACHED }) as WorkspaceSeams;

const handle = hostedFetchAsClient({
  workspaces: workspacesProcedures({
    resolveUserId: (request) =>
      Effect.succeed(Option.fromNullishOr(request.headers.has("authorization") ? USER_ID : null)),
    workspaces,
  }),
});

interface Asked {
  readonly path: string;
  readonly method?: string;
  readonly body?: string;
  readonly caller?: "account";
}

const answer = ({ path, method = HTTP_METHOD.POST, body, caller }: Asked) =>
  Effect.gen(function* () {
    const headers = new Headers();

    if (caller === "account") headers.set("authorization", "Bearer token");

    if (body !== undefined) {
      headers.set("content-type", "application/json");
      headers.set("content-length", String(new TextEncoder().encode(body).byteLength));
    }

    const request = new Request(new URL(path, ORIGIN), {
      method,
      headers,
      ...(body === undefined ? undefined : { body }),
    });

    // SAFETY: no refusal here yields a service, so an empty context stands in for the web runtime's.
    const services = Context.empty() as Context.Context<WebServices>;
    const response = yield* Effect.promise(() => handle(request, services));

    return { status: response.status, body: yield* Effect.promise(() => response.text()) };
  });

const refused = (status: number, error: string) => ({
  status,
  body: JSON.stringify({ error }),
});

it.effect("an unsigned request is unauthenticated, whatever its body says", () =>
  Effect.gen(function* () {
    const unauthenticated = refused(
      HOSTED_HTTP_STATUS.UNAUTHORIZED,
      HOSTED_API_ERROR.INVALID_TOKEN,
    );

    assert.deepEqual(
      yield* answer({ path: HOSTED_SERVICE_PATH.WORKSPACES, body: '{"name":7}' }),
      unauthenticated,
    );
    assert.deepEqual(
      yield* answer({ path: HOSTED_SERVICE_PATH.WORKSPACES_RENAME, body: "{}" }),
      unauthenticated,
    );
    assert.deepEqual(
      yield* answer({ path: HOSTED_SERVICE_PATH.WORKSPACES_MEMBERS, method: HTTP_METHOD.GET }),
      unauthenticated,
    );
  }),
);
