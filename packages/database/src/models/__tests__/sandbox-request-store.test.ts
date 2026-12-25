import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, it } from "@effect/vitest";
import { DEVICE_ARCH, type DeviceAgentObject } from "@repo/features/device-agent-wire";
import {
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  type SandboxAnswer,
  type SandboxRequest,
} from "@repo/features/sandbox-request-wire";
import { eq } from "drizzle-orm";
import { Effect, Logger, Option, Redacted, References, Result, Tracer } from "effect";
import { Database } from "../../core/query.js";
import { sandboxRequest } from "../../schemas/device-agent.js";
import { DEVICE_LAYOUT, deviceDb, getTestDB, openAccounts } from "../../testing/index.js";
import { registerDevice } from "../device-store.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  answerSandboxRequest,
  claimSandboxRequest,
  queueSandboxRequest,
  sandboxRequestsWaiting,
  takeSandboxRequestOutcome,
  withdrawExpiredSandboxRequests,
  withdrawSandboxRequest,
  withdrawWaitingSandboxRequests,
} from "../sandbox-request-store.js";

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
);

const COMMAND_ID = "6f1c2b4e-8d3a-4f5b-9c7e-0a1b2c3d4e5f";
const WRITE_ID = "2d7e9a41-3b6c-4f08-a5d2-7c1e9b0f4a63";

const LATER = new Date("2026-12-08T00:00:00Z");

const DIGEST = `sha256:${"ab".repeat(32)}`;

const ENV_MARKER = "workspace-secret-4c9e";

interface KindCase {
  readonly request: SandboxRequest;
  readonly wireArgs: DeviceAgentObject;
  readonly answer: SandboxAnswer;
}

const CASES: readonly KindCase[] = [
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.CREATE,
      args: {
        image: DIGEST,
        vcpus: 4,
        memoryMib: 8192,
        user: "agent",
        homeFolders: ["/home/agent/.codex"],
        tags: { workspace: "acme" },
        source: "source-acme",
        branchable: false,
        env: { NO_COLOR: "1" },
      },
    },
    wireArgs: {
      image: DIGEST,
      vcpus: 4,
      memoryMib: 8192,
      user: "agent",
      homeFolders: ["/home/agent/.codex"],
      tags: { workspace: "acme" },
      source: "source-acme",
      branchable: false,
      env: { NO_COLOR: "1" },
    },
    answer: { kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64 },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.START, args: {} },
    wireArgs: {},
    answer: { kind: SANDBOX_REQUEST_KIND.START },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.STOP, args: {} },
    wireArgs: {},
    answer: { kind: SANDBOX_REQUEST_KIND.STOP },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.DELETE, args: {} },
    wireArgs: {},
    answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.GET, args: {} },
    wireArgs: {},
    answer: {
      kind: SANDBOX_REQUEST_KIND.GET,
      state: SANDBOX_VM_STATE.STOPPED,
      arch: DEVICE_ARCH.X64,
    },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.RUN,
      args: {
        command: ["git", "fetch", "origin"],
        user: "agent",
        env: { GIT_TERMINAL_PROMPT: "0", WORKSPACE_TOKEN: ENV_MARKER },
        cwd: "/workspace",
        timeoutMs: 60_000,
      },
    },
    wireArgs: {
      command: ["git", "fetch", "origin"],
      user: "agent",
      env: { GIT_TERMINAL_PROMPT: "0", WORKSPACE_TOKEN: ENV_MARKER },
      cwd: "/workspace",
      timeoutMs: 60_000,
    },
    answer: {
      kind: SANDBOX_REQUEST_KIND.RUN,
      exitCode: 128,
      stdout: "",
      stderr: "fatal: could not read Username",
    },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.START_COMMAND,
      args: {
        commandId: COMMAND_ID,
        command: ["node", "runner.js"],
        user: "agent",
        env: { RUNNER_TOKEN: "runner-secret-7d1f" },
      },
    },
    wireArgs: {
      commandId: COMMAND_ID,
      command: ["node", "runner.js"],
      user: "agent",
      env: { RUNNER_TOKEN: "runner-secret-7d1f" },
    },
    answer: { kind: SANDBOX_REQUEST_KIND.START_COMMAND },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
      args: { commandId: COMMAND_ID, writeId: WRITE_ID, data: new TextEncoder().encode("hi") },
    },
    wireArgs: { commandId: COMMAND_ID, writeId: WRITE_ID, data: "aGk=" },
    answer: { kind: SANDBOX_REQUEST_KIND.WRITE_STDIN },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
      args: { commandId: COMMAND_ID, waitMs: 5_000 },
    },
    wireArgs: { commandId: COMMAND_ID, waitMs: 5_000 },
    answer: { kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT, exitCode: null },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.STDERR_TAIL,
      args: { commandId: COMMAND_ID, maxBytes: 4_096 },
    },
    wireArgs: { commandId: COMMAND_ID, maxBytes: 4_096 },
    answer: { kind: SANDBOX_REQUEST_KIND.STDERR_TAIL, stderr: "listening" },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.KILL, args: { commandId: COMMAND_ID } },
    wireArgs: { commandId: COMMAND_ID },
    answer: { kind: SANDBOX_REQUEST_KIND.KILL },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
      args: {
        files: [
          {
            path: "/home/agent/.env",
            contents: new TextEncoder().encode("KEY=v"),
            mode: 0o600,
            owner: "agent",
          },
        ],
      },
    },
    wireArgs: {
      files: [{ path: "/home/agent/.env", contents: "S0VZPXY=", mode: 0o600, owner: "agent" }],
    },
    answer: { kind: SANDBOX_REQUEST_KIND.WRITE_FILES },
  },
  {
    request: { kind: SANDBOX_REQUEST_KIND.SET_BRANCH_POINT, args: {} },
    wireArgs: {},
    answer: { kind: SANDBOX_REQUEST_KIND.SET_BRANCH_POINT },
  },
  {
    request: {
      kind: SANDBOX_REQUEST_KIND.REPORT,
      args: {
        vms: [
          { name: "source-acme", state: SANDBOX_VM_STATE.RUNNING, branches: 2 },
          { name: "agent-1", state: SANDBOX_VM_STATE.STOPPED },
        ],
      },
    },
    wireArgs: {
      vms: [
        { name: "source-acme", state: SANDBOX_VM_STATE.RUNNING, branches: 2 },
        { name: "agent-1", state: SANDBOX_VM_STATE.STOPPED },
      ],
    },
    answer: {
      kind: SANDBOX_REQUEST_KIND.REPORT,
      wanted: [
        { name: "source-acme", state: SANDBOX_VM_WANTED.RUNNING },
        { name: "agent-1", state: SANDBOX_VM_WANTED.DELETED },
      ],
    },
  },
];

const openDevice = (userId: string) =>
  Effect.gen(function* () {
    const deviceId = randomUUID();
    yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });

    return deviceId;
  });

const storedColumns = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ args: sandboxRequest.sealedArgs, outcome: sandboxRequest.sealedOutcome })
      .from(sandboxRequest)
      .where(eq(sandboxRequest.id, id));

    return row === undefined ? "" : `${row.args}${row.outcome ?? ""}`;
  });

const recorded = () => {
  const lines: string[] = [];
  const spans: Tracer.NativeSpan[] = [];

  const tracer = Tracer.make({
    span: (options) => {
      const span = new Tracer.NativeSpan(options);
      spans.push(span);

      return span;
    },
  });

  const seen = () =>
    JSON.stringify([
      lines,
      spans.map((span) => [
        span.name,
        [...span.attributes],
        span.events.map(([name, , attributes]) => [name, attributes]),
      ]),
    ]);

  const watched = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.withTracer(tracer),
      Effect.provideService(References.MinimumLogLevel, "All"),
      Effect.provide(
        Logger.layer([
          Logger.make(({ message, fiber }) => {
            lines.push(
              JSON.stringify([
                message,
                Object.entries(fiber.getRef(References.CurrentLogAnnotations)),
              ]),
            );
          }),
        ]),
      ),
    );

  return { seen, watched };
};

it.layer(getTestDB())("the sandbox request store", (it) => {
  describe("a request crosses the store sealed and comes back whole", () => {
    it.effect.each(CASES)("$request.kind", ({ request, wireArgs, answer }) =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        const deviceId = yield* openDevice(owner);
        const id = randomUUID();
        const sandboxName = "agent-1";

        assert.equal(
          yield* queueSandboxRequest(ring, owner, { id, deviceId, sandboxName, request }),
          true,
        );
        assert.deepEqual(yield* sandboxRequestsWaiting(yield* deviceDb(owner, deviceId)), [
          { id, sandboxName, kind: request.kind },
        ]);
        assert.deepEqual(
          yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), id),
          Option.some({ id, sandboxName, kind: request.kind, args: wireArgs }),
        );
        const outcome = { outcome: SANDBOX_OUTCOME.DONE, answer } as const;
        assert.ok(
          Option.isSome(
            yield* answerSandboxRequest(ring, yield* deviceDb(owner, deviceId), id, outcome),
          ),
        );
        const stored = yield* storedColumns(id);

        for (const plain of [JSON.stringify(wireArgs), JSON.stringify(answer)]) {
          assert.ok(!stored.includes(plain), `the row holds ${plain} in the clear`);
        }

        assert.deepEqual(yield* takeSandboxRequestOutcome(ring, owner, id), Option.some(outcome));
        assert.equal(yield* storedColumns(id), "", "the answered row is deleted once read");
      }),
    );
  });

  it.effect("a command's environment reaches no stored row, log line, or span", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const deviceId = yield* openDevice(owner);
      const { seen, watched } = recorded();
      const run = CASES.find(({ request }) => request.kind === SANDBOX_REQUEST_KIND.RUN)?.request;
      assert.ok(run !== undefined);
      const id = randomUUID();
      const corrupt = randomUUID();

      yield* watched(
        Effect.gen(function* () {
          yield* queueSandboxRequest(ring, owner, {
            id,
            deviceId,
            sandboxName: "agent-1",
            request: run,
          });
          yield* queueSandboxRequest(ring, owner, {
            id: corrupt,
            deviceId,
            sandboxName: "agent-2",
            request: run,
          });
          const db = yield* Database;
          yield* db
            .update(sandboxRequest)
            .set({ sealedArgs: "1:corrupt" })
            .where(eq(sandboxRequest.id, corrupt));
          const claimed = yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), id);
          assert.ok(JSON.stringify(claimed).includes(ENV_MARKER));
          assert.ok(!(yield* storedColumns(id)).includes(ENV_MARKER));
          assert.ok(
            Option.isNone(
              yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), corrupt),
            ),
          );
        }),
      );

      assert.ok(!seen().includes(ENV_MARKER), "a log line or span carries the environment");
    }),
  );

  it.effect("a claimed request whose arguments do not open is settled as failed", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const deviceId = yield* openDevice(owner);
      const id = randomUUID();
      const request = { kind: SANDBOX_REQUEST_KIND.START, args: {} } as const;
      yield* queueSandboxRequest(ring, owner, { id, deviceId, sandboxName: "agent-1", request });
      const db = yield* Database;
      yield* db
        .update(sandboxRequest)
        .set({ sealedArgs: "1:corrupt" })
        .where(eq(sandboxRequest.id, id));

      assert.ok(
        Option.isNone(yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), id)),
      );
      const settled = yield* takeSandboxRequestOutcome(ring, owner, id);
      assert.deepEqual(
        Option.map(settled, ({ outcome }) => outcome),
        Option.some(SANDBOX_OUTCOME.FAILED),
      );
    }),
  );

  it.effect(
    "one account's device neither lists, claims, answers, withdraws, nor expires another's request",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;
        const deviceId = yield* openDevice(owner);
        const theirDevice = yield* openDevice(other);
        const id = randomUUID();
        const request = { kind: SANDBOX_REQUEST_KIND.START, args: {} } as const;
        const queued = { id, deviceId, sandboxName: "agent-1", request };
        const unsupported = { outcome: SANDBOX_OUTCOME.UNSUPPORTED } as const;

        assert.equal(
          yield* queueSandboxRequest(ring, other, { ...queued, id: randomUUID() }),
          false,
          "a request is not queued to another account's device",
        );
        yield* queueSandboxRequest(ring, owner, queued);
        yield* withdrawSandboxRequest(other, id);
        yield* withdrawExpiredSandboxRequests(other, LATER);

        assert.deepEqual(yield* sandboxRequestsWaiting(yield* deviceDb(other, deviceId)), []);
        assert.deepEqual(yield* sandboxRequestsWaiting(yield* deviceDb(other, theirDevice)), []);
        assert.ok(
          Option.isNone(yield* claimSandboxRequest(ring, yield* deviceDb(other, deviceId), id)),
        );
        assert.ok(
          Option.isNone(yield* claimSandboxRequest(ring, yield* deviceDb(other, theirDevice), id)),
        );
        assert.ok(
          Option.isSome(yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), id)),
        );
        assert.ok(
          Option.isNone(
            yield* answerSandboxRequest(ring, yield* deviceDb(other, theirDevice), id, unsupported),
          ),
        );
        assert.ok(
          Option.isNone(
            yield* answerSandboxRequest(ring, yield* deviceDb(other, deviceId), id, unsupported),
          ),
        );
        assert.ok(
          Option.isSome(
            yield* answerSandboxRequest(ring, yield* deviceDb(owner, deviceId), id, unsupported),
          ),
        );
        assert.ok(Option.isNone(yield* takeSandboxRequestOutcome(ring, other, id)));
        assert.deepEqual(
          yield* takeSandboxRequestOutcome(ring, owner, id),
          Option.some(unsupported),
        );
        yield* queueSandboxRequest(ring, owner, { ...queued, id: randomUUID() });
        yield* withdrawExpiredSandboxRequests(owner, LATER);
        assert.deepEqual(
          yield* sandboxRequestsWaiting(yield* deviceDb(owner, deviceId)),
          [],
          "its own expiry",
        );
      }),
  );

  it.effect("withdraws only a VM's unclaimed requests of the kinds named", () =>
    Effect.gen(function* () {
      const { owner } = yield* openAccounts;
      const deviceId = yield* openDevice(owner);
      const stop = { kind: SANDBOX_REQUEST_KIND.STOP, args: {} } as const;
      const start = { kind: SANDBOX_REQUEST_KIND.START, args: {} } as const;
      const claimed = randomUUID();

      const queue = (sandboxName: string, request: SandboxRequest, id = randomUUID()) =>
        queueSandboxRequest(ring, owner, { id, deviceId, sandboxName, request });

      yield* queue("agent-1", stop, claimed);
      yield* claimSandboxRequest(ring, yield* deviceDb(owner, deviceId), claimed);
      yield* queue("agent-1", stop);
      yield* queue("agent-1", start);
      yield* queue("agent-2", stop);

      const withdrawn = yield* withdrawWaitingSandboxRequests(owner, deviceId, "agent-1", [
        SANDBOX_REQUEST_KIND.STOP,
      ]);

      const left = yield* Effect.flatMap(Database, (db) =>
        db
          .select({ name: sandboxRequest.sandboxName, kind: sandboxRequest.kind })
          .from(sandboxRequest)
          .where(eq(sandboxRequest.deviceId, deviceId)),
      );

      assert.deepEqual(left.map((row) => `${row.name}/${row.kind}`).sort(), [
        "agent-1/start",
        "agent-1/stop",
        "agent-2/stop",
      ]);
      assert.deepEqual(withdrawn, [SANDBOX_REQUEST_KIND.STOP]);
    }),
  );
});
