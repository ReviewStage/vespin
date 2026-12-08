import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { zstdDecompressSync } from "node:zlib";
import { it } from "@effect/vitest";
import { hostSandboxNamed } from "@repo/database/models/host-sandboxes";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  sandboxRequestsWaiting,
} from "@repo/database/models/sandbox-request-store";
import { HOST_SANDBOX_STATE } from "@repo/database/schemas/host-sandbox";
import { getTestDB, openAccount, openHost } from "@repo/database/testing";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
  type SandboxRequest,
  sandboxRequestSchema,
} from "@repo/features/sandbox-request-wire";
import { HostSandbox, SandboxNameTaken, SandboxUnavailable } from "@repo/sandbox";
import { Duration, Effect, Exit, Layer, Option, Redacted, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { Sync } from "../../sync/watch.js";
import { ORGANIZATION_TAG } from "../agent-sandbox-open.js";
import { hostSandboxLayer } from "./host-sandbox.js";

const RING = `1:${Buffer.alloc(32, 7).toString("base64")}`;

const IMAGE = `sha256:${"a".repeat(64)}`;

const PLACEHOLDER = "fixture-placeholder";

const KEY = "fixture-key";

const GITHUB_BASIC = "Basic fixture-github";

const ENVIRONMENT: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(RING),
  titleAnthropicApiKey: undefined,
  previewApiKeys: {},
};

const POLICY = {
  hosts: {
    "api.anthropic.com": [{ headers: { "x-api-key": PLACEHOLDER }, set: { "x-api-key": KEY } }],
    "github.com": [
      { set: { authorization: GITHUB_BASIC } },
      { path: { exact: "/acme/relay.git/info/refs" }, set: { authorization: GITHUB_BASIC } },
    ],
  },
};

const BINDINGS = [
  { host: "api.anthropic.com", header: "x-api-key", placeholder: PLACEHOLDER, value: KEY },
  { host: "github.com", header: "authorization", value: GITHUB_BASIC },
];

const decodeRequest = Schema.decodeUnknownSync(sandboxRequestSchema);

const ring = Result.getOrThrow(parseKeyRing(Redacted.make(RING)));

const immediateSync = {
  watch: () =>
    Effect.succeed({
      next: Effect.as(Effect.yieldNow, []),
      heardAt: Effect.succeed(Option.none<number>()),
    }),
};

function answerOf(request: SandboxRequest): SandboxOutcome {
  const { DONE } = SANDBOX_OUTCOME;

  switch (request.kind) {
    case SANDBOX_REQUEST_KIND.CREATE:
      return { outcome: DONE, answer: { kind: request.kind, arch: DEVICE_ARCH.X64 } };
    case SANDBOX_REQUEST_KIND.GET:
      return { outcome: DONE, answer: { kind: request.kind, state: SANDBOX_VM_STATE.STOPPED } };
    case SANDBOX_REQUEST_KIND.RUN:
      return {
        outcome: DONE,
        answer: {
          kind: request.kind,
          exitCode: 0,
          stdout: request.args.command.join(" "),
          stderr: "",
        },
      };
    case SANDBOX_REQUEST_KIND.COMMAND_EXIT:
      return { outcome: DONE, answer: { kind: request.kind, exitCode: 3 } };
    case SANDBOX_REQUEST_KIND.STDERR_TAIL:
      return { outcome: DONE, answer: { kind: request.kind, stderr: `failed with ${KEY}` } };
    case SANDBOX_REQUEST_KIND.BATCH:
      return { outcome: DONE, answer: { kind: request.kind, outcomes: [] } };
    case SANDBOX_REQUEST_KIND.REPORT:
      return { outcome: DONE, answer: { kind: request.kind, wanted: [] } };
    default:
      return { outcome: DONE, answer: { kind: request.kind } };
  }
}

const fakeMachine = (host: { readonly userId: string; readonly deviceId: string }) =>
  Effect.gen(function* () {
    const seen: SandboxRequest[] = [];

    const answering = Effect.gen(function* () {
      for (const waiting of yield* sandboxRequestsWaiting(host.userId, host.deviceId)) {
        const claimed = yield* claimSandboxRequest(ring, host.userId, host.deviceId, waiting.id);

        if (Option.isNone(claimed)) continue;
        const request = decodeRequest({ kind: claimed.value.kind, args: claimed.value.args });
        seen.push(request);
        yield* answerSandboxRequest(
          ring,
          host.userId,
          host.deviceId,
          waiting.id,
          answerOf(request),
        );
      }

      yield* Effect.yieldNow;
    });

    yield* Effect.forkScoped(Effect.forever(answering));

    return seen;
  });

const openedHost = Effect.gen(function* () {
  const host = yield* openHost(yield* openAccount);
  const sandbox = yield* HostSandbox;
  const name = `agent-${randomUUID()}`;

  const ask = {
    name,
    from: { image: IMAGE },
    tags: { [ORGANIZATION_TAG]: host.organizationId },
    env: {},
    vcpus: 4,
    device: host.deviceId,
  };

  return { host, sandbox, name, ask };
});

const BUNDLE = new Uint8Array(4 * 1024 * 1024).fill(7);

const kindsOf = (seen: readonly SandboxRequest[]) => seen.map((request) => request.kind);

it.layer(
  Layer.mergeAll(
    getTestDB(),
    hostSandboxLayer.pipe(
      Layer.provide(Layer.merge(getTestDB(), Layer.succeed(HostedEnvironment, ENVIRONMENT))),
    ),
  ),
)("a host's sandboxes", (it) => {
  it.effect("carry each call to the machine and answer what it said", () =>
    Effect.gen(function* () {
      const { host, sandbox, name, ask } = yield* openedHost;
      const seen = yield* fakeMachine(host);

      const made = yield* sandbox.create(ask);
      const taken = yield* Effect.exit(sandbox.create(ask));
      const ran = yield* sandbox.run(name, { command: "uname", args: ["-a"] });

      const commandId = yield* sandbox.start(name, {
        command: "sleep",
        args: ["9"],
        user: "agent",
      });

      yield* sandbox.writeStdin(name, commandId, "hi");

      const exit = yield* sandbox.commandExit(name, commandId);
      const tail = yield* sandbox.commandStderrTail(name, commandId, [KEY]);
      yield* sandbox.kill(name, commandId);
      yield* sandbox.writeFiles(name, [
        { path: "/tmp/a", contents: new TextEncoder().encode("a"), mode: 0o644 },
        { path: "/tmp/bundle", contents: BUNDLE, mode: 0o644 },
      ]);
      const got = yield* sandbox.get(name);
      yield* sandbox.stop(name);
      assert.equal(yield* sandbox.touch(name), true);

      assert.equal(made.running, name);
      assert.deepEqual(taken, Exit.fail(new SandboxNameTaken({ call: "create" })));
      assert.deepEqual(ran, { exitCode: 0, stdout: "uname -a", stderr: "" });
      assert.equal(exit, 3);
      assert.equal(tail, "failed with [redacted]");
      assert.equal(got?.status, "stopped");
      assert.deepEqual(kindsOf(seen), [
        SANDBOX_REQUEST_KIND.CREATE,
        SANDBOX_REQUEST_KIND.RUN,
        SANDBOX_REQUEST_KIND.START_COMMAND,
        SANDBOX_REQUEST_KIND.WRITE_STDIN,
        SANDBOX_REQUEST_KIND.COMMAND_EXIT,
        SANDBOX_REQUEST_KIND.STDERR_TAIL,
        SANDBOX_REQUEST_KIND.KILL,
        SANDBOX_REQUEST_KIND.WRITE_FILES,
        SANDBOX_REQUEST_KIND.GET,
        SANDBOX_REQUEST_KIND.STOP,
      ]);
      assert.deepEqual(seen[0]?.args, {
        image: IMAGE,
        vcpus: 4,
        memoryMib: 8192,
        user: "agent",
        homeFolders: [],
        credentialBindings: [],
        tags: ask.tags,
        branchable: false,
      });

      const written = seen.find((request) => request.kind === SANDBOX_REQUEST_KIND.WRITE_FILES);
      assert.ok(written?.kind === SANDBOX_REQUEST_KIND.WRITE_FILES);
      const bundle = written.args.files.find((file) => file.path === "/tmp/bundle");
      assert.equal(bundle?.encoding, "zstd");
      assert.deepEqual(new Uint8Array(zstdDecompressSync(bundle.contents)), BUNDLE);

      const row = Option.getOrThrow(yield* hostSandboxNamed(name));
      assert.equal(row.arch, DEVICE_ARCH.X64);
      assert.equal(row.desiredState, HOST_SANDBOX_STATE.STOPPED);
    }).pipe(Effect.scoped, Effect.provideService(Sync, immediateSync)),
  );

  it.effect("send the last policy set again after every start", () =>
    Effect.gen(function* () {
      const { host, sandbox, name, ask } = yield* openedHost;
      const seen = yield* fakeMachine(host);

      yield* sandbox.create(ask);
      yield* sandbox.updateNetworkPolicy(name, POLICY);
      yield* sandbox.stop(name);
      yield* sandbox.resume(name);

      assert.deepEqual(kindsOf(seen).slice(1), [
        SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
        SANDBOX_REQUEST_KIND.STOP,
        SANDBOX_REQUEST_KIND.START,
        SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
      ]);
      assert.deepEqual(seen[1]?.args, { bindings: BINDINGS });
      assert.deepEqual(seen[4]?.args, { bindings: BINDINGS });
    }).pipe(Effect.scoped, Effect.provideService(Sync, immediateSync)),
  );

  it.effect("refuse a policy rule a binding cannot express", () =>
    Effect.gen(function* () {
      const { host, sandbox, name, ask } = yield* openedHost;
      const seen = yield* fakeMachine(host);

      yield* sandbox.create(ask);

      const refused = yield* Effect.exit(
        sandbox.updateNetworkPolicy(name, {
          hosts: {
            "api.openai.com": [{ path: { startsWith: "/v1" }, set: { authorization: KEY } }],
          },
        }),
      );

      assert.ok(Exit.isFailure(refused));
      assert.deepEqual(kindsOf(seen), [SANDBOX_REQUEST_KIND.CREATE]);
    }).pipe(Effect.scoped, Effect.provideService(Sync, immediateSync)),
  );

  it.effect("fail a call while the machine is offline, but stand a delete as wanted", () =>
    Effect.gen(function* () {
      const { host, sandbox, name, ask } = yield* openedHost;
      yield* Effect.scoped(Effect.andThen(fakeMachine(host), sandbox.create(ask)));
      yield* TestClock.adjust(Duration.hours(1));

      const ran = yield* Effect.exit(sandbox.run(name, { command: "true", args: [] }));
      yield* sandbox.delete(name);

      assert.ok(Exit.isFailure(ran));
      assert.ok(Option.getOrThrow(Exit.findErrorOption(ran)) instanceof SandboxUnavailable);
      assert.equal(
        Option.getOrThrow(yield* hostSandboxNamed(name)).desiredState,
        HOST_SANDBOX_STATE.DELETED,
      );
    }).pipe(Effect.provideService(Sync, immediateSync)),
  );
});
