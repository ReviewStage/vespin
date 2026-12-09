import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import { APIError, Sandbox as VercelSandbox, Snapshot as VercelSnapshot } from "@vercel/sandbox";
import { Duration, Effect, Predicate } from "effect";
import { afterEach, vi } from "vitest";
import { sandboxRegistry } from "../registry.js";
import { SANDBOX_STATUS, type SandboxError } from "../vocabulary.js";
import { cloudSandboxEntries } from "./sandbox-provider.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const RESTORE_ASK = { ...CREATE_ASK, from: { snapshotId: "snap_fixture" } } as const;

afterEach(() => {
  vi.restoreAllMocks();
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

  const registry = sandboxRegistry(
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
