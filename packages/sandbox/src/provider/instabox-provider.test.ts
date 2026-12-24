import { assert, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Logger, Predicate, Redacted, type Schema } from "effect";
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { BeforeSandboxDelete, type SandboxDeleting } from "../sandbox.js";
import { SANDBOX_ROUTED_PORT, type SandboxCreate } from "../vocabulary.js";
import { instaboxProvider } from "./instabox-provider.js";
import { sandboxProviderContract } from "./provider-contract.js";

const FIXTURE_KEY = "fixture-instabox-key";

const CREATED_AT = "2026-10-13T09:12:04Z";

const LIFETIME = Duration.hours(5);

const ASK: SandboxCreate = {
  label: "adapter-fixture",
  from: { blank: true },
  tags: { task: "fixture" },
  env: {},
};

interface FakeMachine {
  readonly id: string;
  readonly env: Readonly<Record<string, string>>;
  readonly files: Map<string, Uint8Array<ArrayBuffer>>;
  state: string;
  autoSuspendAfterSeconds: number;
  operationId: string | null;
}

interface Asked {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

type Intercepted = (asked: Asked) => Response | undefined;

const json = (status: number, body: Schema.Json) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const refusal = (status: number, code: string, retryable = false, message = `said ${code}`) =>
  json(status, {
    error: { code, message, requestId: "req_fixture", retryable, operationId: null },
  });

const askedOf = (request: HttpClientRequest.HttpClientRequest, url: URL): Asked => ({
  method: request.method,
  path: url.pathname,
  query: url.searchParams,
  headers: request.headers,
  bytes: Predicate.isTagged(request.body, "Uint8Array")
    ? new Uint8Array(request.body.body)
    : new Uint8Array(),
});

const bodyOf = ({ bytes }: Asked) => JSON.parse(new TextDecoder().decode(bytes));

function hostedInstabox(
  intercepted: Intercepted = () => undefined,
  answerHeld: (asked: Asked) => Effect.Effect<void> = () => Effect.void,
) {
  const createdUnder = new Map<string | undefined, string>();
  const machines = new Map<string, FakeMachine>();
  const snapshots = new Map<string, FakeMachine["files"]>();
  const asked: Asked[] = [];
  let made = 0;

  const operation = (machineId: string, state = "queued") => ({
    id: `op_${machineId}`,
    machineId,
    type: "create",
    state,
    error: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  });

  const machineAnswer = (machine: FakeMachine) => ({
    id: machine.id,
    name: ASK.label,
    state: machine.state,
    desiredState: machine.state,
    revision: 3,
    operationId: machine.operationId,
    template: { id: "agent-browser", version: "2026-10-13.10", digest: "sha256:fixture" },
    spec: { vcpus: 4, memMiB: 8192, persistentDiskGiB: 20 },
    storage: { sizeGiB: 20, mountPath: "/data", persistent: true, synced: true },
    runtime: { ready: true },
    autoSuspendAfterSeconds: machine.autoSuspendAfterSeconds,
    metadata: ASK.tags,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  });

  const ran = (machine: FakeMachine, request: Asked): Effect.Effect<Response> => {
    const { cmd, envs, timeoutSeconds } = bodyOf(request);

    const answer = (exitCode: number, stdout: string, stderr: string, timedOut = false) =>
      json(200, { stdout, stderr, exitCode, timedOut, truncated: false });

    if (cmd.includes("exec 'sleep' 'infinity'")) {
      return Effect.as(Effect.sleep(Duration.seconds(timeoutSeconds)), answer(124, "", "", true));
    }

    if (cmd.includes("exec 'printenv'")) {
      const env = { ...machine.env, ...envs };

      return Effect.succeed(answer(0, `${env.FROM_CREATE}\n${env.FROM_COMMAND}\n`, ""));
    }

    return Effect.succeed(cmd.includes("exit 3") ? answer(3, "out", "err") : answer(0, "", ""));
  };

  const changedTo = (machine: FakeMachine, from: string, to: string) => {
    if (machine.state !== from) return refusal(409, "operation_conflict");
    machine.state = to;

    return json(202, operation(machine.id));
  };

  const onMachine = (
    machine: FakeMachine,
    route: string,
    request: Asked,
  ): Effect.Effect<Response> => {
    const offline = machine.state !== "running";

    switch (`${request.method} ${route}`) {
      case "GET ":
        return Effect.succeed(json(200, machineAnswer(machine)));
      case "PATCH ":
        machine.autoSuspendAfterSeconds = bodyOf(request).autoSuspendAfterSeconds;

        return Effect.succeed(json(200, machineAnswer(machine)));
      case "DELETE ":
        if (request.headers["x-confirm-delete"] !== machine.id) {
          return Effect.succeed(refusal(409, "delete_confirmation_required"));
        }

        machines.delete(machine.id);

        return Effect.succeed(json(202, operation(machine.id)));
      case "POST suspend":
        return Effect.succeed(changedTo(machine, "running", "suspended"));
      case "POST resume":
        return Effect.succeed(changedTo(machine, "suspended", "running"));
      case "POST start":
        return Effect.succeed(changedTo(machine, "stopped", "running"));
      default:
    }

    if (offline) return Effect.succeed(refusal(409, "machine_not_running"));
    const path = request.query.get("path") ?? "";

    switch (`${request.method} ${route}`) {
      case "POST exec":
        return ran(machine, request);
      case "PUT files":
        machine.files.set(path, request.bytes);

        return Effect.succeed(json(201, { path, size: request.bytes.byteLength, created: true }));

      case "GET files/content": {
        const contents = machine.files.get(path);

        return Effect.succeed(
          contents === undefined ? refusal(404, "not_found") : new Response(contents),
        );
      }

      case "POST ports": {
        const { port } = bodyOf(request);
        const url = `https://${port}-fixture.instabox.tech`;

        return Effect.succeed(
          json(201, {
            port,
            url,
            access: "private",
            token: "ibp_fixture",
            tokenUrl: `${url}/?_token=ibp_fixture`,
            createdAt: CREATED_AT,
          }),
        );
      }

      case "POST snapshots": {
        const id = `sn_${snapshots.size}`;
        snapshots.set(id, new Map(machine.files));

        return Effect.succeed(json(202, { id, status: "pending" }));
      }

      default:
        return Effect.succeed(refusal(400, "bad_request"));
    }
  };

  const answerTo = (request: Asked): Effect.Effect<Response> => {
    const [, , collection, id = "", ...route] = request.path.split("/");

    if (request.headers["x-api-key"] !== FIXTURE_KEY) {
      return Effect.succeed(refusal(401, "invalid_key"));
    }

    if (request.method === "POST" && collection === "machines" && id === "") {
      const key = request.headers["idempotency-key"];
      const before = createdUnder.get(key);

      if (before !== undefined) return Effect.succeed(json(202, operation(before)));
      const { env = {}, snapshotId, autoSuspendAfterSeconds } = bodyOf(request);
      const kept = snapshotId === undefined ? new Map() : snapshots.get(snapshotId);

      if (kept === undefined) return Effect.succeed(refusal(404, "not_found"));

      const machine: FakeMachine = {
        id: `m_${made++}`,
        env,
        files: new Map(kept),
        state: "running",
        autoSuspendAfterSeconds,
        operationId: null,
      };

      machines.set(machine.id, machine);
      createdUnder.set(key, machine.id);

      return Effect.succeed(json(202, operation(machine.id)));
    }

    if (collection === "operations") {
      return Effect.succeed(json(200, operation(id.replace("op_", ""), "succeeded")));
    }

    if (collection === "snapshots") return Effect.succeed(json(200, { id, status: "ready" }));
    const machine = machines.get(id);

    return machine === undefined
      ? Effect.succeed(refusal(404, "not_found"))
      : onMachine(machine, route.join("/"), request);
  };

  const client = HttpClient.make((request, url) => {
    const one = askedOf(request, url);
    asked.push(one);
    const early = intercepted(one);

    return (early === undefined ? answerTo(one) : Effect.succeed(early)).pipe(
      Effect.tap(() => answerHeld(one)),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    );
  });

  return {
    machines,
    asked,
    provider: instaboxProvider({
      apiKey: Redacted.make(FIXTURE_KEY),
      client,
      lifetime: LIFETIME,
    }),
  };
}

sandboxProviderContract("Instabox's HTTP API", () => hostedInstabox().provider);

it.effect.each([
  {
    said: "a refused key",
    answer: () => refusal(401, "invalid_key"),
    tag: "SandboxCredentialRefused",
  },
  {
    said: "a missing scope",
    answer: () => refusal(403, "missing_scope"),
    tag: "SandboxCredentialRefused",
  },
  {
    said: "a spent plan",
    answer: () => refusal(402, "spend_limit_reached"),
    tag: "SandboxPlanLimit",
  },
  {
    said: "a refused size",
    answer: () => refusal(400, "spec_not_allowed"),
    tag: "SandboxPlanLimit",
  },
  { said: "a missing card", answer: () => refusal(403, "card_required"), tag: "SandboxPlanLimit" },
  {
    said: "a full machine quota",
    answer: () => refusal(429, "quota_exceeded"),
    tag: "SandboxPlanLimit",
  },
  {
    said: "a taken name",
    answer: () => refusal(409, "operation_conflict"),
    tag: "SandboxNameTaken",
  },
  {
    said: "a rate limit",
    answer: () => refusal(429, "rate_limited", true),
    tag: "SandboxUnavailable",
  },
  {
    said: "an answer with no body",
    answer: () => new Response(null, { status: 500 }),
    tag: "SandboxUnavailable",
  },
])("a create met by $said fails as $tag", ({ answer, tag }) =>
  Effect.gen(function* () {
    const { provider } = hostedInstabox(({ method }) => (method === "POST" ? answer() : undefined));

    assert.strictEqual((yield* Effect.flip(provider.create(ASK)))._tag, tag);
  }),
);

it.effect("a create from a snapshot that no longer stands fails as SnapshotGone", () =>
  Effect.gen(function* () {
    const { provider } = hostedInstabox();

    const failure = yield* Effect.flip(
      provider.create({ ...ASK, from: { snapshotId: "sn_missing" } }),
    );

    assert.strictEqual(failure._tag, "SnapshotGone");
  }),
);

it.effect("a path the sandbox refuses is no refusal of the deployment's credential", () =>
  Effect.gen(function* () {
    const { provider } = hostedInstabox(({ method }) =>
      method === "PUT" ? refusal(403, "permission_denied") : undefined,
    );

    const { name } = yield* provider.create(ASK);

    const failure = yield* Effect.flip(
      provider.writeFiles(name, [{ path: "/root/x", contents: new Uint8Array(), mode: 0o600 }]),
    );

    assert.strictEqual(failure._tag, "SandboxUnavailable");
  }),
);

it.effect("a refusal that quotes the key does not carry it", () =>
  Effect.gen(function* () {
    const quoted = `ibk_${"a1B2".repeat(13)}`;

    const { provider } = hostedInstabox(() =>
      refusal(401, "invalid_key", false, `no such key: ${quoted}`),
    );

    const failure = yield* Effect.flip(provider.find("m_0"));

    assert.notInclude(failure.message, quoted);
  }),
);

it.effect.each([
  { lifetime: undefined, archiveSeconds: Duration.toSeconds(LIFETIME) },
  { lifetime: Duration.seconds(1), archiveSeconds: 60 },
  { lifetime: Duration.infinity, archiveSeconds: undefined },
])("a sandbox asked to live $lifetime is archived after $archiveSeconds seconds", (expected) =>
  Effect.gen(function* () {
    const { provider, asked } = hostedInstabox();

    yield* provider.create({
      ...ASK,
      ...(expected.lifetime === undefined ? undefined : { lifetime: expected.lifetime }),
    });

    const [first] = asked;
    assert.isDefined(first);

    assert.deepStrictEqual(bodyOf(first), {
      name: ASK.label,
      metadata: ASK.tags,
      vault: false,
      autoSuspendAfterSeconds: 0,
      ...(expected.archiveSeconds === undefined
        ? undefined
        : { archiveSeconds: expected.archiveSeconds }),
    });
  }),
);

const FAILED_CREATE = { id: "op_m_0", machineId: "m_0", state: "failed" };

it.effect("a create whose operation fails deletes the machine it made, charged first", () =>
  Effect.gen(function* () {
    const deleting: SandboxDeleting[] = [];

    const { provider, machines } = hostedInstabox(({ path }) =>
      path === "/v1/operations/op_m_0" && machines.size === 1
        ? json(200, { ...FAILED_CREATE, error: { code: "no_capacity", retryable: true } })
        : undefined,
    );

    const failure = yield* Effect.flip(provider.create(ASK)).pipe(
      Effect.provideService(BeforeSandboxDelete, (each) =>
        Effect.sync(() => void deleting.push(each)),
      ),
    );

    assert.isTrue(Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable);
    assert.strictEqual(machines.size, 0);
    assert.deepStrictEqual(deleting, [{ name: "m_0", provider: provider.name }]);
  }),
);

it.effect("a failed create whose machine cannot be deleted names it", () =>
  Effect.gen(function* () {
    const { provider } = hostedInstabox(({ method, path }) => {
      if (method === "DELETE") return refusal(500, "internal");

      return path.startsWith("/v1/operations/")
        ? json(200, { ...FAILED_CREATE, error: { code: "internal" } })
        : undefined;
    });

    const failure = yield* Effect.flip(provider.create(ASK)).pipe(Effect.provide(Logger.layer([])));

    assert.isTrue(Predicate.isTagged(failure, "SandboxLeftBehind") && failure.instanceId === "m_0");
  }),
);

it.effect("an interrupted create deletes the machine it made", () =>
  Effect.gen(function* () {
    const { provider, machines } = hostedInstabox(({ path }) =>
      path === "/v1/operations/op_m_0" && machines.size === 1
        ? json(200, { ...FAILED_CREATE, state: "running" })
        : undefined,
    );

    const creating = yield* Effect.forkChild(provider.create(ASK));
    yield* TestClock.adjust(Duration.seconds(2));
    assert.strictEqual(machines.size, 1);
    yield* Fiber.interrupt(creating);

    assert.strictEqual(machines.size, 0);
  }),
);

it.effect(
  "a start waits out the suspend under way, then resumes and turns the idle pause off",
  () =>
    Effect.gen(function* () {
      let polls = 0;

      const { provider, machines } = hostedInstabox(({ path }) => {
        const machine = machines.get("m_0");

        if (path !== "/v1/operations/op_suspend" || machine === undefined) return undefined;
        polls += 1;

        if (polls < 3) return json(200, { id: "op_suspend", machineId: "m_0", state: "running" });
        Object.assign(machine, { state: "suspended", operationId: null });

        return json(200, { id: "op_suspend", machineId: "m_0", state: "succeeded" });
      });

      const { name } = yield* provider.create(ASK);
      const machine = machines.get(name);
      assert.isDefined(machine);

      Object.assign(machine, {
        state: "suspending",
        operationId: "op_suspend",
        autoSuspendAfterSeconds: 1800,
      });

      const starting = yield* Effect.forkChild(provider.start(name));
      yield* TestClock.adjust(Duration.seconds(5));

      assert.strictEqual((yield* Fiber.join(starting))?.name, name);
      assert.deepInclude(machine, { state: "running", autoSuspendAfterSeconds: 0 });
    }),
);

it.effect(
  "a change retried after a gateway error keeps its idempotency key, and an exec is never retried",
  () =>
    Effect.gen(function* () {
      const failing = new Set(["/v1/machines", "/v1/machines/m_0/exec"]);

      const { provider, asked } = hostedInstabox(({ path }) =>
        failing.delete(path) ? new Response(null, { status: 502 }) : undefined,
      );

      const creating = yield* Effect.forkChild(provider.create(ASK));
      yield* TestClock.adjust(Duration.seconds(5));
      const { name } = yield* Fiber.join(creating);

      const keys = asked
        .filter(({ path }) => path === "/v1/machines")
        .map(({ headers }) => headers["idempotency-key"]);

      assert.strictEqual(keys.length, 2);
      assert.isDefined(keys[0]);
      assert.strictEqual(keys[0], keys[1]);

      const refused = yield* Effect.flip(provider.run(name, { command: "true", args: [] }));

      assert.strictEqual(refused._tag, "SandboxUnavailable");
      assert.strictEqual(asked.filter(({ path }) => path.endsWith("/exec")).length, 1);
    }),
);

it.effect("a port is published private, with its token outside the URL", () =>
  Effect.gen(function* () {
    const { provider, asked } = hostedInstabox();
    const { name } = yield* provider.create(ASK);
    const { url, token } = yield* provider.openPort(name, SANDBOX_ROUTED_PORT);
    const published = asked.at(-1);
    assert.isDefined(published);

    assert.deepStrictEqual(bodyOf(published), {
      port: SANDBOX_ROUTED_PORT,
      access: "private",
      rotateToken: true,
    });
    assert.notInclude(url, "ibp_fixture");
    assert.strictEqual(token === undefined ? undefined : Redacted.value(token), "ibp_fixture");
  }),
);

it.effect("a create interrupted before its answer deletes the machine it made", () =>
  Effect.gen(function* () {
    const { provider, machines } = hostedInstabox(undefined, ({ path }) =>
      path === "/v1/machines" ? Effect.sleep(Duration.seconds(5)) : Effect.void,
    );

    const creating = yield* Effect.forkChild(provider.create(ASK));
    yield* TestClock.adjust(Duration.seconds(1));
    assert.strictEqual(machines.size, 1);
    const interrupting = yield* Effect.forkChild(Fiber.interrupt(creating));
    yield* TestClock.adjust(Duration.seconds(5));
    yield* Fiber.join(interrupting);

    assert.strictEqual(machines.size, 0);
  }),
);

it.effect("a create whose answer never came is asked again for the same machine", () =>
  Effect.gen(function* () {
    let held = false;

    const { provider, machines } = hostedInstabox(undefined, ({ path }) => {
      if (path !== "/v1/machines" || held) return Effect.void;
      held = true;

      return Effect.never;
    });

    const creating = yield* Effect.forkChild(provider.create(ASK));
    yield* TestClock.adjust(Duration.minutes(2));
    const { name } = yield* Fiber.join(creating);

    assert.deepStrictEqual([...machines.keys()], [name]);
  }),
);

it.effect("a start whose wait for the operation under way fails starts nothing", () =>
  Effect.gen(function* () {
    const { provider, machines, asked } = hostedInstabox(({ path }) =>
      path === "/v1/operations/op_suspend" ? refusal(500, "internal") : undefined,
    );

    const { name } = yield* provider.create(ASK);
    const machine = machines.get(name);
    assert.isDefined(machine);
    Object.assign(machine, { state: "suspending", operationId: "op_suspend" });
    const failure = yield* Effect.flip(provider.start(name));

    assert.strictEqual(failure._tag, "SandboxUnavailable");
    assert.isFalse(asked.some(({ path }) => /\/(?:start|resume)$/u.test(path)));
  }),
);
