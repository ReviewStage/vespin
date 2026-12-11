import { Readable } from "node:stream";
import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  APIError,
  Command,
  CommandFinished,
  Sandbox as VercelSandbox,
  Snapshot as VercelSnapshot,
} from "@vercel/sandbox";
import { Duration, Effect, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import { onInstance } from "../native-commands.js";
import { sandboxRegistry } from "../registry.js";
import { SANDBOX_STATUS, type SandboxError } from "../vocabulary.js";
import { vercelFileBytes } from "./file-bytes.js";
import { vercelRefusal } from "./refusals.js";
import { cloudSandboxEntries } from "./sandbox-provider.js";
import { vercelCommands } from "./vercel-commands.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const SECRET = "fixture-secret-env-value-0123456789";

const AGENT_IDENTITY = { HOME: "/home/agent", USER: "agent", LOGNAME: "agent" } as const;

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const RESTORE_ASK = { ...CREATE_ASK, from: { snapshotId: "snap_fixture" } } as const;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function answered(status: number, code: string, message: string) {
  return new APIError(new Response(null, { status }), {
    message: `Status code ${status} is not ok: ${message}`,
    json: { error: { code, message } },
  });
}

const SESSION_ID = "sbx_session_fixture";

const SESSION = {
  id: SESSION_ID,
  memory: 4096,
  vcpus: 2,
  region: "iad1",
  timeout: 60_000,
  status: "running",
  requestedAt: AT,
  createdAt: AT,
  cwd: "/vercel/sandbox",
  updatedAt: AT,
} as const;

type VercelStatus = VercelSandbox["status"];

function boxOf(status: VercelStatus, sessionId = SESSION_ID) {
  return new VercelSandbox({
    routes: [],
    session: { ...SESSION, id: sessionId, status },
    sandbox: {
      name: NAME,
      persistent: false,
      createdAt: AT,
      updatedAt: AT,
      currentSessionId: sessionId,
      status,
    },
  });
}

function runningBox(sessionId = SESSION_ID) {
  return boxOf("running", sessionId);
}

function snapshotOf(status: VercelSnapshot["status"]) {
  return new VercelSnapshot({
    snapshot: {
      id: "snap_fixture",
      sourceSessionId: SESSION_ID,
      region: "iad1",
      status,
      sizeBytes: 0,
      createdAt: AT,
      updatedAt: AT,
    },
  });
}

const vercelSandbox = Effect.gen(function* () {
  const entry = (yield* cloudSandboxEntries).find((each) => each.key === SANDBOX_PROVIDER.VERCEL);
  assert.isDefined(entry);

  const registry = yield* sandboxRegistry(
    [
      {
        ...entry,
        open: () =>
          vercel({ token: "fixture-token", teamId: "team_fixture", projectId: "prj_fixture" }),
      },
    ],
    { deploymentDefault: SANDBOX_PROVIDER.VERCEL, unextendedCap: Duration.minutes(45) },
  );

  return yield* Effect.orDie(registry.cloud(SANDBOX_PROVIDER.VERCEL));
});

function failed(failure: SandboxError) {
  return {
    tag: failure._tag,
    retryable: Predicate.isTagged(failure, "SandboxUnavailable") ? failure.retryable : undefined,
  };
}

it.effect("a lookup Vercel fails is unavailable, never read as a sandbox gone", () =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "get").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip((yield* vercelSandbox).get(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect("a command Vercel never ran fails, never answering an exit", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(503, "unavailable", "busy"));

    const failure = yield* Effect.flip(
      (yield* vercelSandbox).run(NAME, { command: "true", args: [] }),
    );

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

const STOPPED = { ...SESSION, status: "stopped" } as const;

it.effect.each([
  {
    said: "a delete Vercel refuses fails, so the sandbox is never taken as released",
    stop: () => Promise.resolve(STOPPED),
  },
  {
    said: "a stop that finds no session still asks Vercel to delete the sandbox",
    stop: () => Promise.reject(answered(404, "not_found", "session not found")),
  },
])("$said", ({ stop }) =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "stop").mockImplementation(stop);
    vi.spyOn(box, "delete").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip((yield* vercelSandbox).delete(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect.each([
  {
    said: "a rate limit whose words name a token is taken again, never a refused credential",
    ask: CREATE_ASK,
    refusal: answered(429, "rate_limited", "token bucket for this project is empty"),
    answer: { tag: "SandboxUnavailable", retryable: true },
  },
  {
    said: "a create whose snapshot Vercel answers missing is a gone snapshot",
    ask: RESTORE_ASK,
    refusal: answered(410, "snapshot_not_found", "gone"),
    answer: { tag: "SnapshotGone", retryable: undefined },
  },
  {
    said: "a bare not-found on a restore never reads the saved snapshot as gone",
    ask: RESTORE_ASK,
    refusal: answered(404, "not_found", "not found"),
    answer: { tag: "SandboxGone", retryable: undefined },
  },
])("$said", ({ ask, refusal, answer }) =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "create").mockRejectedValue(refusal);

    const failure = yield* Effect.flip((yield* vercelSandbox).create(ask));

    assert.deepEqual(failed(failure), answer);
  }),
);

const DEPLOYMENT_ENV = {
  VERCEL_TOKEN: "",
  VERCEL_TEAM_ID: "",
  VERCEL_PROJECT_ID: "prj_deployment_fixture",
  VERCEL_OIDC_TOKEN: "",
} as const;

function oidcContextMissing() {
  return Object.assign(new Error("Could not get credentials from OIDC context."), {
    name: "VercelOidcContextError",
  });
}

it.effect("a deployment with no OIDC context is a refused credential", () =>
  Effect.gen(function* () {
    for (const [name, value] of Object.entries(DEPLOYMENT_ENV)) vi.stubEnv(name, value);
    vi.spyOn(VercelSandbox, "create").mockRejectedValue(oidcContextMissing());

    const unconfigured = computeSandbox(vercel({}), {
      name: "vercel",
      classify: vercelRefusal,
      vcpus: 2,
      files: vercelFileBytes,
      commands: onInstance(vercelCommands),
    });

    const failure = yield* Effect.flip(unconfigured.create(CREATE_ASK));

    assert.deepEqual(failed(failure), { tag: "SandboxCredentialRefused", retryable: undefined });
  }),
);

it.effect(
  "a create hands Vercel the ask's tags and makes the sandbox persistent, so it can pause",
  () =>
    Effect.gen(function* () {
      const created = Object.assign(runningBox(), {
        [Symbol.asyncDispose]: () => Promise.resolve(),
      });

      const create = vi.spyOn(VercelSandbox, "create").mockResolvedValue(created);
      const tags = { "vespin-session": "session-fixture", "vespin-agent": "agent-fixture" };

      yield* (yield* vercelSandbox).create({ ...CREATE_ASK, tags });

      const asked = create.mock.calls[0]?.[0];

      assert.deepEqual(
        { tags: asked?.tags, persistent: asked?.persistent },
        { tags, persistent: true },
      );
    }),
);

function commandData(id: string) {
  return {
    id,
    name: "sudo",
    args: [],
    cwd: "/vercel/sandbox",
    sessionId: SESSION.id,
    exitCode: null,
    startedAt: AT,
  };
}

function commandOf(id: string) {
  return new Command({ sessionId: SESSION.id, cmd: commandData(id) });
}

function startedOf(id: string) {
  return new CommandFinished({ sessionId: SESSION.id, exitCode: 0, cmd: commandData(id) });
}

it.effect(
  "a command as another user hands Vercel its env values in the env field, never its argv, and lets sudo set its identity",
  () =>
    Effect.gen(function* () {
      const box = runningBox();
      vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
      const started = vi.spyOn(box, "runCommand").mockResolvedValue(startedOf("cmd_runner"));

      yield* (yield* vercelSandbox).start(NAME, {
        command: "node",
        args: ["runner.js"],
        env: { TOKEN: SECRET, ...AGENT_IDENTITY },
        user: "agent",
      });

      const [sent] = started.mock.calls[0] ?? [];
      assert.ok(sent !== undefined);

      assert.deepEqual(
        { argv: [sent.cmd, ...(sent.args ?? [])], env: sent.env },
        {
          argv: [
            "sudo",
            "-H",
            "-u",
            "agent",
            "--preserve-env=TOKEN",
            "--",
            "bash",
            "-c",
            'cd "$1" || exit 1; shift; exec "$@"',
            "bash",
            "/home/agent",
            "node",
            "runner.js",
          ],
          env: { TOKEN: SECRET },
        },
      );
    }),
);

it.effect("input for a running command reaches its stdin, never a command's argv", () =>
  Effect.gen(function* () {
    const box = runningBox();
    const command = commandOf("cmd_login");
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "getCommand").mockResolvedValue(command);
    const started = vi.spyOn(box, "runCommand");
    const written: string[] = [];

    vi.spyOn(command, "writeStdin").mockImplementation(async (data) => {
      written.push(Buffer.from(data).toString());
    });

    vi.spyOn(command, "closeStdin").mockImplementation(async () => {
      written.push("EOF");
    });

    yield* (yield* vercelSandbox).commandInput(NAME, "cmd_login", {
      bytes: new TextEncoder().encode(`${SECRET}\n`),
      close: true,
    });

    assert.deepEqual(
      { written, commandsRun: started.mock.calls.length },
      { written: [`${SECRET}\n`, "EOF"], commandsRun: 0 },
    );
  }),
);

it.effect.each([
  {
    said: "a Vercel sandbox taking its snapshot reads as stopping, never running",
    vercel: "snapshotting",
    status: SANDBOX_STATUS.STOPPING,
  },
  {
    said: "an aborted Vercel sandbox reads as failed, never an ordinary stop",
    vercel: "aborted",
    status: SANDBOX_STATUS.FAILED,
  },
] as const)("$said", ({ vercel: status, status: read }) =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(boxOf(status));

    const standing = yield* (yield* vercelSandbox).get(NAME);

    assert.equal(standing?.status, read);
  }),
);

it.effect("a target from the session before a resume finds the sandbox gone", () =>
  Effect.gen(function* () {
    const resumed = runningBox("sbx_session_resumed");
    vi.spyOn(VercelSandbox, "get").mockResolvedValueOnce(runningBox()).mockResolvedValue(resumed);
    vi.spyOn(resumed, "runCommand").mockRejectedValue(answered(500, "internal", "try later"));
    const sandbox = yield* vercelSandbox;

    const before = yield* sandbox.get(NAME);
    assert.isDefined(before?.running);

    const failure = yield* Effect.flip(
      sandbox.run({ name: NAME, running: before.running }, { command: "true", args: [] }),
    );

    assert.deepEqual(failed(failure), { tag: "SandboxGone", retryable: undefined });
  }),
);

it.effect("a snapshot Vercel answers as failed fails, so its source is never released", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(500, "internal", "try later"));
    vi.spyOn(box, "snapshot").mockResolvedValue(snapshotOf("failed"));

    const failure = yield* Effect.flip((yield* vercelSandbox).snapshot(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: undefined });
  }),
);

it.effect("a command on a Vercel sandbox still starting reaches it, never refused as gone", () =>
  Effect.gen(function* () {
    const box = boxOf("pending");
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(503, "unavailable", "busy"));

    const failure = yield* Effect.flip(
      (yield* vercelSandbox).run(NAME, { command: "true", args: [] }),
    );

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect("reopening a Vercel sandbox mid-snapshot meets it ending, never deleting it", () =>
  Effect.gen(function* () {
    const box = boxOf("snapshotting");
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "delete").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip(
      (yield* vercelSandbox).getOrCreate({ ...CREATE_ASK, id: NAME }),
    );

    assert.deepEqual(failed(failure), { tag: "SandboxEnding", retryable: undefined });
  }),
);

it.effect("a running Vercel session handed back seconds before its timeout is extended past a use", () =>
  Effect.gen(function* () {
    const left = 5_000;
    yield* TestClock.setTime(AT + SESSION.timeout - left);
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    const extended = vi.spyOn(box.currentSession(), "extendTimeout").mockResolvedValue();

    yield* (yield* vercelSandbox).getOrCreate({ ...CREATE_ASK, id: NAME });

    assert.deepEqual(
      extended.mock.calls.map(([duration]) => duration),
      [45 * 60_000 - left],
    );
  }),
);

it.effect("files reach the box through Vercel's own write, bytes and mode whole", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(new Error("no command carries file bytes"));
    const written = vi.spyOn(box, "writeFiles").mockResolvedValue();
    const contents = new Uint8Array([0, 1, 2, 250, 255]);

    yield* (yield* vercelSandbox).writeFiles(NAME, [
      { path: "/home/agent/.token", contents, mode: 0o600 },
    ]);

    assert.deepEqual(written.mock.calls[0]?.[0], [
      { path: "/home/agent/.token", content: contents, mode: 0o600 },
    ]);
  }),
);

it.effect(
  "a file reads from Vercel's own read, cut at the bound, and a missing one is nothing",
  () =>
    Effect.gen(function* () {
      const box = runningBox();
      vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
      vi.spyOn(box, "runCommand").mockRejectedValue(new Error("no command carries file bytes"));

      async function* cutShortAfterTheBound() {
        yield Buffer.from([9, 8]);
        yield Buffer.from([7, 6, 5]);
        throw new Error("the read pulled past its bound");
      }

      vi.spyOn(box, "readFile").mockImplementation(async ({ path }) =>
        path === "/tmp/out.bin" ? Readable.from(cutShortAfterTheBound()) : null,
      );

      const sandbox = yield* vercelSandbox;

      assert.deepEqual(
        {
          bounded: yield* sandbox.readFile(NAME, "/tmp/out.bin", 3),
          missing: yield* sandbox.readFile(NAME, "/tmp/none.bin", 3),
        },
        { bounded: new Uint8Array([9, 8, 7]), missing: undefined },
      );
    }),
);
