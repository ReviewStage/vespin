import { assert, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Logger, Predicate, Redacted } from "effect";
import { TestClock } from "effect/testing";
import { isFinalRefusal, isSandboxLocked, SANDBOX_ROUTED_PORT } from "../vocabulary.js";
import { ASK, bodyOf, hostedInstabox, json, LIFETIME, refusal } from "./instabox-transport-fake.js";
import { sandboxProviderContract } from "./provider-contract.js";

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
    said: "a machine quota Instabox calls retryable",
    answer: () => refusal(429, "quota_exceeded", true),
    tag: "SandboxPlanLimit",
  },
  {
    said: "too many calls at once",
    answer: () => refusal(429, "concurrency_limit", true),
    tag: "SandboxUnavailable",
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

it.effect.each([
  { asked: 31, retryAfterSeconds: 31 },
  { asked: 0, retryAfterSeconds: undefined },
])(
  "a start refused by a rate limit for $asked seconds waits only a positive time",
  ({ asked, retryAfterSeconds }) =>
    Effect.gen(function* () {
      const { provider } = hostedInstabox(({ method }) =>
        method === "POST"
          ? json(429, {
              error: {
                code: "rate_limited",
                message: "sandbox start limit reached",
                retryAfterSeconds: asked,
              },
            })
          : undefined,
      );

      const failure = yield* Effect.flip(provider.create(ASK));

      assert.ok(Predicate.isTagged(failure, "SandboxUnavailable"));
      assert.deepStrictEqual(
        { retryable: failure.retryable, retryAfterSeconds: failure.retryAfterSeconds },
        { retryable: true, retryAfterSeconds },
      );
    }),
);

it.effect("a machine Instabox locked refuses for good, even when it says to try again", () =>
  Effect.gen(function* () {
    const { provider, machines } = hostedInstabox(({ path }) =>
      path.endsWith("/resume")
        ? refusal(403, "machine_locked", true, "machine is locked until 2027-01-02T00:00:00Z")
        : undefined,
    );

    const { name } = yield* provider.create(ASK);
    Object.assign(machines.get(name) ?? {}, { state: "suspended", operationId: null });

    const failure = yield* Effect.flip(provider.start(name));

    assert.isTrue(isSandboxLocked(failure));
    assert.isTrue(isFinalRefusal(failure));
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

it.effect("a create whose operation fails deletes the machine it made", () =>
  Effect.gen(function* () {
    const { provider, machines } = hostedInstabox(({ path }) =>
      path === "/v1/operations/op_m_0" && machines.size === 1
        ? json(200, { ...FAILED_CREATE, error: { code: "no_capacity", retryable: true } })
        : undefined,
    );

    const failure = yield* Effect.flip(provider.create(ASK));

    assert.isTrue(Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable);
    assert.strictEqual(machines.size, 0);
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
