import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import { APIError, Command, CommandFinished, Sandbox as VercelSandbox } from "@vercel/sandbox";
import { Effect, Predicate } from "effect";
import { afterEach, vi } from "vitest";
import { computeSandbox } from "../compute-sandbox.js";
import { onInstance } from "../native-commands.js";
import type { SandboxError } from "../vocabulary.js";
import { vercelRefusal } from "./refusals.js";
import { vercelCommands } from "./vercel-commands.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const SECRET = "fixture-secret-env-value-0123456789";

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

const SESSION = {
  id: "sbx_session_fixture",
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

function runningBox() {
  return new VercelSandbox({
    routes: [],
    session: SESSION,
    sandbox: {
      name: NAME,
      persistent: false,
      createdAt: AT,
      updatedAt: AT,
      currentSessionId: "sbx_session_fixture",
      status: "running",
    },
  });
}

function vercelSandbox() {
  return computeSandbox(
    vercel({ token: "fixture-token", teamId: "team_fixture", projectId: "prj_fixture" }),
    { name: "vercel", classify: vercelRefusal, vcpus: 2, commands: onInstance(vercelCommands) },
  );
}

function failed(failure: SandboxError) {
  return {
    tag: failure._tag,
    retryable: Predicate.isTagged(failure, "SandboxUnavailable") ? failure.retryable : undefined,
  };
}

it.effect("a lookup Vercel fails is unavailable, never read as a sandbox gone", () =>
  Effect.gen(function* () {
    vi.spyOn(VercelSandbox, "get").mockRejectedValue(answered(500, "internal", "try later"));

    const failure = yield* Effect.flip(vercelSandbox().get(NAME));

    assert.deepEqual(failed(failure), { tag: "SandboxUnavailable", retryable: true });
  }),
);

it.effect("a command Vercel never ran fails, never answering an exit", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(503, "unavailable", "busy"));

    const failure = yield* Effect.flip(vercelSandbox().run(NAME, { command: "true", args: [] }));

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

    const failure = yield* Effect.flip(vercelSandbox().delete(NAME));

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

    const failure = yield* Effect.flip(vercelSandbox().create(ask));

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
      commands: onInstance(vercelCommands),
    });

    const failure = yield* Effect.flip(unconfigured.create(CREATE_ASK));

    assert.deepEqual(failed(failure), { tag: "SandboxCredentialRefused", retryable: undefined });
  }),
);

it.effect("a create hands Vercel the ask's tags", () =>
  Effect.gen(function* () {
    const created = Object.assign(runningBox(), { [Symbol.asyncDispose]: () => Promise.resolve() });
    const create = vi.spyOn(VercelSandbox, "create").mockResolvedValue(created);
    const tags = { "vespin-session": "session-fixture", "vespin-agent": "agent-fixture" };

    yield* vercelSandbox().create({ ...CREATE_ASK, tags });

    assert.deepEqual(create.mock.calls[0]?.[0]?.tags, tags);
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
  "a command as another user hands Vercel its env values in the env field, never its argv",
  () =>
    Effect.gen(function* () {
      const box = runningBox();
      vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
      const started = vi.spyOn(box, "runCommand").mockResolvedValue(startedOf("cmd_runner"));

      yield* vercelSandbox().start(NAME, {
        command: "node",
        args: ["runner.js"],
        env: { TOKEN: SECRET },
        user: "agent",
      });

      const [sent] = started.mock.calls[0] ?? [];
      assert.ok(sent !== undefined);

      assert.deepEqual(
        { argv: [sent.cmd, ...(sent.args ?? [])], env: sent.env },
        {
          argv: [
            "sudo",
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

    yield* vercelSandbox().commandInput(NAME, "cmd_login", {
      bytes: new TextEncoder().encode(`${SECRET}\n`),
      close: true,
    });

    assert.deepEqual(
      { written, commandsRun: started.mock.calls.length },
      { written: [`${SECRET}\n`, "EOF"], commandsRun: 0 },
    );
  }),
);
