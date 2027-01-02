import { vercel } from "@computesdk/vercel";
import { assert, it } from "@effect/vitest";
import { SANDBOX_PROVIDER } from "@repo/wire";
import {
  APIError,
  Session,
  Sandbox as VercelSandbox,
  Snapshot as VercelSnapshot,
} from "@vercel/sandbox";
import { Duration, Effect, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, expect, vi } from "vitest";
import { sandboxRegistry } from "../registry.js";
import { overMovingClock } from "../testing/moving-clock.js";
import { SANDBOX_STATUS, type SandboxError } from "../vocabulary.js";
import { cloudSandboxEntries } from "./cloud-sandbox-entries.js";

const NAME = "agent-sandbox-fixture";

const AT = Date.UTC(2026, 11, 9);

const CREATE_ASK = { label: NAME, from: { blank: true }, tags: {}, env: {} } as const;

const RESTORE_ASK = { ...CREATE_ASK, from: { snapshotId: "snap_fixture" } } as const;

const DEPLOYMENT_ENV = {
  VERCEL_TOKEN: "",
  VERCEL_TEAM_ID: "",
  VERCEL_PROJECT_ID: "prj_deployment_fixture",
  VERCEL_OIDC_TOKEN: "",
} as const;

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

function boxOf(status: VercelStatus, sessionId = SESSION_ID, startedAt = AT, persistent = false) {
  return new VercelSandbox({
    routes: [],
    session: { ...SESSION, id: sessionId, status, startedAt },
    sandbox: {
      name: NAME,
      persistent,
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

function vercelSandboxOn(open: () => ReturnType<typeof vercel>) {
  return Effect.gen(function* () {
    const entry = (yield* Effect.orDie(cloudSandboxEntries)).find(
      (each) => each.key === SANDBOX_PROVIDER.VERCEL,
    );

    assert.isDefined(entry);

    const registry = yield* sandboxRegistry([{ ...entry, open }], {
      deploymentDefault: SANDBOX_PROVIDER.VERCEL,
      unextendedCap: Duration.minutes(45),
    });

    return yield* Effect.orDie(registry.cloud(SANDBOX_PROVIDER.VERCEL));
  });
}

const vercelSandbox = vercelSandboxOn(() =>
  vercel({ token: "fixture-token", teamId: "team_fixture", projectId: "prj_fixture" }),
);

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

type ListedSnapshot = Awaited<ReturnType<VercelSandbox["listSnapshots"]>>["snapshots"][number];

function listedSnapshots(
  snapshots: readonly Partial<ListedSnapshot>[],
): Awaited<ReturnType<VercelSandbox["listSnapshots"]>> {
  const full = snapshots.map(
    (item, index): ListedSnapshot => ({
      id: `snap_listed_${index}`,
      sourceSessionId: SESSION_ID,
      region: "iad1",
      status: "created",
      sizeBytes: 0,
      createdAt: AT,
      updatedAt: AT,
      ...item,
    }),
  );

  return {
    snapshots: full,
    pagination: { count: full.length, next: null },
    async *[Symbol.asyncIterator]() {
      yield* full;
    },
    async *pages() {
      yield { snapshots: full, pagination: { count: full.length, next: null } };
    },
    toArray: () => Promise.resolve(full),
  };
}

it.effect(
  "a persistent delete with no manual snapshots asks Vercel to remove orphaned snapshots",
  () =>
    Effect.gen(function* () {
      const box = boxOf("running", SESSION_ID, AT, true);
      vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
      vi.spyOn(box, "stop").mockResolvedValue(STOPPED);
      vi.spyOn(box, "listSnapshots").mockResolvedValue(
        listedSnapshots([{ id: "snap_auto", creationMethod: "automatic", status: "created" }]),
      );
      const remove = vi.spyOn(box, "delete").mockResolvedValue(undefined);

      yield* (yield* vercelSandbox).delete(NAME);

      expect(remove).toHaveBeenCalledWith({ deleteOrphanSnapshots: true });
    }),
);

it.effect.each([
  {
    said: "a persistent delete with a manual snapshot keeps deleteOrphanSnapshots off so the saved snapshot survives",
    box: () => {
      const created = boxOf("running", SESSION_ID, AT, true);
      vi.spyOn(created, "listSnapshots").mockResolvedValue(
        listedSnapshots([{ id: "snap_manual", creationMethod: "manual", status: "created" }]),
      );

      return created;
    },
  },
  {
    said: "a non-persistent delete keeps deleteOrphanSnapshots off",
    box: () => runningBox(),
  },
])("$said", ({ box: makeBox }) =>
  Effect.gen(function* () {
    const box = makeBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "stop").mockResolvedValue(STOPPED);
    const remove = vi.spyOn(box, "delete").mockResolvedValue(undefined);

    yield* (yield* vercelSandbox).delete(NAME);

    expect(remove).toHaveBeenCalledWith(undefined);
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

    const failure = yield* overMovingClock(Effect.flip((yield* vercelSandbox).create(ask)));

    assert.deepEqual(failed(failure), answer);
  }),
);

function oidcContextMissing() {
  return Object.assign(new Error("Could not get credentials from OIDC context."), {
    name: "VercelOidcContextError",
  });
}

const deploymentSandbox = Effect.suspend(() => {
  for (const [name, value] of Object.entries(DEPLOYMENT_ENV)) vi.stubEnv(name, value);

  return vercelSandboxOn(() => vercel({}));
});

it.effect.each([
  {
    said: "a create",
    method: "create",
    called: () => Effect.flatMap(deploymentSandbox, (sandbox) => sandbox.create(CREATE_ASK)),
  },
  {
    said: "a lookup",
    method: "get",
    called: () => Effect.flatMap(deploymentSandbox, (sandbox) => sandbox.get(NAME)),
  },
] as const)(
  "$said on a deployment with no OIDC context is a refused credential",
  ({ method, called }) =>
    Effect.gen(function* () {
      vi.spyOn(VercelSandbox, method).mockRejectedValue(oidcContextMissing());

      const failure = yield* Effect.flip(called());

      assert.deepEqual(failed(failure), { tag: "SandboxCredentialRefused", retryable: undefined });
    }),
);

it.effect.each([
  {
    said: "a Vercel sandbox taking its snapshot reads as stopped, never running",
    vercel: "snapshotting",
    status: SANDBOX_STATUS.STOPPED,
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

it.effect("a resumed session can renew its lease on a sandbox older than the session limit", () =>
  Effect.gen(function* () {
    const sessionStart = AT + Duration.toMillis(Duration.hours(36));
    let expiresAt = sessionStart + SESSION.timeout;
    yield* TestClock.setTime(sessionStart);
    vi.spyOn(Date, "now").mockReturnValue(sessionStart);
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(
      boxOf("running", "sbx_session_resumed", sessionStart),
    );
    vi.spyOn(Session.prototype, "extendTimeout").mockImplementation((duration) => {
      expiresAt += duration;

      return Promise.resolve();
    });

    const sandbox = yield* vercelSandbox;

    expect(yield* sandbox.touch(NAME, {})).toBe(true);
    expect(expiresAt).toBe(sessionStart + Duration.toMillis(Duration.minutes(10)));
    expect((yield* sandbox.get(NAME))?.createdAt).toBe(AT);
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

it.effect("a create hands Vercel the ask's tags", () =>
  Effect.gen(function* () {
    const created = Object.assign(runningBox(), { [Symbol.asyncDispose]: () => Promise.resolve() });
    const create = vi.spyOn(VercelSandbox, "create").mockResolvedValue(created);
    const tags = { "vespin-session": "session-fixture", "vespin-agent": "agent-fixture" };

    yield* (yield* vercelSandbox).create({ ...CREATE_ASK, tags });

    assert.deepEqual(create.mock.calls[0]?.[0]?.tags, tags);
  }),
);

it.effect.each([
  {
    said: "an already-deleted snapshot is treated as gone",
    setup: () => {
      vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshotOf("deleted"));
    },
  },
  {
    said: "a failed snapshot is treated as gone",
    setup: () => {
      vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshotOf("failed"));
    },
  },
  {
    said: "a created snapshot Vercel answers 400 expired or deleted on delete is treated as gone",
    setup: () => {
      const snapshot = snapshotOf("created");
      vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshot);
      vi.spyOn(snapshot, "delete").mockRejectedValue(
        answered(400, "bad_request", "Snapshot expired or deleted."),
      );
    },
  },
  {
    said: "a snapshot Vercel answers 404 on lookup is treated as gone",
    setup: () => {
      vi.spyOn(VercelSnapshot, "get").mockRejectedValue(
        answered(404, "not_found", "Snapshot not found"),
      );
    },
  },
])("deleting $said", ({ setup }) =>
  Effect.gen(function* () {
    setup();

    yield* (yield* vercelSandbox).deleteSnapshot("snap_fixture");
  }),
);

it.effect.each([
  {
    said: "a 500 on snapshot lookup fails as retryable unavailable",
    setup: () => {
      vi.spyOn(VercelSnapshot, "get").mockRejectedValue(answered(500, "internal", "try later"));
    },
    answer: { tag: "SandboxUnavailable", retryable: true },
  },
  {
    said: "a 500 on snapshot delete fails as retryable unavailable",
    setup: () => {
      const snapshot = snapshotOf("created");
      vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshot);
      vi.spyOn(snapshot, "delete").mockRejectedValue(answered(500, "internal", "try later"));
    },
    answer: { tag: "SandboxUnavailable", retryable: true },
  },
  {
    said: "an unrelated 400 on snapshot delete still fails as unavailable",
    setup: () => {
      const snapshot = snapshotOf("created");
      vi.spyOn(VercelSnapshot, "get").mockResolvedValue(snapshot);
      vi.spyOn(snapshot, "delete").mockRejectedValue(
        answered(400, "bad_request", "Invalid snapshot id"),
      );
    },
    answer: { tag: "SandboxUnavailable", retryable: undefined },
  },
])("deleting a snapshot: $said", ({ setup, answer }) =>
  Effect.gen(function* () {
    setup();

    const failure = yield* Effect.flip((yield* vercelSandbox).deleteSnapshot("snap_fixture"));

    expect(failed(failure)).toEqual(answer);
  }),
);

it.effect("files reach a Vercel sandbox staged in an archive only their owner can read", () =>
  Effect.gen(function* () {
    const box = runningBox();
    vi.spyOn(VercelSandbox, "get").mockResolvedValue(box);
    vi.spyOn(box, "runCommand").mockRejectedValue(answered(503, "unavailable", "busy"));
    const staged = vi.spyOn(box, "writeFiles").mockResolvedValue();
    const removed = vi.spyOn(box.fs, "rm").mockResolvedValue();

    yield* Effect.flip(
      (yield* vercelSandbox).writeFiles(NAME, [
        { path: "/tmp/fixture.txt", contents: new TextEncoder().encode("ok"), mode: 0o644 },
      ]),
    );

    const [archive] = staged.mock.calls[0]?.[0] ?? [];

    assert.strictEqual(archive?.mode, 0o600);
    assert.deepEqual(
      removed.mock.calls.map(([path]) => path),
      [archive?.path],
    );
  }),
);
