import assert from "node:assert/strict";
import { expect, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Predicate, Tracer } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import { computeSandbox } from "./compute-sandbox.js";
import type { SandboxService } from "./sandbox.js";
import {
  MEMORY_CALL,
  type MemoryCommand,
  memoryFileBytes,
  memorySessionOf,
} from "./testing/memory-provider.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import {
  COMMAND_GONE,
  isSandboxLocked,
  SANDBOX_CAPABILITY,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  type SandboxError,
  SandboxLeftBehind,
} from "./vocabulary.js";

const NAME = "agent-sandbox-fixture";
const PROVIDER_ID = "sbx_fixture0123";
const SECRET = "fixture-secret-env-value-0123456789";

const LOCKED_SAID =
  "machine is locked until 2027-01-02T00:00:00Z: an automatic abuse check (egress blocklist) paused it";

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const BOX_FILES: readonly (readonly [string, number])[] = [
  ["/tmp/.sandbox-env/stale", 30],
  ["/tmp/.sandbox-env/in-flight", 2],
  ["/home/agent/.config/kept", 90],
];

const FILES_LEFT = ["/tmp/.sandbox-env/in-flight", "/home/agent/.config/kept"];

const LINK_FOLLOWING = new Set(["-L", "-H"]);

function boxOfAgedFiles(
  files: readonly (readonly [string, number])[] = BOX_FILES,
  links: Readonly<Record<string, string>> = {},
) {
  const left = new Map(files);

  const run = (command: MemoryCommand) => {
    const { args } = command.ask;

    if (command.ask.command !== "find" || !args.includes("-delete")) return undefined;
    const start = args.findIndex((arg) => arg.startsWith("/"));
    const follows = args.slice(0, start).some((arg) => LINK_FOLLOWING.has(arg));
    const named = args.slice(start, args.indexOf("-mindepth"));

    const folders = named.flatMap((folder) => {
      const target = links[folder];

      if (target === undefined) return [folder];

      return follows ? [target] : [];
    });

    const olderThan = Number(args[args.indexOf("-mmin") + 1]?.replace("+", ""));

    for (const [path, minutes] of left) {
      if (folders.some((folder) => path.startsWith(`${folder}/`)) && minutes > olderThan) {
        left.delete(path);
      }
    }

    return { exitCode: 0, stdout: "", stderr: "" };
  };

  return { left, run };
}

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
    refusal: { status: 429, message: "machine cap reached", limit: "quota_exceeded" },
    answered: { tag: "SandboxPlanLimit", retryable: false },
  },
  {
    said: "a refusal the provider marks retryable is taken again",
    refusal: { status: 400, message: "too many in flight", retryable: true },
    answered: { tag: "SandboxUnavailable", retryable: true },
  },
  {
    said: "a 401 is the provider refusing the deployment's credential, never taken again",
    refusal: { status: 401, message: "unauthorized" },
    answered: { tag: "SandboxCredentialRefused", retryable: false },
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
      },
      answered,
    );
    assert.equal(
      failure.message.includes(`(\`${refusal.limit}\`)`),
      answered.tag === "SandboxPlanLimit",
    );
    assert.equal(
      failure.message.startsWith("the sandbox provider refused this deployment's credential: "),
      answered.tag === "SandboxCredentialRefused",
    );
  }),
);

it.effect.each([
  {
    said: "a 403 that names a path it could not write is the sandbox's own folder refusing, never the deployment's credential",
    status: 403,
    message: "permission denied writing /tmp/fixture/manifest",
    answered: "SandboxUnavailable",
  },
  {
    said: "a 403 that names no path is the provider refusing the credential the operation",
    status: 403,
    message: "the credential is not permitted to perform this operation",
    answered: "SandboxCredentialRefused",
  },
  {
    said: "a 401 writing a file is still the provider refusing the deployment's credential",
    status: 401,
    message: "permission denied writing /tmp/fixture/manifest",
    answered: "SandboxCredentialRefused",
  },
])("$said", ({ status, message, answered }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) => (call === MEMORY_CALL.WRITE ? { status, message } : undefined),
    });

    const box = memory.stand({ name: NAME });

    const failure = yield* Effect.flip(
      memory.service.writeFiles(box.name, [
        { path: "/tmp/fixture/manifest", contents: new Uint8Array(), mode: 0o644 },
      ]),
    );

    expect(failure._tag).toBe(answered);
  }),
);

it.effect.each([
  {
    said: "a 409 running a command is sandbox unavailable with the provider's words, never a taken name",
    call: MEMORY_CALL.RUN,
    message: "machine is not running",
    answered: "SandboxUnavailable",
    keepsDetail: true,
  },
  {
    said: "a 409 running a command while stopping is still sandbox ending",
    call: MEMORY_CALL.RUN,
    message: "machine is stopping",
    answered: "SandboxEnding",
    keepsDetail: false,
  },
  {
    said: "a 409 running a command during an active stop operation is sandbox ending",
    call: MEMORY_CALL.RUN,
    message: "machine has an active stop operation",
    answered: "SandboxEnding",
    keepsDetail: false,
  },
  {
    said: "a 409 writing a file during an active stop operation is sandbox ending",
    call: MEMORY_CALL.WRITE,
    message: "machine has an active stop operation",
    answered: "SandboxEnding",
    keepsDetail: false,
  },
  {
    said: "a 409 writing a file to a stopped machine is sandbox gone",
    call: MEMORY_CALL.WRITE,
    message: "machine is stopped; start it first",
    answered: "SandboxGone",
    keepsDetail: false,
  },
  {
    said: "a 409 running a command on a stopped machine is sandbox gone",
    call: MEMORY_CALL.RUN,
    message: "machine is stopped; start it first",
    answered: "SandboxGone",
    keepsDetail: false,
  },
  {
    said: "a 409 creating a sandbox is still a taken name",
    call: MEMORY_CALL.CREATE,
    message: "the name is taken",
    answered: "SandboxNameTaken",
    keepsDetail: false,
  },
])("$said", ({ call, message, answered, keepsDetail }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (asked) => (asked === call ? { status: 409, message } : undefined),
    });

    const failure = yield* call === MEMORY_CALL.CREATE
      ? Effect.flip(memory.service.create(CREATE_ASK))
      : call === MEMORY_CALL.WRITE
        ? Effect.flip(
            memory.service.writeFiles(memory.stand({ name: NAME }).name, [
              { path: "/tmp/fixture/manifest", contents: new Uint8Array(), mode: 0o644 },
            ]),
          )
        : Effect.flip(
            memory.service.run(memory.stand({ name: NAME }).name, {
              command: "echo",
              args: ["hi"],
            }),
          );

    expect(failure._tag).toBe(answered);
    expect(failure.message.includes(message)).toBe(keepsDetail);
  }),
);

it.effect.each([
  {
    said: "deleting a snapshot",
    call: (service: SandboxService) => service.deleteSnapshot("snap_fixture"),
  },
  {
    said: "creating from a snapshot",
    call: (service: SandboxService) =>
      service.create({ ...CREATE_ASK, from: { snapshotId: "snap_fixture" } }),
  },
  { said: "taking a snapshot", call: (service: SandboxService) => service.snapshot(NAME) },
])("$said on a provider that keeps no snapshots fails as unsupported, never as done", ({ call }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({ keepsNoSnapshots: true });
    memory.stand({ name: NAME });
    const before = memory.state.made.length;

    const failure = yield* Effect.flip(call(memory.service));

    assert.deepEqual(
      Predicate.isTagged(failure, "SandboxUnsupported")
        ? { capability: failure.capability, made: memory.state.made.length - before }
        : failure._tag,
      { capability: SANDBOX_CAPABILITY.SNAPSHOT, made: 0 },
    );
  }),
);

it.effect.each([
  {
    case: "its provider reports it failed",
    failed: true,
    resumeAnswer: undefined,
    snapshotGone: false,
  },
  { case: "its resume answers gone", failed: false, resumeAnswer: 404, snapshotGone: false },
  {
    case: "its resume finds the snapshot it opens from gone",
    failed: false,
    resumeAnswer: undefined,
    snapshotGone: true,
  },
])("a paused sandbox is replaced when $case", ({ failed, resumeAnswer, snapshotGone }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      keepsNoSnapshots: true,
      pauses: true,
      refuse: (call) =>
        call === MEMORY_CALL.RESUME && resumeAnswer !== undefined
          ? { status: resumeAnswer, message: "sandbox not found" }
          : undefined,
    });

    const opened = yield* memory.service.create(CREATE_ASK);
    yield* memory.service.pause(opened);
    const record = memory.state.sandboxes.get(NAME);
    assert.ok(record);
    record.failed = failed;

    if (snapshotGone) {
      record.snapshotId = "snap_expired";
      memory.state.goneSnapshots.add(record.snapshotId);
    }

    const resumed = yield* memory.service.resume(NAME);
    const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

    assert.deepEqual(
      { resumed, created: again.created, resumedBoxes: memory.state.resumed },
      { resumed: undefined, created: true, resumedBoxes: [] },
    );
  }),
);

it.effect.each([
  { case: "says so", status: 503, message: LOCKED_SAID },
  { case: "answers 423", status: 423, message: "try again later" },
])(
  "a paused sandbox its provider locked and $case is never retried or replaced",
  ({ status, message }) =>
    Effect.gen(function* () {
      const memory = memorySandbox({
        pauses: true,
        refuse: (call) =>
          call === MEMORY_CALL.RESUME ? { status, message, retryable: true } : undefined,
      });

      const opened = yield* memory.service.create(CREATE_ASK);
      yield* memory.service.pause(opened);

      const refusals = yield* Effect.all([
        Effect.flip(memory.service.resume(NAME)),
        Effect.flip(memory.service.getOrCreate({ ...CREATE_ASK, id: NAME })),
      ]);

      for (const failure of refusals) {
        assert.ok(isSandboxLocked(failure));
        assert.equal(failure.retryable, false);
        assert.ok(failure.message.includes("sandbox locked by its provider: "));
        assert.ok(failure.message.includes(message));
      }

      assert.equal(memory.state.made.length, 1);
    }),
);

it.effect.each([
  { case: "keeps no snapshots", keepsNoSnapshots: true },
  { case: "keeps snapshots too", keepsNoSnapshots: false },
])(
  "a paused sandbox on a provider that $case is resumed in place as a new session of the sandbox it was, never replaced",
  ({ keepsNoSnapshots }) =>
    Effect.gen(function* () {
      const memory = memorySandbox({ keepsNoSnapshots, pauses: true });
      const opened = yield* memory.service.create(CREATE_ASK);
      yield* memory.service.pause(opened);

      const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.deepEqual(
        {
          created: again.created,
          name: again.sandbox.name,
          createdAt: again.sandbox.createdAt,
          deleted: memory.state.deleted,
        },
        { created: false, name: NAME, createdAt: opened.createdAt, deleted: [] },
      );
      assert.notEqual(again.sandbox.running, opened.running);
      assert.deepEqual(
        memory.state.resumed.map((each) => each.name),
        [NAME],
      );
    }),
);

it.effect("the sweep never follows a secret folder replaced by a link to other work", () =>
  Effect.gen(function* () {
    const box = boxOfAgedFiles([["/workspace/old-work", 30]], {
      "/tmp/.sandbox-env": "/workspace",
    });

    const memory = memorySandbox({ run: box.run });
    const opened = yield* memory.service.create(CREATE_ASK);

    yield* memory.service.snapshot(opened);

    assert.deepEqual([...box.left.keys()], ["/workspace/old-work"]);
  }),
);

it.effect("a snapshot is taken only once the stale secret files are gone", () =>
  Effect.gen(function* () {
    const box = boxOfAgedFiles();
    const atSnapshot: string[][] = [];

    const memory = memorySandbox({
      run: box.run,
      refuse: (call) => {
        if (call === MEMORY_CALL.SNAPSHOT) atSnapshot.push([...box.left.keys()]);

        return undefined;
      },
    });

    const opened = yield* memory.service.create(CREATE_ASK);
    yield* memory.service.snapshot(opened);

    assert.deepEqual(atSnapshot, [FILES_LEFT]);
  }),
);

it.effect("a sweep the provider refuses fails neither the open nor the snapshot", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.RUN ? { status: 500, message: "the command was refused" } : undefined,
    });

    const opened = yield* memory.service.create(CREATE_ASK);
    const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });
    const { id: snapshotId } = yield* memory.service.snapshot(opened);

    assert.equal(again.created, false);
    assert.equal(memory.state.snapshots[0]?.id, snapshotId);
  }),
);

it.effect("deleting a sandbox the provider no longer has succeeds", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.DESTROY ? { status: 404, message: "sandbox not found" } : undefined,
    });

    yield* memory.service.delete(NAME);
  }),
);

it.effect("a create interrupted while the provider makes the sandbox leaves none behind", () =>
  Effect.gen(function* () {
    const asked = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const destroyed = Promise.withResolvers<void>();

    const memory = memorySandbox({
      creating: () => {
        asked.resolve();

        return held.promise;
      },
      refuse: (call) => {
        if (call === MEMORY_CALL.DESTROY) destroyed.resolve();

        return undefined;
      },
    });

    const creating = yield* Effect.forkChild(memory.service.create(CREATE_ASK));
    yield* Effect.promise(() => asked.promise);
    yield* Fiber.interrupt(creating);
    held.resolve();
    yield* Effect.promise(() => destroyed.promise);

    assert.deepEqual(
      { standing: [...memory.state.sandboxes.keys()], deleted: memory.state.deleted },
      { standing: [], deleted: [NAME] },
    );
  }),
);

it.effect("a sandbox made whose first read fails is deleted rather than left unrecorded", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.INFO ? { status: 503, message: "service unavailable" } : undefined,
    });

    const failure = yield* Effect.flip(memory.service.create(CREATE_ASK));

    assert.deepEqual(
      { tag: failure._tag, standing: [...memory.state.sandboxes.keys()] },
      { tag: "SandboxUnavailable", standing: [] },
    );
  }),
);

it.effect("a sandbox made whose first read cannot be read as one is deleted", () =>
  Effect.gen(function* () {
    const memory = memorySandbox(
      {},
      {
        sessionOf: () => {
          throw new Error("unreadable session");
        },
      },
    );

    yield* Effect.exit(memory.service.create(CREATE_ASK));

    assert.deepEqual([...memory.state.sandboxes.keys()], []);
  }),
);

it.effect("a create whose cleanup delete fails names the sandbox it left behind", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.INFO || call === MEMORY_CALL.DESTROY
          ? { status: 503, message: "service unavailable" }
          : undefined,
    });

    const failure = yield* Effect.flip(memory.service.create(CREATE_ASK));

    assert.ok(failure instanceof SandboxLeftBehind);
    assert.deepEqual(
      {
        instanceId: failure.instanceId,
        cause: failure.cause._tag,
        standing: [...memory.state.sandboxes.keys()],
      },
      { instanceId: NAME, cause: "SandboxUnavailable", standing: [NAME] },
    );
  }),
);

it.effect("a create whose cleanup never answers still fails within a bound", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      refuse: (call) =>
        call === MEMORY_CALL.INFO ? { status: 503, message: "service unavailable" } : undefined,
      destroying: () => new Promise<void>(() => undefined),
    });

    const creating = yield* Effect.forkChild(Effect.flip(memory.service.create(CREATE_ASK)));
    yield* TestClock.adjust(Duration.minutes(1));
    const failure = yield* Fiber.join(creating);

    assert.equal(failure._tag, "SandboxLeftBehind");
  }),
);

const LIFETIME = Duration.hours(25);

it.effect.each([
  {
    said: "a provider that takes it is sent a restore's size, and no lifetime where none is set",
    hooks: {},
    config: {},
    restoredVcpus: 2,
    lifetimeMs: undefined,
  },
  {
    said: "a restore the provider keeps whole is sent no size, and every create its unextendable lifetime, read back as the latest it can run",
    hooks: { restoreKeepsSize: true },
    config: { lifetime: LIFETIME },
    restoredVcpus: undefined,
    lifetimeMs: Duration.toMillis(LIFETIME),
  },
])("$said", ({ hooks, config, restoredVcpus, lifetimeMs }) =>
  Effect.gen(function* () {
    const memory = memorySandbox({ fixedLifetime: true, ...hooks }, config);

    yield* memory.service.create({ ...CREATE_ASK, label: "blank", vcpus: 2 });

    yield* memory.service.create({
      ...CREATE_ASK,
      label: "restored",
      from: { snapshotId: "snap_fixture" },
      vcpus: 2,
    });

    assert.deepEqual(
      memory.state.made.map(({ name, vcpus, createdAt, expiresAt }) => ({
        name,
        vcpus,
        lifetimeMs: expiresAt === undefined ? undefined : expiresAt - createdAt,
      })),
      [
        { name: "blank", vcpus: 2, lifetimeMs },
        { name: "restored", vcpus: restoredVcpus, lifetimeMs },
      ],
    );

    const ceilings = yield* Effect.forEach(["blank", "restored"], (name) =>
      Effect.map(memory.service.get(name), (listed) =>
        listed?.endsBy === undefined || listed.createdAt === undefined
          ? undefined
          : listed.endsBy - listed.createdAt,
      ),
    );

    assert.deepEqual(ceilings, [lifetimeMs, lifetimeMs]);
  }),
);

it.effect(
  "a command's env reaches it natively, never its argv or a file, and a detached one reads back its end",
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

      assert.equal(yield* memory.service.commandExit(opened, commandId, Duration.zero), null);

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

it.effect("a wait the provider fails is a failure, never a command still running", () =>
  Effect.gen(function* () {
    const reads = { failing: false };

    const memory = memorySandbox({
      refuse: (call) => {
        if (call !== MEMORY_CALL.READ || !reads.failing) return undefined;
        reads.failing = false;

        return { status: 502, message: "bad gateway" };
      },
    });

    const opened = yield* memory.service.create(CREATE_ASK);

    const commandId = yield* memory.service.start(opened, {
      command: "sleep",
      args: ["600"],
      sudo: false,
    });

    reads.failing = true;
    const failure = yield* Effect.flip(memory.service.commandExit(opened, commandId));

    assert.equal(failure._tag, "SandboxUnavailable");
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
    const after = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

    assert.notEqual(after.sandbox.running, before.running);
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

it.effect.each([SANDBOX_IDS.OPAQUE, SANDBOX_IDS.LABELED])(
  "a lookup the provider refuses is unavailable, never read as gone, so the open creates nothing (%s ids)",
  (ids) =>
    Effect.gen(function* () {
      const memory = memorySandbox(
        {
          idOf: () => PROVIDER_ID,
          refuse: (call, name) =>
            call === MEMORY_CALL.GET && name === NAME
              ? { status: 400, message: 'sailbox id must start with "sb_"' }
              : undefined,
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

      assert.deepEqual({ got, created: opened }, { got: "SandboxUnavailable", created: undefined });
    }),
);

it.effect(
  "a stopped sandbox is read as its provider reports it, never probed or resumed: found gone, the open deletes it and creates another",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      memory.stand({ name: NAME, status: SANDBOX_STATUS.STOPPED });

      const read = yield* memory.service.get(NAME);
      const afterRead = memory.state.sandboxes.get(NAME)?.status;

      const ran = yield* memory.service.run(NAME, { command: "true", args: [] }).pipe(
        Effect.map((each) => String(each.exitCode)),
        Effect.catch((failure) => Effect.succeed(failure._tag)),
      );

      const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.equal(afterRead, SANDBOX_STATUS.STOPPED);
      assert.deepEqual(memory.state.resumed, []);
      assert.deepEqual(
        {
          status: read?.status,
          ran,
          created: opened.created,
          deleted: memory.state.deleted,
        },
        { status: SANDBOX_STATUS.STOPPED, ran: "SandboxGone", created: true, deleted: [NAME] },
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

it.effect(
  "a running sandbox a get-or-create hands back seconds before its timeout is extended",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      const ranFor = Duration.toMillis(Duration.minutes(28));
      const left = Duration.toMillis(Duration.seconds(5));
      const standing = memory.stand({ name: NAME, createdAt: 0, expiresAt: ranFor });
      yield* TestClock.setTime(ranFor - left);

      yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.deepEqual(memory.state.touched, [{ name: NAME, running: standing.running }]);
    }),
);

it.effect(
  "a running sandbox that stops before get-or-create can extend it is deleted and created anew",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox({
        refuse: (call) =>
          call === MEMORY_CALL.TOUCH ? { status: 410, message: "sandbox stopped" } : undefined,
      });

      const ranFor = Duration.toMillis(Duration.minutes(28));
      const left = Duration.toMillis(Duration.seconds(5));
      const standing = memory.stand({ name: NAME, createdAt: 0, expiresAt: ranFor });
      yield* TestClock.setTime(ranFor - left);

      const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      expect(opened.created).toBe(true);
      expect(opened.sandbox.running).not.toBe(standing.running);
      expect(memory.state.deleted).toEqual([NAME]);
    }),
);

it.effect("a command past its bound is stopped and answers with the output it wrote", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      run: (command) => {
        command.stdout = "cloned 3 of 9 packs\n";

        return new Promise(() => {});
      },
    });

    const opened = yield* memory.service.create(CREATE_ASK);

    const running = yield* Effect.forkChild(
      memory.service.run(opened, { command: "git", args: ["clone"], within: Duration.minutes(2) }),
    );

    yield* TestClock.adjust(Duration.minutes(3));
    const ran = yield* Fiber.join(running);

    assert.deepEqual(
      { exitCode: ran.exitCode, stdout: ran.stdout, signals: memory.state.commands[0]?.signals },
      { exitCode: 124, stdout: "cloned 3 of 9 packs\n", signals: ["SIGTERM"] },
    );
  }),
);

it.effect("a kill whose SIGTERM is ignored sends SIGKILL after a grace and waits for the end", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({ outlives: (_command, sent) => sent === "SIGTERM" });
    const opened = yield* memory.service.create(CREATE_ASK);

    const commandId = yield* memory.service.start(opened, {
      command: "node",
      args: ["server.js"],
      sudo: false,
    });

    const killing = yield* Effect.forkChild(memory.service.kill(opened, commandId));
    yield* TestClock.adjust(Duration.seconds(10));
    yield* Fiber.join(killing);

    const killed = memory.state.commands.find((each) => each.id === commandId);

    assert.deepEqual(
      { signals: killed?.signals, exit: killed?.exit },
      { signals: ["SIGTERM", "SIGKILL"], exit: 137 },
    );
  }),
);

it.effect("a kill whose SIGTERM the provider refuses still sends SIGKILL", () =>
  Effect.gen(function* () {
    const refusals = { term: 1 };

    const memory = memorySandbox({
      refuse: (call) => {
        if (call !== MEMORY_CALL.KILL || refusals.term === 0) return undefined;
        refusals.term -= 1;

        return { status: 500, message: "the signal was not delivered" };
      },
    });

    const opened = yield* memory.service.create(CREATE_ASK);

    const commandId = yield* memory.service.start(opened, {
      command: "node",
      args: ["server.js"],
      sudo: false,
    });

    const killing = yield* Effect.forkChild(memory.service.kill(opened, commandId));
    yield* TestClock.adjust(Duration.seconds(10));
    yield* Fiber.join(killing);

    const killed = memory.state.commands.find((each) => each.id === commandId);

    assert.deepEqual(
      { signals: killed?.signals, exit: killed?.exit },
      { signals: ["SIGKILL"], exit: 137 },
    );
  }),
);

it.effect("a finished run whose output is not read in time fails rather than answering empty", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      run: () => ({ exitCode: 0, stdout: "file bytes", stderr: "" }),
      output: () => new Promise(() => {}),
    });

    const opened = yield* memory.service.create(CREATE_ASK);

    const running = yield* Effect.forkChild(
      memory.service.run(opened, { command: "cat", args: [] }),
    );

    yield* TestClock.adjust(Duration.seconds(11));

    const failure = yield* Effect.flip(Fiber.join(running));

    assert.equal(failure._tag, "SandboxUnavailable");
  }),
);

it.effect("a start that lands after its caller gave up is killed, never left running", () =>
  Effect.gen(function* () {
    const landing = Promise.withResolvers<void>();
    const memory = memorySandbox({ start: () => landing.promise });
    const opened = yield* memory.service.create(CREATE_ASK);

    const starting = yield* Effect.forkChild(
      memory.service.start(opened, { command: "node", args: ["runner.js"], sudo: false }),
    );

    yield* TestClock.adjust(Duration.seconds(1));
    yield* Fiber.interrupt(starting);
    landing.resolve();
    yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));

    assert.deepEqual(memory.state.commands[0]?.signals, ["SIGKILL"]);
  }),
);

it.effect("a run interrupted while its command runs stops the command", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({ run: () => new Promise(() => {}) });
    const opened = yield* memory.service.create(CREATE_ASK);

    const running = yield* Effect.forkChild(
      memory.service.run(opened, { command: "sleep", args: ["600"] }),
    );

    yield* TestClock.adjust(Duration.seconds(1));
    yield* Fiber.interrupt(running);

    assert.deepEqual(memory.state.commands[0]?.signals, ["SIGTERM"]);
  }),
);

it.effect(
  "reached reuses the opened handle across operations within TTL and re-checks after expiry",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      const getById = vi.spyOn(memory.provider.instances, "getById");
      const opened = yield* memory.service.create(CREATE_ASK);

      expect(getById).toHaveBeenCalledTimes(0);

      yield* memory.service.writeFiles(opened, [
        { path: "/tmp/cached.txt", contents: new TextEncoder().encode("ok"), mode: 0o644 },
      ]);
      yield* memory.service.readFile(opened, "/tmp/cached.txt", 64);
      yield* memory.service.run(opened, { command: "true", args: [] });
      yield* memory.service.start(opened, { command: "true", args: [], sudo: false });
      yield* memory.service.route(opened, 9400);

      expect(getById).toHaveBeenCalledTimes(0);

      yield* TestClock.adjust(Duration.seconds(16));
      yield* memory.service.run(opened, { command: "true", args: [] });

      expect(getById).toHaveBeenCalledTimes(1);

      yield* memory.service.run(opened, { command: "true", args: [] });

      expect(getById).toHaveBeenCalledTimes(1);
    }),
);

it.effect(
  "reached re-checks on session mismatch, invalidates on external stop, and rejects stale targets",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox({ pauses: true });

      const peer = computeSandbox(memory.provider, {
        vcpus: 2,
        files: memoryFileBytes,
        sessionOf: memorySessionOf,
        commands: memory.commands,
      });

      const before = yield* memory.service.create(CREATE_ASK);

      yield* peer.pause(before);

      const stoppedFailure = yield* Effect.flip(
        memory.service.run(before, { command: "true", args: [] }),
      );

      expect(stoppedFailure._tag).toBe("SandboxGone");

      const resumed = yield* peer.resume(NAME);
      expect(resumed).toBeDefined();

      if (resumed === undefined) return;
      expect(resumed.running).not.toBe(before.running);

      const runOnNewSession = yield* memory.service.run(resumed, { command: "true", args: [] });
      expect(runOnNewSession.exitCode).toBe(0);

      const staleFailure = yield* Effect.flip(
        memory.service.run(before, { command: "true", args: [] }),
      );

      expect(staleFailure._tag).toBe("SandboxGone");
    }),
);

it.effect("a slow read from before a restart never puts the old session's handle back", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({ pauses: true });

    const peer = computeSandbox(memory.provider, {
      vcpus: 2,
      files: memoryFileBytes,
      sessionOf: memorySessionOf,
      commands: memory.commands,
    });

    const command = { command: "true", args: [] };
    const before = yield* memory.service.create(CREATE_ASK);
    const slow = yield* Effect.promise(() => memory.provider.instances.getById(NAME));

    if (slow === null) return expect.unreachable("the sandbox was just created");
    const oldInfo = yield* Effect.promise(() => slow.getInfo());
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<typeof oldInfo>();

    vi.spyOn(slow, "getInfo").mockImplementationOnce(() => {
      asked.resolve();

      return answer.promise;
    });
    vi.spyOn(memory.provider.instances, "getById").mockResolvedValueOnce(slow);

    yield* TestClock.adjust(Duration.seconds(16));
    const slowRun = yield* Effect.forkChild(memory.service.run(before, command));
    yield* Effect.promise(() => asked.promise);
    yield* memory.service.run(before, command);

    yield* peer.pause(before);
    const after = yield* peer.resume(NAME);

    if (after === undefined) return expect.unreachable("the sandbox was just paused");
    yield* memory.service.run(after, command);

    answer.resolve(oldInfo);
    yield* Fiber.join(slowRun);

    const stale = yield* Effect.flip(memory.service.run(before, command));

    expect(stale._tag).toBe("SandboxGone");
  }),
);

it.effect("a hung sandbox get fails as unavailable after its read bound", () =>
  Effect.gen(function* () {
    const memory = memorySandbox();

    vi.spyOn(memory.provider.instances, "getById").mockImplementation(() => new Promise(() => {}));

    const reading = yield* Effect.forkChild(Effect.flip(memory.service.get(NAME)));

    yield* TestClock.adjust(Duration.seconds(8));

    const failure = yield* Fiber.join(reading);

    expect(Predicate.isTagged(failure, "SandboxUnavailable")).toBe(true);
    expect(Predicate.isTagged(failure, "SandboxUnavailable") && failure.retryable).toBe(true);
    expect(detailOf(failure)).toContain("outlasted");
  }),
);

it.effect("a command's spans name its provider and leg, and nothing it ran or wrote", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      run: () => ({ exitCode: 0, stdout: SECRET, stderr: SECRET }),
    });

    const service = computeSandbox(memory.provider, {
      name: "fixture-provider",
      vcpus: 2,
      files: memoryFileBytes,
      sessionOf: memorySessionOf,
      commands: memory.commands,
    });

    const spans: Tracer.NativeSpan[] = [];

    const tracer = Tracer.make({
      span: (options) => {
        const span = new Tracer.NativeSpan(options);
        spans.push(span);

        return span;
      },
    });

    const opened = yield* memory.service.create(CREATE_ASK);

    yield* service
      .run(opened, { command: "echo", args: [SECRET], env: { SECRET } })
      .pipe(Effect.withTracer(tracer));

    const legOf = (leg: string) => ({ "sandbox.provider": "fixture-provider", "sandbox.leg": leg });

    expect(
      spans.map(({ name, attributes }) => ({ name, attributes: Object.fromEntries(attributes) })),
    ).toEqual(
      ["lookup", "lookup", "call", "wait", "output"].map((leg) => ({
        name: "web/sandboxCommand",
        attributes: legOf(leg),
      })),
    );
  }),
);
