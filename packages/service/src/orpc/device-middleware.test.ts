import { memberDb } from "@repo/database/core/scoped-db";
import "@orpc/experimental-effect/extensions/effect";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { oc } from "@orpc/contract";
import { openapi } from "@orpc/openapi";
import { implement } from "@orpc/server";
import { Database } from "@repo/database/core/query";
import { enrollOwnDevice } from "@repo/database/models/host-store";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { HOSTED_ERRORS } from "@repo/features/contract";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { HOST_WIRE } from "@repo/features/host-wire";
import { HTTP_METHOD, Viewer } from "@repo/wire";
import { Context, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HOST_VERSION, mintHostSecret } from "../auth/device-secret.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import type { WebServices } from "../runtime.js";
import { hostedFetchAsClient } from "../testing/hosted-client.js";
import { deviceMiddleware, type HostedContext } from "./base.js";

const PATH = "/api/test/device";

const callers = implement({
  device: oc
    .errors(HOSTED_ERRORS)
    .meta(openapi({ method: HTTP_METHOD.GET, path: PATH }))
    .output(Schema.flip(Viewer)),
}).$context<HostedContext>();

const handle = hostedFetchAsClient(
  callers.router({
    device: callers.device.use(deviceMiddleware()).handler(({ context }) => context.viewer),
  }),
);

const answered = (secret: string) =>
  Effect.gen(function* () {
    const database = Context.make(SqlClient.SqlClient, yield* SqlClient.SqlClient).pipe(
      Context.add(Database, yield* Database),
    );

    // SAFETY: the test procedure reads the database alone of the web runtime's services.
    const services = database as Context.Context<WebServices>;

    const response = yield* Effect.promise(() =>
      handle(
        new Request(`https://app.test${PATH}`, {
          headers: {
            authorization: `Bearer ${secret}`,
            [HOST_WIRE.VERSION_HEADER]: HOST_VERSION.FLOOR,
          },
        }),
        services,
      ),
    );

    return { status: response.status, body: yield* Effect.promise(() => response.json()) };
  });

it.layer(getTestDB())("the device middleware", (it) => {
  it.effect(
    "hands a device on as the Device viewer of its secret, and refuses another secret",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        const deviceId = randomUUID();
        const { secret, hash } = mintHostSecret(HOST_WIRE.DEVICE_SECRET_PREFIX);
        yield* Database.use((db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        yield* enrollOwnDevice(yield* memberDb(userId), {
          id: deviceId,
          version: HOST_VERSION.FLOOR,
          secretHash: hash,
          machine: { name: "Test Mac", platform: DEVICE_PLATFORM.DARWIN, arch: DEVICE_ARCH.ARM64 },
        });

        assert.deepEqual(yield* answered(secret), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { ...Viewer.cases.Device.make({ deviceId, userId }) },
        });

        const stranger = mintHostSecret(HOST_WIRE.DEVICE_SECRET_PREFIX);
        assert.equal((yield* answered(stranger.secret)).status, HOSTED_HTTP_STATUS.UNAUTHORIZED);
      }),
  );
});
