import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Duration, Effect, Fiber, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { MEMORY_CALL } from "./testing/memory-provider.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import { COMMAND_GONE, SANDBOX_IDS, SANDBOX_STATUS, type SandboxError } from "./vocabulary.js";

const NAME = "agent-sandbox-fixture";
const PROVIDER_ID = "sbx_fixture0123";
const SECRET = "fixture-secret-env-value-0123456789";

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

function detailOf(failure: SandboxError): string | undefined {
  return Predicate.isTagged(failure, "SandboxUnavailable") ? failure.detail : undefined;
}

it.effect("a secret a provider echoes back is redacted from the detail", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.CREATE ? { status: 400, message: `env SECRET=${SECRET}` } : undefined,
    });

    const failure = yield* Effect.flip(memory.service.create(CREATE_ASK));

    assert.match(detailOf(failure) ?? "", /env SECRET=\[redacted\]/u);
    assert.equal(failure.message.includes(SECRET), false);
  }),
);

it.effect.each([
  {
    said: "a plan limit is its own refusal and never taken again",
    refusal: {
      status: 429,
      message: "machine cap reached",
      code: "quota_exceeded",
      retryable: false,
    },
    answered: { tag: "SandboxPlanLimit", retryable: false, limit: "quota_exceeded" },
  },
  {
    said: "a plan limit named in the answered body wins over the error's own kind",
    refusal: {
      status: 402,
      message: "insufficient credits",
      code: "Api",
      retryable: false,
      body: { error: { type: "billing_error", code: "credits_exhausted" } },
    },
    answered: { tag: "SandboxPlanLimit", retryable: false, limit: "credits_exhausted" },
  },
  {
    said: "a 429 the provider marks retryable is taken again",
    refusal: {
      status: 429,
      message: "too many in flight",
      code: "concurrency_limit",
      retryable: true,
    },
    answered: { tag: "SandboxUnavailable", retryable: true, limit: undefined },
  },
  {
    said: "a refusal the provider marks not retryable is not taken again, whatever its status",
    refusal: { status: 503, message: "spec cannot run", code: "invalid_spec", retryable: false },
    answered: { tag: "SandboxUnavailable", retryable: false, limit: undefined },
  },
  {
    said: "a 401 is the provider refusing the deployment's credential, never taken again",
    refusal: { status: 401, message: "unauthorized" },
    answered: { tag: "SandboxCredentialRefused", retryable: false, limit: undefined },
  },
  {
    said: "an expired key's code is the provider refusing the deployment's credential, whatever its status",
    refusal: { message: "API key has expired", code: "api_key_expired" },
    answered: { tag: "SandboxCredentialRefused", retryable: false, limit: undefined },
  },
])("$said", ({ refusal, answered }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) => (call === MEMORY_CALL.CREATE ? refusal : undefined),
    });

    const failure = yield* Effect.flip(memory.service.create(CREATE_ASK));

    assert.deepEqual(
      {
        tag: failure._tag,
        retryable: Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable === true,
        limit: Predicate.isTagged(failure, "SandboxPlanLimit") ? failure.code : undefined,
      },
      answered,
    );
    assert.equal(
      failure.message.startsWith("the sandbox provider refused this deployment's credential: "),
      answered.tag === "SandboxCredentialRefused",
    );
  }),
);

it.effect.each([
  { said: "by status", refusal: { status: 404, message: "sandbox not found" } },
  { said: "by its code alone", refusal: { message: "no such sailbox", code: "NotFound" } },
])("deleting a sandbox the provider no longer has succeeds, told $said", ({ refusal }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) => (call === MEMORY_CALL.DESTROY ? refusal : undefined),
    });

    yield* memory.service.delete(NAME);
  }),
);

const ENV = { NO_COLOR: "1" };

const TAGS = { sessionId: "session-fixture" };

it.effect.each([
  {
    said: "a provider that takes them is sent a restore's size, env and tags",
    hooks: {},
    config: {},
    restored: { vcpus: 2, env: ENV, tags: TAGS },
    blankTags: TAGS,
  },
  {
    said: "a restore the provider keeps whole is sent no size or env, and tags only where taken",
    hooks: { restoreKeepsSize: true },
    config: { tags: false, restoreEnv: false },
    restored: { vcpus: undefined, env: {}, tags: {} },
    blankTags: {},
  },
])("$said", ({ hooks, config, restored, blankTags }) =>
  Effect.gen(function* () {
    const memory = memorySandbox(hooks, config);

    yield* memory.service.create({ ...CREATE_ASK, label: "blank", vcpus: 2, env: ENV, tags: TAGS });

    yield* memory.service.create({
      ...CREATE_ASK,
      label: "restored",
      from: { snapshotId: "snap_fixture" },
      vcpus: 2,
      env: ENV,
      tags: TAGS,
    });

    assert.deepEqual(
      memory.state.made.map(({ name, vcpus, env, tags }) => ({ name, vcpus, env, tags })),
      [
        { name: "blank", vcpus: 2, env: ENV, tags: blankTags },
        { name: "restored", ...restored },
      ],
    );
  }),
);

it.effect(
  "a command's env reaches it through a file it deletes, never its argv or job files, and a detached one reads back its end",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      const opened = yield* memory.service.create(CREATE_ASK);

      const commandId = yield* memory.service.start(opened, {
        command: "node",
        args: ["runner.js", "it's quoted"],
        cwd: "/home/agent/work",
        env: { TOKEN: SECRET, HOME: "/home/agent" },
        user: "agent",
      });

      assert.deepEqual(memory.state.commands.at(-1)?.ask, {
        command: "node",
        args: ["runner.js", "it's quoted"],
        cwd: "/home/agent/work",
        env: { TOKEN: SECRET, HOME: "/home/agent" },
        user: "agent",
      });

      yield* memory.service.run(opened, {
        command: "git",
        args: ["fetch"],
        env: { TOKEN: SECRET },
      });

      assert.deepEqual(memory.state.commands.at(-1)?.ask, {
        command: "git",
        args: ["fetch"],
        env: { TOKEN: SECRET },
      });

      assert.deepEqual(
        memory.state.sent.filter((sent) => sent.includes(SECRET)),
        [],
      );

      assert.deepEqual(memory.state.files, []);

      const waiting = yield* Effect.forkChild(memory.service.commandExit(opened, commandId));
      yield* TestClock.adjust(Duration.seconds(3));
      assert.equal(yield* Fiber.join(waiting), null);

      const ran = memory.state.commands.find((each) => each.id === commandId);
      assert.ok(ran !== undefined);
      ran.stderr = `failed with ${SECRET}\nwas sk-ant-oat01-abcdefghijklmnopqrstuvwxyz0123\n`;
      memory.exited(commandId, 3);

      assert.equal(yield* memory.service.commandExit(opened, commandId), 3);
      assert.equal(
        yield* memory.service.commandStderrTail(opened, commandId, [SECRET]),
        "failed with [redacted] was [redacted]",
      );
    }),
);

it.effect("a target from before the sandbox stopped finds it gone once it runs again", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const before = yield* memory.service.create(CREATE_ASK);

    const commandId = yield* memory.service.start(before, {
      command: "sleep",
      args: ["600"],
      sudo: false,
    });

    yield* memory.service.snapshot(before);
    const after = yield* memory.service.resume(NAME);

    assert.notEqual(after.running, before.running);
    assert.equal(yield* memory.service.commandExit(before, commandId), COMMAND_GONE);

    const stale = yield* Effect.flip(memory.service.run(before, { command: "true", args: [] }));

    assert.equal(stale._tag, "SandboxGone");
  }),
);

it.effect("a sandbox is reached by the id its provider answered, never its label", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({ idOf: () => PROVIDER_ID });
    const opened = yield* memory.service.create(CREATE_ASK);

    assert.equal(opened.name, PROVIDER_ID);
    assert.equal(yield* memory.service.get(NAME), undefined);

    const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: PROVIDER_ID });

    assert.equal(again.created, false);
    assert.equal(again.sandbox.running, opened.running);

    yield* memory.service.delete(PROVIDER_ID);

    assert.deepEqual(memory.state.deleted, [PROVIDER_ID]);
  }),
);

it.effect.each([
  {
    said: "an opaque provider's client code names no sandbox, so the open creates",
    ids: SANDBOX_IDS.OPAQUE,
    refusal: { message: 'sailbox id must start with "sb_"', code: "InvalidArgument" },
    answered: { got: "none", created: true },
  },
  {
    said: "an opaque provider's 400 names no sandbox, so the open creates",
    ids: SANDBOX_IDS.OPAQUE,
    refusal: { status: 400, message: "malformed sandbox id" },
    answered: { got: "none", created: true },
  },
  {
    said: "a labeled provider's 400 stays unavailable, never read as gone",
    ids: SANDBOX_IDS.LABELED,
    refusal: { status: 400, message: "malformed sandbox id" },
    answered: { got: "SandboxUnavailable", created: undefined },
  },
])("an id refused as malformed: $said", ({ ids, refusal, answered }) =>
  Effect.gen(function* () {
    const memory = memorySandbox(
      {
        idOf: () => PROVIDER_ID,
        refuse: (call, name) => (call === MEMORY_CALL.GET && name === NAME ? refusal : undefined),
      },
      { ids },
    );

    const got = yield* memory.service.get(NAME).pipe(
      Effect.map(() => "none"),
      Effect.catch((failure) => Effect.succeed(failure._tag)),
    );

    const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME }).pipe(
      Effect.map((each) => each.created),
      Effect.catch(() => Effect.succeed(undefined)),
    );

    assert.deepEqual({ got, created: opened }, answered);
  }),
);

it.effect.each([
  {
    said: "one that wakes on use is read as running and reached as it stands",
    wakesOnUse: true,
    answered: { status: SANDBOX_STATUS.RUNNING, ran: "0", sameRun: true, resumed: 0 },
  },
  {
    said: "one that stays stopped is read as stopped, found gone, and resumed on open",
    wakesOnUse: false,
    answered: { status: SANDBOX_STATUS.STOPPED, ran: "SandboxGone", sameRun: false, resumed: 1 },
  },
])("a stopped sandbox is tried, never trusted: $said", ({ wakesOnUse, answered }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({ wakesOnUse });
    const stood = memory.stand({ name: NAME, status: SANDBOX_STATUS.STOPPED });
    const asleep = stood.running;

    const read = yield* memory.service.get(NAME);

    const ran = yield* memory.service.run(NAME, { command: "true", args: [] }).pipe(
      Effect.map((each) => String(each.exitCode)),
      Effect.catch((failure) => Effect.succeed(failure._tag)),
    );

    const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

    assert.equal(opened.created, false);
    assert.deepEqual(
      {
        status: read?.status,
        ran,
        sameRun: opened.sandbox.running === asleep,
        resumed: memory.state.resumed.length,
      },
      answered,
    );
  }),
);

it.effect("written files land with their bytes and mode", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const opened = yield* memory.service.create(CREATE_ASK);
    const contents = new Uint8Array([0, 1, 2, 250, 255]);

    yield* memory.service.writeFiles(opened, [
      { path: "/home/agent/.config/it's.bin", contents, mode: 0o600 },
    ]);

    assert.deepEqual(
      memory.state.files.map(({ file }) => file),
      [{ path: "/home/agent/.config/it's.bin", contents, mode: 0o600 }],
    );
  }),
);

it.effect("a skill tree too long for one command line is written whole", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const opened = yield* memory.service.create(CREATE_ASK);

    const files = Array.from({ length: 1500 }, (_, index) => ({
      path: `/home/agent/.claude/skills/a-skill-with-a-long-name/references/section-${index}.md`,
      contents: new TextEncoder().encode(`section ${index}`),
      mode: 0o644,
    }));

    yield* memory.service.writeFiles(opened, files);

    assert.deepEqual(
      memory.state.files.map(({ file }) => file),
      files,
    );
  }),
);
