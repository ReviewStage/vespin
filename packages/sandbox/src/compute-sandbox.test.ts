import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { InstaboxQuotaError } from "@insforge/instabox-sdk";
import { Duration, Effect, Fiber, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { instaboxRefusal } from "./provider/refusals.js";
import type { SandboxService } from "./sandbox.js";
import { MEMORY_CALL, type MemoryCommand } from "./testing/memory-provider.js";
import { memorySandbox } from "./testing/memory-sandbox.js";
import {
  COMMAND_GONE,
  SANDBOX_CAPABILITY,
  SANDBOX_IDS,
  SANDBOX_STATUS,
  type SandboxError,
} from "./vocabulary.js";

const NAME = "agent-sandbox-fixture";
const PROVIDER_ID = "sbx_fixture0123";
const SECRET = "fixture-secret-env-value-0123456789";

const UPLOAD_WRITES_TAKEN = 4;

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const BOX_FILES: readonly (readonly [string, number])[] = [
  ["/tmp/.sandbox-env/stale", 30],
  ["/tmp/.sandbox-env/in-flight", 2],
  ["/tmp/.sandbox-uploads/stale.sh", 45],
  ["/home/agent/.config/kept", 90],
];

const FILES_LEFT = ["/tmp/.sandbox-env/in-flight", "/home/agent/.config/kept"];

function boxOfAgedFiles() {
  const left = new Map(BOX_FILES);

  const run = (command: MemoryCommand) => {
    const { args } = command.ask;

    if (command.ask.command !== "find") return undefined;
    const folders = args.slice(args.indexOf("-P") + 1, args.indexOf("-mindepth"));
    const olderThan = Number(args[args.indexOf("-mmin") + 1]?.replace("+", ""));

    for (const [path, minutes] of left) {
      if (folders.some((folder) => path.startsWith(folder)) && minutes > olderThan) {
        left.delete(path);
      }
    }

    return { exitCode: 0, stdout: "", stderr: "" };
  };

  return { left, run };
}

function boxOnDisk() {
  const root = mkdtempSync(join(tmpdir(), "stale-secrets-"));
  const at = (path: string) => join(root, path);

  const aged = (path: string, minutes: number) => {
    writeFileSync(at(path), "fixture");

    const when = new Date(Date.now() - minutes * 60_000);
    utimesSync(at(path), when, when);
  };

  mkdirSync(at("/tmp/.sandbox-uploads"), { recursive: true });
  mkdirSync(at("/workspace"), { recursive: true });
  symlinkSync(at("/workspace"), at("/tmp/.sandbox-env"));
  aged("/workspace/old-work", 30);
  aged("/tmp/.sandbox-uploads/stale.sh", 45);
  aged("/tmp/.sandbox-uploads/in-flight.sh", 2);

  const run = (command: MemoryCommand) => {
    if (command.ask.command !== "find") return undefined;
    const { args } = command.ask;
    const end = args.indexOf("||");
    const words = end === -1 ? args : args.slice(0, end);
    execFileSync(
      "find",
      words.map((word) => (word.startsWith("/tmp/") ? at(word) : word)),
    );

    return { exitCode: 0, stdout: "", stderr: "" };
  };

  const standing = () =>
    [
      "/workspace/old-work",
      "/tmp/.sandbox-uploads/stale.sh",
      "/tmp/.sandbox-uploads/in-flight.sh",
    ].filter((path) => existsSync(at(path)));

  return { run, standing, removed: () => rmSync(root, { recursive: true, force: true }) };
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
  { case: "its provider reports it failed", failed: true, resumeAnswer: undefined },
  { case: "its resume answers gone", failed: false, resumeAnswer: 404 },
])("a paused sandbox is replaced when $case", ({ failed, resumeAnswer }) =>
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

    const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

    assert.deepEqual(
      { created: again.created, resumed: memory.state.resumed },
      { created: true, resumed: [] },
    );
  }),
);

it.effect(
  "a paused sandbox on a provider that keeps no snapshots is resumed in place, never replaced",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox({ keepsNoSnapshots: true, pauses: true });
      const opened = yield* memory.service.create(CREATE_ASK);
      yield* memory.service.pause(opened);

      const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.deepEqual(
        { created: again.created, name: again.sandbox.name, deleted: memory.state.deleted },
        { created: false, name: NAME, deleted: [] },
      );
      assert.deepEqual(
        memory.state.resumed.map((each) => each.name),
        [NAME],
      );
    }),
);

it.effect(
  "a stopped sandbox on a provider that keeps snapshots is replaced even when it could resume",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox({ pauses: true });
      const opened = yield* memory.service.create(CREATE_ASK);
      yield* memory.service.pause(opened);

      const again = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.deepEqual(
        { created: again.created, deleted: memory.state.deleted, resumed: memory.state.resumed },
        { created: true, deleted: [NAME], resumed: [] },
      );
    }),
);

it.effect(
  "a running sandbox found again loses its secret files older than ten minutes, and nothing else",
  () =>
    Effect.gen(function* () {
      const box = boxOfAgedFiles();
      const memory = memorySandbox({ run: box.run });
      yield* memory.service.create(CREATE_ASK);

      yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.deepEqual([...box.left.keys()], FILES_LEFT);
    }),
);

it.effect("the sweep never follows a secret folder replaced by a link to other work", () =>
  Effect.acquireUseRelease(
    Effect.sync(boxOnDisk),
    (box) =>
      Effect.gen(function* () {
        const memory = memorySandbox({ run: box.run });
        yield* memory.service.create(CREATE_ASK);

        yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

        assert.deepEqual(box.standing(), [
          "/workspace/old-work",
          "/tmp/.sandbox-uploads/in-flight.sh",
        ]);
      }),
    (box) => Effect.sync(box.removed),
  ),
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

it.effect("a sweep the provider never answers holds a reopen for ten seconds at most", () =>
  Effect.gen(function* () {
    const memory = memorySandbox({
      run: (command) => (command.ask.command === "find" ? new Promise(() => {}) : undefined),
    });

    yield* memory.service.create(CREATE_ASK);

    const reopening = yield* Effect.forkChild(
      memory.service.getOrCreate({ ...CREATE_ASK, id: NAME }),
    );

    yield* TestClock.adjust(Duration.seconds(10));
    const again = yield* Fiber.join(reopening);

    assert.equal(again.created, false);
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
    const snapshotId = yield* memory.service.snapshot(opened);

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
    said: "a restore the provider keeps whole is sent no size, and every create its unextendable lifetime",
    hooks: { restoreKeepsSize: true },
    config: { lifetime: LIFETIME },
    restoredVcpus: undefined,
    lifetimeMs: Duration.toMillis(LIFETIME),
  },
])("$said", ({ hooks, config, restoredVcpus, lifetimeMs }) =>
  Effect.gen(function* () {
    const memory = memorySandbox(hooks, config);

    yield* memory.service.create({ ...CREATE_ASK, label: "blank", vcpus: 2 });

    yield* memory.service.create({
      ...CREATE_ASK,
      label: "restored",
      from: { snapshotId: "snap_fixture" },
      vcpus: 2,
    });

    assert.deepEqual(
      memory.state.made.map(({ name, vcpus, lifetimeMs }) => ({ name, vcpus, lifetimeMs })),
      [
        { name: "blank", vcpus: 2, lifetimeMs },
        { name: "restored", vcpus: restoredVcpus, lifetimeMs },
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

it.effect.each([
  {
    said: "one its provider reports asleep and waking on use is running, reached and kept as it stands",
    wakesOnUse: true,
    answered: { status: SANDBOX_STATUS.RUNNING, ran: "0", created: false, deleted: [] },
  },
  {
    said: "one its provider reports stopped is found gone, and the open deletes it and creates another",
    wakesOnUse: false,
    answered: {
      status: SANDBOX_STATUS.STOPPED,
      ran: "SandboxGone",
      created: true,
      deleted: [NAME],
    },
  },
])(
  "a sandbox's state is what its provider reports, never probed or resumed: $said",
  ({ wakesOnUse, answered }) =>
    Effect.gen(function* () {
      const memory = memorySandbox({ wakesOnUse });
      memory.stand({ name: NAME, status: SANDBOX_STATUS.STOPPED });

      const read = yield* memory.service.get(NAME);
      const probed = memory.state.sent.length;

      const ran = yield* memory.service.run(NAME, { command: "true", args: [] }).pipe(
        Effect.map((each) => String(each.exitCode)),
        Effect.catch((failure) => Effect.succeed(failure._tag)),
      );

      const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME });

      assert.equal(probed, 0);
      assert.deepEqual(memory.state.resumed, []);
      assert.deepEqual(
        {
          status: read?.status,
          ran,
          created: opened.created,
          deleted: memory.state.deleted,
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

it.effect("a skill tree of many files is written whole in a few writes", () =>
  Effect.gen(function* () {
    let writes = 0;

    const memory = memorySandbox({
      refuse: (call) => {
        if (call !== MEMORY_CALL.WRITE) return undefined;
        writes += 1;

        return writes > UPLOAD_WRITES_TAKEN
          ? { status: 429, message: "too many writes" }
          : undefined;
      },
    });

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

const promisesSettled = Effect.promise(() => Promise.resolve()).pipe(
  Effect.andThen(TestClock.adjust(Duration.zero)),
  Effect.repeat({ times: 50 }),
);

it.effect.each([
  {
    said: "a busy quota_exceeded is taken again after a short backoff",
    refusal: { code: "quota_exceeded" },
    notBefore: Duration.millis(150),
    by: Duration.seconds(1),
  },
  {
    said: "a rate_limited start is taken again after the seconds it names",
    refusal: { code: "rate_limited", retryAfterSeconds: 12 },
    notBefore: Duration.seconds(11),
    by: Duration.seconds(13),
  },
])("past the call bound a call waits rather than fails, and $said", ({ refusal, notBefore, by }) =>
  Effect.gen(function* () {
    const held = Promise.withResolvers<void>();
    const counted = { busyLeft: 1, inFlight: 0, mostInFlight: 0 };

    const memory = memorySandbox(
      {
        run: async (command) => {
          if (command.ask.command !== "work") return undefined;

          if (command.ask.args[0] === "refused" && counted.busyLeft > 0) {
            counted.busyLeft -= 1;
            throw new InstaboxQuotaError("too many at once", {
              status: 429,
              retryable: true,
              ...refusal,
            });
          }

          counted.inFlight += 1;
          counted.mostInFlight = Math.max(counted.mostInFlight, counted.inFlight);
          await held.promise;
          counted.inFlight -= 1;

          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      { callBound: 2, classify: instaboxRefusal },
    );

    memory.stand({ name: NAME });

    const [refused, ...holding] = yield* Effect.forEach(
      ["refused", "held", "held", "held"],
      (arg) => Effect.forkChild(memory.service.run(NAME, { command: "work", args: [arg] })),
    );

    yield* promisesSettled;
    const inFlightAtBound = counted.inFlight;
    held.resolve();
    const heldExits = yield* Effect.forEach(holding, (run) => Fiber.join(run));
    yield* promisesSettled;
    yield* TestClock.adjust(Duration.subtract(notBefore, Duration.millis(1)));
    const waitedOut = refused?.pollUnsafe() === undefined;
    yield* TestClock.adjust(Duration.subtract(by, notBefore));
    const retried = refused === undefined ? undefined : yield* Fiber.join(refused);

    assert.equal(inFlightAtBound, 2);
    assert.equal(counted.mostInFlight, 2);
    assert.ok(waitedOut);
    assert.deepEqual(
      [...heldExits, retried].map((ran) => ran?.exitCode),
      [0, 0, 0, 0],
    );
  }),
);

it.effect("a caller that gives up keeps its slot until the provider answers", () =>
  Effect.gen(function* () {
    const held = Promise.withResolvers<void>();
    const reached: string[] = [];

    const memory = memorySandbox(
      {
        run: async (command) => {
          if (command.ask.command !== "work") return undefined;
          reached.push(command.ask.args[0] ?? "");

          if (command.ask.args[0] === "slow") await held.promise;

          return { exitCode: 0, stdout: "", stderr: "" };
        },
      },
      { callBound: 1, classify: instaboxRefusal },
    );

    memory.stand({ name: NAME });

    const slow = yield* Effect.forkChild(
      memory.service.run(NAME, { command: "work", args: ["slow"] }),
    );

    yield* promisesSettled;
    yield* Fiber.interrupt(slow);

    const next = yield* Effect.forkChild(
      memory.service.run(NAME, { command: "work", args: ["next"] }),
    );

    yield* promisesSettled;
    const reachedWhileHeld = [...reached];
    held.resolve();
    const ran = yield* Fiber.join(next);

    assert.deepEqual(reachedWhileHeld, ["slow"]);
    assert.deepEqual(reached, ["slow", "next"]);
    assert.equal(ran.exitCode, 0);
  }),
);

it.effect("a retry whose wait would end past a minute is not taken", () =>
  Effect.gen(function* () {
    const counted = { attempts: 0 };

    const memory = memorySandbox(
      {
        run: async (command) => {
          if (command.ask.command !== "work") return undefined;
          counted.attempts += 1;

          throw new InstaboxQuotaError("too many starts", {
            status: 429,
            code: "rate_limited",
            retryable: true,
            retryAfterSeconds: 40,
          });
        },
      },
      { classify: instaboxRefusal },
    );

    memory.stand({ name: NAME });

    const run = yield* Effect.forkChild(
      Effect.flip(memory.service.run(NAME, { command: "work", args: [] })),
    );

    yield* promisesSettled;
    yield* TestClock.adjust(Duration.seconds(41));
    yield* promisesSettled;
    const failure = yield* Fiber.join(run);

    assert.equal(counted.attempts, 2);
    assert.equal(failure._tag, "SandboxUnavailable");
  }),
);
