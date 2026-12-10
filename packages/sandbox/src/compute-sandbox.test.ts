import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { InstaboxQuotaError } from "@insforge/instabox-sdk";
import { Duration, Effect, Exit, Fiber, Predicate } from "effect";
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
  SandboxLeftBehind,
} from "./vocabulary.js";

const NAME = "agent-sandbox-fixture";
const PROVIDER_ID = "sbx_fixture0123";
const SECRET = "fixture-secret-env-value-0123456789";

const SHELL_TIER_JOB = "jmb2x7k4q0123456789abcdef";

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
  "a paused sandbox on a provider that keeps no snapshots is resumed in place as a new session of the sandbox it was, never replaced",
  () =>
    Effect.gen(function* () {
      const memory = memorySandbox({ keepsNoSnapshots: true, pauses: true });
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

const SWAP_REMOVED = [
  "swapoff -a",
  "rm -f /data/swapfile",
  "touch /etc/instabox/no-swap",
  MEMORY_CALL.SNAPSHOT,
];

it.effect.each([
  {
    said: "swap is turned off and removed for good before a snapshot",
    failing: undefined,
    seen: SWAP_REMOVED,
  },
  {
    said: "a snapshot is refused when turning swap off fails",
    failing: "swapoff -a",
    seen: ["swapoff -a"],
  },
  {
    said: "a snapshot is refused when the swapfile stays",
    failing: "rm -f /data/swapfile",
    seen: SWAP_REMOVED.slice(0, 2),
  },
  {
    said: "a snapshot is refused when the no-swap marker cannot be written",
    failing: "touch /etc/instabox/no-swap",
    seen: SWAP_REMOVED.slice(0, 3),
  },
])("$said", ({ failing, seen: expected }) =>
  Effect.gen(function* () {
    const seen: string[] = [];

    const memory = memorySandbox(
      {
        run: ({ ask }) => {
          if (ask.command !== "sudo") return undefined;
          const step = ask.args.slice(1).join(" ");
          seen.push(step);

          return { exitCode: step === failing ? 1 : 0, stdout: "", stderr: "" };
        },
        refuse: (call) => {
          if (call === MEMORY_CALL.SNAPSHOT) seen.push(call);

          return undefined;
        },
        snapshotLeaves: SANDBOX_STATUS.RUNNING,
      },
      { swapRemovedForSnapshot: true },
    );

    const opened = yield* memory.service.create(CREATE_ASK);
    const taken = yield* Effect.exit(memory.service.snapshot(opened));

    assert.deepEqual(seen, expected);
    assert.equal(Exit.isSuccess(taken), failing === undefined);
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
        stateOf: () => {
          throw new Error("unreadable state");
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
    said: "a restore the provider keeps whole is sent no size, and every create its unextendable lifetime",
    hooks: { restoreKeepsSize: true },
    config: { lifetime: LIFETIME },
    restoredVcpus: undefined,
    lifetimeMs: Duration.toMillis(LIFETIME),
  },
  {
    said: "a provider that extends lifetimes is sent no lifetime but its cap on every create",
    hooks: { restoreKeepsSize: true, extendsLifetime: true },
    config: { lifetime: LIFETIME, lifetimeCap: Duration.hours(5) },
    restoredVcpus: undefined,
    lifetimeMs: Duration.toMillis(Duration.hours(5)),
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

it.effect.each([
  {
    said: "a job a runner started on the shell tier before the deploy still reads its exit",
    standing: true,
    exit: 3,
  },
  {
    said: "a shell-tier job the sandbox no longer holds reads as gone",
    standing: false,
    exit: COMMAND_GONE,
  },
])("$said", ({ standing, exit }) =>
  Effect.gen(function* () {
    const memory = memorySandbox();
    const opened = yield* memory.service.create(CREATE_ASK);

    if (standing) {
      memory.state.shellTierJobs.push({
        id: SHELL_TIER_JOB,
        running: opened.running,
        exit: 3,
        stdout: "",
        stderr: "",
      });
    }

    assert.equal(yield* memory.service.commandExit(opened, SHELL_TIER_JOB), exit);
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

it.effect.each([
  { status: SANDBOX_STATUS.STARTING, answered: { opened: "reused", deleted: [] } },
  { status: SANDBOX_STATUS.STOPPING, answered: { opened: "SandboxEnding", deleted: [] } },
])(
  "a reopen of a sandbox its provider reports $status is answered as it stands",
  ({ status, answered }) =>
    Effect.gen(function* () {
      const memory = memorySandbox();
      memory.stand({ name: NAME, status });

      const opened = yield* memory.service.getOrCreate({ ...CREATE_ASK, id: NAME }).pipe(
        Effect.map((each) => (each.created ? "created" : "reused")),
        Effect.catch((failure) => Effect.succeed(failure._tag)),
      );

      assert.deepEqual({ opened, deleted: memory.state.deleted }, answered);
    }),
);

const promisesSettled = Effect.promise(() => Promise.resolve()).pipe(
  Effect.andThen(TestClock.adjust(Duration.zero)),
  Effect.repeat({ times: 50 }),
);

const WORK = { command: "work", sudo: false } as const;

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
        start: async (command) => {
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
        },
      },
      { callBound: 2, classify: instaboxRefusal },
    );

    memory.stand({ name: NAME });

    const [refused, ...holding] = yield* Effect.forEach(
      ["refused", "held", "held", "held"],
      (arg) => Effect.forkChild(memory.service.start(NAME, { ...WORK, args: [arg] })),
    );

    yield* promisesSettled;
    const inFlightAtBound = counted.inFlight;
    held.resolve();
    const heldStarts = yield* Effect.forEach(holding, (start) => Fiber.join(start));
    yield* promisesSettled;
    yield* TestClock.adjust(Duration.subtract(notBefore, Duration.millis(1)));
    const waitedOut = refused?.pollUnsafe() === undefined;
    yield* TestClock.adjust(Duration.subtract(by, notBefore));
    const retried = refused === undefined ? undefined : yield* Fiber.join(refused);

    assert.equal(inFlightAtBound, 2);
    assert.equal(counted.mostInFlight, 2);
    assert.ok(waitedOut);
    assert.deepEqual(
      [...heldStarts, retried].map((id) => typeof id),
      ["string", "string", "string", "string"],
    );
  }),
);

it.effect("a caller that gives up keeps its slot until the provider answers", () =>
  Effect.gen(function* () {
    const held = Promise.withResolvers<void>();
    const reached: string[] = [];

    const memory = memorySandbox(
      {
        start: async (command) => {
          reached.push(command.ask.args[0] ?? "");

          if (command.ask.args[0] === "slow") await held.promise;
        },
      },
      { callBound: 1, classify: instaboxRefusal },
    );

    memory.stand({ name: NAME });

    const slow = yield* Effect.forkChild(memory.service.start(NAME, { ...WORK, args: ["slow"] }));

    yield* promisesSettled;
    yield* Fiber.interrupt(slow);

    const next = yield* Effect.forkChild(memory.service.start(NAME, { ...WORK, args: ["next"] }));

    yield* promisesSettled;
    const reachedWhileHeld = [...reached];
    held.resolve();
    const started = yield* Fiber.join(next);

    assert.deepEqual(reachedWhileHeld, ["slow"]);
    assert.deepEqual(reached, ["slow", "next"]);
    assert.equal(typeof started, "string");
  }),
);

it.effect("a retry whose wait would end past a minute is not taken", () =>
  Effect.gen(function* () {
    const counted = { attempts: 0 };

    const memory = memorySandbox(
      {
        start: async () => {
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

    const start = yield* Effect.forkChild(
      Effect.flip(memory.service.start(NAME, { ...WORK, args: [] })),
    );

    yield* promisesSettled;
    yield* TestClock.adjust(Duration.seconds(41));
    yield* promisesSettled;
    const failure = yield* Fiber.join(start);

    assert.equal(counted.attempts, 2);
    assert.equal(failure._tag, "SandboxUnavailable");
  }),
);
