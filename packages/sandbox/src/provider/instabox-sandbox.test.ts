import { createHash } from "node:crypto";
import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { Duration, Effect, Option, Predicate, Schema } from "effect";
import { afterEach, vi } from "vitest";
import { sandboxRegistry } from "../registry.js";
import { overMovingClock } from "../testing/moving-clock.js";
import { cloudSandboxEntries, NATIVE_PERCENT_CONFIG } from "./cloud-sandbox-entries.js";

const MACHINE_ID = "m_fixture";

const PLAN_VCPUS = 2;

const ARCHIVE_AT = "2026-12-09T00:05:00.000Z";

const CREATE_ASK = {
  label: "agent-sandbox-fixture",
  from: { blank: true },
  tags: {},
  env: {},
  vcpus: 4,
} as const;

const MACHINE = {
  id: MACHINE_ID,
  name: CREATE_ASK.label,
  metadata: {},
  createdAt: "2026-12-09T00:00:00.000Z",
  state: "running",
  template: { id: "agent-browser" },
  spec: { vcpus: PLAN_VCPUS, memMiB: 4096, persistentDiskGiB: 10 },
} as const;

const sizedBody = Schema.decodeUnknownOption(
  Schema.Union([Schema.Struct({ vcpus: Schema.Number }), Schema.Struct({ memMiB: Schema.Number })]),
);

const idleBody = Schema.decodeUnknownSync(
  Schema.Struct({ autoSuspendAfterSeconds: Schema.optionalKey(Schema.Number) }),
);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function answered(status: number, json: string) {
  return new Response(json, {
    status,
    headers: { "content-type": "application/json" },
  });
}

function hostedInstabox(url: URL, init: RequestInit | undefined): Response {
  if (url.pathname === "/v1/templates")
    return answered(200, JSON.stringify({ templates: [{ id: "agent-browser" }] }));

  if (url.pathname === "/v1/machines" && init?.method === "POST") {
    return Option.isSome(sizedBody(JSON.parse(String(init.body))))
      ? answered(
          400,
          JSON.stringify({ error: { code: "spec_not_allowed", message: "not on this plan" } }),
        )
      : answered(
          200,
          JSON.stringify({ id: "op_fixture", state: "succeeded", machineId: MACHINE_ID }),
        );
  }

  if (url.pathname === `/v1/machines/${MACHINE_ID}`) return answered(200, JSON.stringify(MACHINE));

  return answered(404, JSON.stringify({ error: { code: "not_found", message: "no such route" } }));
}

it.effect("a sized create on hosted Instabox opens a box of the plan's size", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) =>
      hostedInstabox(new URL(input instanceof Request ? input.url : String(input)), init),
    );

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.minutes(5),
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

    const opened = yield* sandbox.create(CREATE_ASK);

    assert.deepEqual(
      { name: opened.name, vcpus: opened.vcpus },
      { name: MACHINE_ID, vcpus: PLAN_VCPUS },
    );
  }),
);

it.effect.each([
  { lifetime: undefined, archiveSeconds: 300, endsBy: Date.parse(ARCHIVE_AT) },
  { lifetime: Duration.infinity, archiveSeconds: undefined, endsBy: undefined },
])("a box asked to live $lifetime is archived after $archiveSeconds seconds", (expected) =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    const asked: { readonly archiveSeconds?: number }[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));

      if (url.pathname === "/v1/machines") asked.push(JSON.parse(String(init?.body)));

      return url.pathname === `/v1/machines/${MACHINE_ID}` && asked[0]?.archiveSeconds !== undefined
        ? answered(200, JSON.stringify({ ...MACHINE, archiveAt: ARCHIVE_AT }))
        : hostedInstabox(url, init);
    });

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.minutes(5),
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

    const opened = yield* sandbox.create({
      ...CREATE_ASK,
      ...(expected.lifetime === undefined ? undefined : { lifetime: expected.lifetime }),
    });

    assert.deepEqual(
      { archiveSeconds: asked[0]?.archiveSeconds, endsBy: opened.endsBy },
      { archiveSeconds: expected.archiveSeconds, endsBy: expected.endsBy },
    );
  }),
);

it.effect("files reach an Instabox box as one owner-only archive and one command", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    const asked: { readonly route: string; readonly mode: string | null }[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const route = url.pathname.replace(`/v1/machines/${MACHINE_ID}/`, "");

      if (route === url.pathname) return hostedInstabox(url, init);
      asked.push({ route, mode: url.searchParams.get("mode") });

      if (route === "files") {
        const sent = Buffer.from(await new Response(init?.body).arrayBuffer());

        return answered(
          200,
          JSON.stringify({
            size: sent.byteLength,
            sha256: createHash("sha256").update(sent).digest("hex"),
          }),
        );
      }

      return answered(200, JSON.stringify({ stdout: "", stderr: "", exitCode: 0 }));
    });

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.minutes(5),
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);
    const opened = yield* sandbox.create(CREATE_ASK);
    asked.length = 0;

    yield* sandbox.writeFiles(opened, [
      { path: "/tmp/fixture.txt", contents: new TextEncoder().encode("ok"), mode: 0o644 },
    ]);

    assert.deepEqual(asked, [
      { route: "files", mode: "0600" },
      { route: "exec", mode: null },
    ]);
  }),
);

it.effect("a box never pauses for idleness, one made before that setting included", () =>
  Effect.gen(function* () {
    vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
    const box = { state: "running", autoSuspendAfterSeconds: 1800 };
    const refusals: Response[] = [];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const machine = `/v1/machines/${MACHINE_ID}`;

      const refusal = init?.method === "PATCH" ? refusals.pop() : undefined;

      if (refusal !== undefined) return refusal;

      if (url.pathname === "/v1/machines" || (url.pathname === machine && init?.method === "PATCH"))
        Object.assign(box, idleBody(JSON.parse(String(init?.body))));

      if (url.pathname === `${machine}/resume`) {
        box.state = "running";

        return answered(
          200,
          JSON.stringify({ id: "op_fixture", state: "succeeded", machineId: MACHINE_ID }),
        );
      }

      return url.pathname === machine
        ? answered(200, JSON.stringify({ ...MACHINE, ...box }))
        : hostedInstabox(url, init);
    });

    const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.minutes(5),
    });

    const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);
    yield* sandbox.create(CREATE_ASK);
    const created = box.autoSuspendAfterSeconds;

    Object.assign(box, { state: "suspended", autoSuspendAfterSeconds: 1800 });
    yield* sandbox.resume(MACHINE_ID);

    assert.deepEqual(
      { created, resumed: box.autoSuspendAfterSeconds, state: box.state },
      { created: 0, resumed: 0, state: "running" },
    );

    Object.assign(box, { state: "suspended", autoSuspendAfterSeconds: 1800 });
    refusals.push(answered(403, JSON.stringify({ error: { code: "plan", message: "refused" } })));
    const resumed = yield* sandbox.resume(MACHINE_ID);

    assert.equal(resumed?.name, MACHINE_ID);
  }),
);

it.effect.each([
  { asked: 31, retryAfterSeconds: 31 },
  { asked: 0, retryAfterSeconds: undefined },
])(
  "a refused start told to wait $asked seconds waits only a positive time",
  ({ asked, retryAfterSeconds }) =>
    Effect.gen(function* () {
      vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));

        return url.pathname === "/v1/machines"
          ? answered(
              429,
              JSON.stringify({
                error: {
                  code: "rate_limited",
                  message: "sandbox start limit reached",
                  retryable: true,
                  retryAfterSeconds: asked,
                },
              }),
            )
          : hostedInstabox(url, init);
      });

      const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
        deploymentDefault: SANDBOX_PROVIDER.VERCEL,
        unextendedCap: Duration.minutes(5),
      });

      const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);
      const refused = Effect.flip(sandbox.create(CREATE_ASK));
      const failure = yield* asked === 0 ? overMovingClock(refused) : refused;

      assert.ok(Predicate.isTagged(failure, "SandboxUnavailable"));
      assert.deepEqual(
        { retryable: failure.retryable, retryAfterSeconds: failure.retryAfterSeconds },
        { retryable: true, retryAfterSeconds },
      );
    }),
);

const START = {
  CREATE: "a create",
  RESUME: "a resume",
  GET_OR_CREATE: "a get-or-create of a paused box",
} as const;

it.effect.each(
  Object.values(START).flatMap((start) => [
    { start, adapter: "ComputeSDK", nativePercent: "0" },
    { start, adapter: "native", nativePercent: "100" },
  ]),
)(
  "$start on the $adapter adapter refused for one second is asked again and opens the one box",
  ({ start, nativePercent }) =>
    Effect.gen(function* () {
      vi.stubEnv("INSTABOX_API_KEY", "fixture-key");
      vi.stubEnv(NATIVE_PERCENT_CONFIG.INSTABOX, nativePercent);
      const box = { state: start === START.CREATE ? "running" : "suspended" };
      const machine = `/v1/machines/${MACHINE_ID}`;
      const startRoute = start === START.CREATE ? "/v1/machines" : `${machine}/resume`;
      const starts: string[] = [];

      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input));

        const operation = JSON.stringify({
          id: "op_fixture",
          state: "succeeded",
          machineId: MACHINE_ID,
        });

        if (url.pathname === machine) {
          return answered(200, JSON.stringify({ ...MACHINE, ...box }));
        }

        if (url.pathname.startsWith("/v1/operations/")) return answered(200, operation);

        if (init?.method !== "POST") return hostedInstabox(url, init);
        starts.push(url.pathname);

        if (starts.length === 1) {
          return answered(
            429,
            JSON.stringify({
              error: {
                code: "rate_limited",
                message: "sandbox start limit reached: 50 starts in the last minute",
                retryable: true,
                retryAfterSeconds: 1,
              },
            }),
          );
        }

        box.state = "running";

        return answered(200, operation);
      });

      const registry = yield* sandboxRegistry(yield* cloudSandboxEntries, {
        deploymentDefault: SANDBOX_PROVIDER.VERCEL,
        unextendedCap: Duration.minutes(5),
      });

      const sandbox = yield* registry.cloud(SANDBOX_PROVIDER.INSTABOX);

      const opening = {
        [START.CREATE]: sandbox.create(CREATE_ASK),
        [START.RESUME]: sandbox.resume(MACHINE_ID),
        [START.GET_OR_CREATE]: Effect.map(
          sandbox.getOrCreate({ ...CREATE_ASK, id: MACHINE_ID }),
          (got) => got.sandbox,
        ),
      }[start];

      const opened = yield* overMovingClock(opening);

      assert.equal(opened?.name, MACHINE_ID);
      assert.deepEqual(starts, [startRoute, startRoute]);
    }),
);
