import { assert, describe, it } from "@effect/vitest";
import { SANDBOX_PROVIDER, type SandboxProviderKey } from "@repo/wire";
import { Sandbox as VercelSandbox } from "@vercel/sandbox";
import { ConfigProvider, Duration, Effect, Tracer } from "effect";
import { afterEach, beforeEach, vi } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import { sandboxRegistry } from "../registry.js";
import { memorySandbox } from "../testing/memory-sandbox.js";
import {
  SANDBOX_ROUTED_PORT,
  SANDBOX_STATUS,
  type SandboxCreate,
  SandboxGone,
} from "../vocabulary.js";
import { cloudSandboxEntries, NATIVE_PERCENT_CONFIG } from "./cloud-sandbox-entries.js";
import { computeSandboxProvider } from "./compute-sandbox-provider.js";
import { FIXTURE_KEY, hostedInstabox } from "./instabox-transport-fake.js";
import { inNativeShare, nativelyShared } from "./native-share.js";
import { vercelTransport } from "./vercel-transport-fake.js";

const ASK: SandboxCreate = { label: "share-fixture", from: { blank: true }, tags: {}, env: {} };

const FILE = { path: "/tmp/share/bytes", contents: new Uint8Array([0, 255, 10]), mode: 0o644 };

const ACCESS = {
  VERCEL_TOKEN: "fixture-token",
  VERCEL_TEAM_ID: "team_fixture",
  VERCEL_PROJECT_ID: "prj_fixture",
  INSTABOX_API_KEY: FIXTURE_KEY,
};

beforeEach(() => {
  for (const [name, value] of Object.entries(ACCESS)) vi.stubEnv(name, value);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function vercelFaked() {
  const { fetch } = vercelTransport();
  const { create, get } = VercelSandbox;

  vi.spyOn(VercelSandbox, "create").mockImplementation((params) =>
    create.call(VercelSandbox, { ...params, fetch }),
  );
  vi.spyOn(VercelSandbox, "get").mockImplementation((params) =>
    get.call(VercelSandbox, { ...params, fetch }),
  );
}

const instaboxOfEveryTest = hostedInstabox();

function instaboxFaked() {
  vi.spyOn(globalThis, "fetch").mockImplementation(instaboxOfEveryTest.fetch);
}

const entriesWith = (settings: Readonly<Record<string, string>>) =>
  cloudSandboxEntries.pipe(
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({ ...ACCESS, ...settings }))),
  );

const servedAt = (provider: SandboxProviderKey, settings: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const registry = yield* sandboxRegistry(yield* entriesWith(settings), {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.hours(5),
    });

    return yield* registry.cloud(provider);
  });

const spanAttributes = <A, E, R>(effect: Effect.Effect<A, E, R>) => {
  const spans: Tracer.NativeSpan[] = [];

  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);

      return span;
    },
  });

  return Effect.as(Effect.withTracer(effect, tracer), spans);
};

describe.each([
  {
    provider: SANDBOX_PROVIDER.VERCEL,
    setting: NATIVE_PERCENT_CONFIG.VERCEL,
    faked: vercelFaked,
  },
  {
    provider: SANDBOX_PROVIDER.INSTABOX,
    setting: NATIVE_PERCENT_CONFIG.INSTABOX,
    faked: instaboxFaked,
  },
])("$provider", ({ provider, setting, faked }) => {
  beforeEach(faked);

  it.effect(
    "a sandbox made and paused through ComputeSDK is found, woken, and driven natively",
    () =>
      Effect.gen(function* () {
        const before = yield* servedAt(provider, {});
        const after = yield* servedAt(provider, { [setting]: "100" });
        const made = yield* before.create(ASK);
        const found = yield* after.get(made.name);

        assert.deepStrictEqual(
          { name: found?.name, running: found?.running, status: found?.status },
          { name: made.name, running: made.running, status: SANDBOX_STATUS.RUNNING },
        );

        yield* after.writeFiles(made, [FILE]);
        yield* before.pause(made);
        assert.strictEqual((yield* after.get(made.name))?.status, SANDBOX_STATUS.STOPPED);

        const { sandbox: woken, created } = yield* after.getOrCreate({ ...ASK, id: made.name });
        assert.deepStrictEqual([woken.name, created], [made.name, false]);

        const ran = yield* after.run(woken, {
          command: "sh",
          args: ["-c", "printf out; printf err >&2; exit 3"],
        });

        assert.deepStrictEqual(ran, { exitCode: 3, stdout: "out", stderr: "err" });
        assert.deepStrictEqual(yield* after.readFile(woken, FILE.path, 16), FILE.contents);
        assert.strictEqual(
          (yield* after.route(woken, SANDBOX_ROUTED_PORT)).port,
          SANDBOX_ROUTED_PORT,
        );

        yield* after.delete(made.name);
        assert.isUndefined(yield* before.get(made.name));
      }),
  );

  it.effect("a sandbox made and paused natively is woken through ComputeSDK after a revert", () =>
    Effect.gen(function* () {
      const native = yield* servedAt(provider, { [setting]: "100" });
      const reverted = yield* servedAt(provider, { [setting]: "0" });
      const made = yield* native.create(ASK);
      yield* native.pause(made);
      const { sandbox, created } = yield* reverted.getOrCreate({ ...ASK, id: made.name });

      assert.deepStrictEqual([sandbox.name, created], [made.name, false]);
      assert.strictEqual((yield* native.get(made.name))?.running, sandbox.running);
    }),
  );

  it.effect.each([
    { settings: {}, adapter: "computesdk" },
    { settings: { [setting]: "100" }, adapter: "native" },
  ])("settings $settings open a sandbox through $adapter", ({ settings, adapter }) =>
    Effect.gen(function* () {
      const service = yield* servedAt(provider, settings);
      const spans = yield* spanAttributes(service.getOrCreate(ASK));
      const open = spans.find(({ name }) => name === "web/sandboxOpen");

      assert.deepStrictEqual(Object.fromEntries(open?.attributes ?? []), {
        "sandbox.provider": provider,
        "sandbox.adapter": adapter,
        "sandbox.opening": "create",
      });
    }),
  );
});

it.effect.each(["101", "-1", "2.5", "all"])("a share of %s is refused, not read as none", (said) =>
  Effect.gen(function* () {
    const failure = yield* Effect.flip(entriesWith({ [NATIVE_PERCENT_CONFIG.VERCEL]: said }));

    assert.include(failure.message, NATIVE_PERCENT_CONFIG.VERCEL);
  }),
);

it("a sandbox stays native as the share grows, and a tenth of them are native at 10", () => {
  const names = Array.from({ length: 5000 }, (_, index) => `agent-sandbox-${index}`);
  const tenth = names.filter((name) => inNativeShare(name, 10));

  assert.isTrue(tenth.every((name) => inNativeShare(name, 50)));
  assert.approximately(tenth.length / names.length, 0.1, 0.02);
  assert.isFalse(names.some((name) => inNativeShare(name, 0)));
  assert.isTrue(names.every((name) => inNativeShare(name, 100)));
});

it.effect("a wrapped call after a native pause does not reach the sandbox it held before", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({ pauses: true });
    const config = { vcpus: memory.service.defaultVcpus, commands: memory.commands };
    const wrapped = computeSandbox(memory.provider, config);
    const native = computeSandboxProvider(computeSandbox(memory.provider, config));
    const shared = nativelyShared(wrapped, native, 100);
    const made = yield* shared.create(ASK);
    yield* shared.start(made.name, { command: "true", args: [], sudo: false });
    yield* shared.pause(made.name);

    const refused = yield* Effect.flip(
      shared.start(made.name, { command: "true", args: [], sudo: false }),
    );

    assert.instanceOf(refused, SandboxGone);
  }),
);
