import { createServer, type IncomingMessage, type Server } from "node:http";
import path from "node:path";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import {
  type ClaimedSandboxRequest,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
  type SandboxRequestKind,
} from "@repo/features/sandbox-request-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Deferred, Duration, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect";
import { TestClock } from "effect/testing";
import { composeSandboxRequests } from "./compose-sandbox-requests.js";
import { type HostVmsServe, SMOLVM_SERVE_STATE } from "./daemon/host-vms.js";
import { reporterLayer } from "./effect/seams.js";

const DEVICE_ID = "8d0f6a52-58d8-4d6b-9d1f-0e8e1d3f6c11";
const REQUEST_ID = "0b6c1c55-5e0e-4b8e-9a41-3a6f1c9c2f10";
const OTHER_REQUEST_ID = "5f1d2e3c-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const SANDBOX = "agent-7f3a";
const DIGEST = `sha256:${"a".repeat(64)}`;
const DEFAULT_GROUP = "ubuntu";

const SMOLVM_API = "/api";

const MACHINES = `${SMOLVM_API}/v1/machines`;

interface SmolvmCall {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

const decodeNamed = Schema.decodeUnknownSync(Schema.Struct({ name: Schema.String }));

interface FakeMachine {
  readonly name: string;
  readonly state: string | undefined;
}

type FakeSmolvmAnswer =
  | FakeMachine
  | { readonly error: string; readonly code: string }
  | { readonly deleted: string }
  | { readonly exitCode: number; readonly stdout: string; readonly stderr: string };

const bodyOf = (request: IncomingMessage) =>
  new Promise<unknown>((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      resolve(text === "" ? undefined : JSON.parse(text));
    });
  });

interface FakeSmolvmOptions {
  readonly drainHeld?: () => void;
  readonly drained?: () => void;
  readonly createAnswerLost?: boolean;
  readonly createHeld?: (made: () => void) => void;
  readonly deleteRefused?: () => boolean;
  readonly deleted?: () => void;
}

const fakeSmolvm = (
  socket: string,
  machines: Map<string, string>,
  options: FakeSmolvmOptions = {},
) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly calls: SmolvmCall[]; readonly server: Server }>((resume) => {
      const calls: SmolvmCall[] = [];
      const reserved = new Set<string>();

      const server = createServer(async (request, response) => {
        const url = new URL(request.url ?? "/", "http://smolvm");
        const body = await bodyOf(request);
        const method = request.method ?? "";
        calls.push({ method, path: url.pathname, body });

        const [name, action] = url.pathname.slice(MACHINES.length + 1).split("/");

        const answer = (status: number, value: FakeSmolvmAnswer) => {
          response.writeHead(status, { "content-type": "application/json" });
          response.end(JSON.stringify(value));
        };

        const missing = () => answer(404, { error: "machine not found", code: "NOT_FOUND" });

        if (url.pathname === "/drain" && method === "POST" && options.drainHeld !== undefined) {
          return options.drainHeld();
        }

        if (url.pathname === "/drain" && method === "POST") {
          for (const [machine, state] of machines) {
            if (state === "running") machines.set(machine, "stopped");
          }

          options.drained?.();
          response.writeHead(200);

          return response.end();
        }

        if (url.pathname === MACHINES && method === "POST") {
          const { name: made } = decodeNamed(body);

          if (machines.has(made) || reserved.has(made)) {
            return answer(409, { error: `machine '${made}' already exists`, code: "CONFLICT" });
          }

          const registered = () => {
            reserved.delete(made);
            machines.set(made, "created");

            if (!response.destroyed) answer(200, { name: made, state: "created" });
          };

          if (options.createHeld !== undefined) {
            reserved.add(made);

            if (options.createAnswerLost === true) response.destroy();

            return options.createHeld(registered);
          }

          machines.set(made, "created");

          if (options.createAnswerLost === true) return response.destroy();

          return answer(200, { name: made, state: "created" });
        }

        if (name === undefined) return missing();
        const decoded = decodeURIComponent(name);
        const state = machines.get(decoded);

        if (state === undefined) return missing();

        if (action === undefined && method === "DELETE" && options.deleteRefused?.() === true) {
          return answer(500, { error: "the machine is busy", code: "INTERNAL" });
        }

        if (action === undefined && method === "DELETE") {
          machines.delete(decoded);
          options.deleted?.();

          return answer(200, { deleted: decoded });
        }

        if (action === undefined) return answer(200, { name: decoded, state });

        if (action === "start") machines.set(decoded, "running");

        if (action === "stop") machines.set(decoded, "stopped");

        if (action === "exec") {
          return answer(200, { exitCode: 0, stdout: `${DEFAULT_GROUP}\n`, stderr: "" });
        }

        return answer(200, { name: decoded, state: machines.get(decoded) });
      });

      server.listen(socket, () => resume(Effect.succeed({ calls, server })));
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
        server.closeAllConnections();
      }),
  );

const answering = (
  machines: Map<string, string>,
  kind: SandboxRequestKind,
  args: ClaimedSandboxRequest["args"] = {},
  standing?: string,
) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const socket = path.join(folder, "s.sock");
    const smolvm = yield* fakeSmolvm(socket, machines);
    const answered = yield* Deferred.make<SandboxOutcome>();
    const asked = yield* Deferred.make<void>();
    let waiting = true;

    const client = {
      sandboxRequests: () =>
        Effect.as(
          Deferred.await(asked),
          waiting ? [{ id: REQUEST_ID, sandboxName: SANDBOX, kind }] : [],
        ),
      claimSandboxRequest: () => {
        waiting = false;

        return Effect.succeed({ id: REQUEST_ID, sandboxName: SANDBOX, kind, args });
      },
      answerSandboxRequest: (_deviceId: string, _id: string, outcome: SandboxOutcome) =>
        Effect.as(Deferred.succeed(answered, outcome), true),
    };

    const composer = yield* composeSandboxRequests({
      deviceId: DEVICE_ID,
      client,
      socket,
      arch: DEVICE_ARCH.ARM64,
      serve: Stream.make({ state: SMOLVM_SERVE_STATE.ANSWERING, restarted: false }),
      switchedOn: Stream.make(true),
    });

    yield* composer.lifetime;
    const startCalls = smolvm.calls.length;

    if (standing !== undefined) machines.set(SANDBOX, standing);
    yield* Deferred.succeed(asked, undefined);
    const outcome = yield* Deferred.await(answered);

    return { outcome, calls: smolvm.calls.slice(startCalls) };
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(
        NodeFileSystem.layer,
        reporterLayer(() => undefined),
        recordingHttpClient(() => jsonResponse({}, 500)).layer,
      ),
    ),
  );

interface Queued {
  readonly id: string;
  readonly kind: SandboxRequestKind;
  readonly args: ClaimedSandboxRequest["args"];
}

interface HostingOptions extends FakeSmolvmOptions {
  readonly unsavedAnswers?: number;
  readonly standing?: string;
  readonly restarted?: boolean;
  readonly serve?: Stream.Stream<HostVmsServe>;
  readonly machines?: ReadonlyArray<readonly [string, string]>;
}

const CREATE_ARGS = {
  image: DIGEST,
  vcpus: 2,
  memoryMib: 2048,
  user: "agent",
  homeFolders: [],
  tags: {},
  branchable: false,
} satisfies ClaimedSandboxRequest["args"];

const hosting = (queued: readonly Queued[], options: HostingOptions = {}) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const socket = path.join(folder, "s.sock");
    const machines = new Map<string, string>(options.machines);

    if (options.standing !== undefined) machines.set(SANDBOX, options.standing);
    const smolvm = yield* fakeSmolvm(socket, machines, options);
    const settled = yield* Deferred.make<void>();
    const firstAnswer = yield* Deferred.make<void>();
    const events: string[] = [];
    const outcomes: SandboxOutcome[] = [];
    const claimed = new Set<string>();
    const saved = new Set<string>();
    let unsaved = options.unsavedAnswers ?? 0;
    const byId = new Map(queued.map((request) => [request.id, request]));

    const client = {
      sandboxRequests: () =>
        Effect.succeed(
          queued.flatMap(({ id, kind }) =>
            claimed.has(id) ? [] : [{ id, kind, sandboxName: SANDBOX }],
          ),
        ),
      claimSandboxRequest: (_deviceId: string, id: string) =>
        Effect.sync(() => {
          const request = byId.get(id);

          if (request === undefined) return undefined;
          claimed.add(id);
          events.push(`claim ${request.kind}`);

          return { ...request, sandboxName: SANDBOX };
        }),
      answerSandboxRequest: (_deviceId: string, id: string, outcome: SandboxOutcome) =>
        Effect.gen(function* () {
          events.push(`answer ${byId.get(id)?.kind}`);
          outcomes.push(outcome);
          yield* Deferred.succeed(firstAnswer, undefined);
          const kept = unsaved === 0;
          unsaved = Math.max(0, unsaved - 1);

          if (kept) saved.add(id);

          if (saved.size === queued.length) yield* Deferred.succeed(settled, undefined);

          return kept;
        }),
    };

    const composer = yield* composeSandboxRequests({
      deviceId: DEVICE_ID,
      client,
      socket,
      arch: DEVICE_ARCH.ARM64,
      serve:
        options.serve ??
        Stream.make({ state: SMOLVM_SERVE_STATE.ANSWERING, restarted: options.restarted ?? true }),
      switchedOn: Stream.make(true),
    });

    yield* Effect.forkScoped(composer.lifetime);

    return { events, outcomes, machines, calls: smolvm.calls, settled, firstAnswer };
  });

const hostLayer = Layer.mergeAll(
  NodeFileSystem.layer,
  reporterLayer(() => undefined),
  recordingHttpClient(() => jsonResponse({}, 500)).layer,
);

const done = (answer: Extract<SandboxOutcome, { outcome: "done" }>["answer"]) => ({
  outcome: SANDBOX_OUTCOME.DONE,
  answer,
});

const nextTick = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

const withClockMoving = <A, E, R>(waited: Effect.Effect<A, E, R>) =>
  Effect.raceFirst(
    waited,
    Effect.forever(TestClock.adjust(Duration.seconds(5)).pipe(Effect.andThen(nextTick))),
  );

const touched = (calls: readonly SmolvmCall[]) =>
  calls.map((call) => `${call.method} ${call.path}`);

describe("composeSandboxRequests", () => {
  it.effect("makes a VM from the image's digest, boots it, and makes the user in it", () =>
    Effect.gen(function* () {
      const machines = new Map<string, string>();

      const { outcome, calls } = yield* answering(machines, SANDBOX_REQUEST_KIND.CREATE, {
        image: DIGEST,
        vcpus: 4,
        memoryMib: 8192,
        user: "agent",
        homeFolders: ["/home/agent/.codex"],
        tags: {},
        branchable: false,
        env: { NO_COLOR: "1" },
      });

      expect(outcome).toEqual(done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64 }));
      expect(machines.get(SANDBOX)).toBe("running");

      expect(touched(calls)).toEqual([
        `POST ${MACHINES}`,
        `POST ${MACHINES}/${SANDBOX}/start`,
        `POST ${MACHINES}/${SANDBOX}/exec`,
        `POST ${MACHINES}/${SANDBOX}/exec`,
      ]);

      expect(calls.find((call) => call.path === MACHINES && call.method === "POST")?.body).toEqual({
        name: SANDBOX,
        image: `ghcr.io/reviewstage/agent-image@${DIGEST}`,
        cpus: 4,
        memoryMb: 8192,
        network: true,
        env: { NO_COLOR: "1" },
      });

      const [, made] = calls.filter((call) => call.path.endsWith("/exec"));
      expect(made?.body).toMatchObject({
        user: "root",
        command: expect.arrayContaining(["agent", DEFAULT_GROUP, "/home/agent/.codex"]),
      });
    }),
  );

  it.effect.each([
    {
      name: "starts a stopped VM",
      kind: SANDBOX_REQUEST_KIND.START,
      before: "stopped",
      after: "running",
      answer: { kind: SANDBOX_REQUEST_KIND.START },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/start`],
    },
    {
      name: "stops a running VM, keeping it",
      kind: SANDBOX_REQUEST_KIND.STOP,
      before: "running",
      after: "stopped",
      answer: { kind: SANDBOX_REQUEST_KIND.STOP },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/stop`],
    },
    {
      name: "reads a stopped VM",
      kind: SANDBOX_REQUEST_KIND.GET,
      before: "stopped",
      after: "stopped",
      answer: {
        kind: SANDBOX_REQUEST_KIND.GET,
        state: SANDBOX_VM_STATE.STOPPED,
        arch: DEVICE_ARCH.ARM64,
      },
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "reads a VM that is gone as missing",
      kind: SANDBOX_REQUEST_KIND.GET,
      before: undefined,
      after: undefined,
      answer: { kind: SANDBOX_REQUEST_KIND.GET, state: SANDBOX_VM_STATE.MISSING },
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "deletes a VM that is already gone",
      kind: SANDBOX_REQUEST_KIND.DELETE,
      before: undefined,
      after: undefined,
      answer: { kind: SANDBOX_REQUEST_KIND.DELETE },
      sent: [`DELETE ${MACHINES}/${SANDBOX}`],
    },
  ] as const)("$name", ({ kind, before, after, answer, sent }) =>
    Effect.gen(function* () {
      const machines = new Map<string, string>();
      const { outcome, calls } = yield* answering(machines, kind, {}, before);

      expect(outcome).toEqual(done(answer));
      expect(touched(calls)).toEqual(sent);
      expect(machines.get(SANDBOX)).toBe(after);
    }),
  );

  it.effect("answers a create from a source VM as unsupported", () =>
    Effect.gen(function* () {
      const machines = new Map<string, string>();

      const { outcome } = yield* answering(machines, SANDBOX_REQUEST_KIND.CREATE, {
        image: DIGEST,
        vcpus: 4,
        memoryMib: 8192,
        user: "agent",
        homeFolders: [],
        tags: {},
        source: "source-acme",
        branchable: false,
      });

      expect(outcome).toEqual({ outcome: SANDBOX_OUTCOME.UNSUPPORTED });
      expect(machines.size).toBe(0);
    }),
  );

  it.effect.each([
    { restarted: true, leftRunning: "stopped" },
    { restarted: false, leftRunning: "running" },
  ])(
    "stops the VMs left running only when smolvm serve started again: $restarted",
    ({ restarted, leftRunning }) =>
      Effect.gen(function* () {
        const host = yield* hosting(
          [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} }],
          {
            restarted,
            machines: [
              ["left-running", "running"],
              ["left-stopped", "stopped"],
            ],
          },
        );

        yield* Deferred.await(host.settled);

        expect(Object.fromEntries(host.machines)).toEqual({
          "left-running": leftRunning,
          "left-stopped": "stopped",
        });
      }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("stops the VMs left running when smolvm serve starts again while the host runs", () =>
    Effect.gen(function* () {
      const serve = yield* SubscriptionRef.make<HostVmsServe>({
        state: SMOLVM_SERVE_STATE.ANSWERING,
        restarted: false,
      });

      const drained = Promise.withResolvers<void>();

      const host = yield* hosting([{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} }], {
        serve: SubscriptionRef.changes(serve),
        machines: [["left-running", "running"]],
        drained: drained.resolve,
      });

      yield* Deferred.await(host.settled);
      expect(host.machines.get("left-running")).toBe("running");

      yield* SubscriptionRef.set(serve, { state: SMOLVM_SERVE_STATE.UNANSWERED });
      yield* SubscriptionRef.set(serve, { state: SMOLVM_SERVE_STATE.ANSWERING, restarted: true });
      yield* Effect.promise(() => drained.promise);

      expect(host.machines.get("left-running")).toBe("stopped");
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("claims no request while smolvm serve does not answer", () =>
    Effect.gen(function* () {
      const serve = yield* SubscriptionRef.make<HostVmsServe>({
        state: SMOLVM_SERVE_STATE.UNANSWERED,
      });

      const host = yield* hosting([{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} }], {
        serve: SubscriptionRef.changes(serve),
      });

      yield* TestClock.adjust(Duration.minutes(1));
      expect(host.events).toEqual([]);

      yield* SubscriptionRef.set(serve, { state: SMOLVM_SERVE_STATE.ANSWERING, restarted: false });
      yield* Deferred.await(host.settled);

      expect(host.events).toEqual(["claim get", "answer get"]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("answers one VM's requests in the order they were queued", () =>
    Effect.gen(function* () {
      const host = yield* hosting([
        { id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS },
        { id: OTHER_REQUEST_ID, kind: SANDBOX_REQUEST_KIND.DELETE, args: {} },
      ]);

      yield* Deferred.await(host.settled);

      expect(host.events).toEqual([
        "claim create",
        "answer create",
        "claim delete",
        "answer delete",
      ]);
      expect(host.machines.has(SANDBOX)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("takes requests once a drain that never answers runs out of time", () =>
    Effect.gen(function* () {
      const drain = Promise.withResolvers<void>();

      const host = yield* hosting([{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} }], {
        drainHeld: drain.resolve,
      });

      yield* Effect.promise(() => drain.promise);
      yield* TestClock.adjust(Duration.hours(1));
      yield* Deferred.await(host.settled);

      expect(host.events).toEqual(["claim get", "answer get"]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("sends an answer again when the service did not keep it", () =>
    Effect.gen(function* () {
      const host = yield* hosting([{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} }], {
        unsavedAnswers: 1,
      });

      yield* Deferred.await(host.firstAnswer);
      yield* TestClock.adjust(Duration.minutes(1));
      yield* Deferred.await(host.settled);

      expect(host.events).toEqual(["claim get", "answer get", "answer get"]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("waits out a create whose pull takes longer than ten minutes", () =>
    Effect.gen(function* () {
      const held = Promise.withResolvers<() => void>();

      const host = yield* hosting(
        [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
        { createHeld: held.resolve },
      );

      const made = yield* Effect.promise(() => held.promise);
      yield* TestClock.adjust(Duration.minutes(15));
      made();
      yield* Deferred.await(host.settled);

      expect(host.outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64 }),
      ]);
      expect(host.machines.get(SANDBOX)).toBe("running");
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("fails a create at its deadline and deletes the VM once smolvm makes it", () =>
    Effect.gen(function* () {
      const held = Promise.withResolvers<() => void>();
      const deleted = Promise.withResolvers<void>();

      const host = yield* hosting(
        [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
        { createHeld: held.resolve, deleted: deleted.resolve },
      );

      const made = yield* Effect.promise(() => held.promise);
      yield* TestClock.adjust(Duration.minutes(31));
      yield* Deferred.await(host.settled);

      expect(host.outcomes.map(({ outcome }) => outcome)).toEqual([SANDBOX_OUTCOME.FAILED]);
      made();
      yield* Effect.promise(() => deleted.promise);

      expect(host.machines.has(SANDBOX)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("makes the next create under a name only once a late create's VM is deleted", () =>
    Effect.gen(function* () {
      const held = Promise.withResolvers<() => void>();
      let creates = 0;

      const host = yield* hosting(
        [
          { id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS },
          { id: OTHER_REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS },
        ],
        {
          createHeld: (made) => {
            creates += 1;

            if (creates === 1) return held.resolve(made);
            made();
          },
        },
      );

      const made = yield* Effect.promise(() => held.promise);
      yield* TestClock.adjust(Duration.minutes(31));
      yield* Deferred.await(host.firstAnswer);
      made();
      yield* Deferred.await(host.settled);

      expect(host.outcomes.map(({ outcome }) => outcome)).toEqual([
        SANDBOX_OUTCOME.FAILED,
        SANDBOX_OUTCOME.DONE,
      ]);
      expect(host.machines.get(SANDBOX)).toBe("running");
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("deletes a lost create's VM again when smolvm refuses the first delete", () =>
    Effect.gen(function* () {
      const refused = Promise.withResolvers<void>();
      const deleted = Promise.withResolvers<void>();
      let refusals = 1;

      yield* hosting([{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }], {
        createAnswerLost: true,
        deleted: deleted.resolve,
        deleteRefused: () => {
          refused.resolve();
          refusals -= 1;

          return refusals >= 0;
        },
      });

      yield* Effect.promise(() => refused.promise);
      yield* TestClock.adjust(Duration.minutes(1));
      yield* Effect.promise(() => deleted.promise);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("deletes a VM left under a create's name and makes it again", () =>
    Effect.gen(function* () {
      const host = yield* hosting(
        [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
        { standing: "stopped" },
      );

      yield* withClockMoving(Deferred.await(host.settled));

      expect(host.outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64 }),
      ]);
      expect(touched(host.calls).filter((call) => call.startsWith("DELETE"))).toHaveLength(1);
      expect(host.machines.get(SANDBOX)).toBe("running");
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("deletes a lost create's VM once smolvm finishes making it", () =>
    Effect.gen(function* () {
      const held = Promise.withResolvers<() => void>();
      const deleted = Promise.withResolvers<void>();

      const host = yield* hosting(
        [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
        { createHeld: held.resolve, createAnswerLost: true, deleted: deleted.resolve },
      );

      const made = yield* Effect.promise(() => held.promise);
      yield* withClockMoving(Deferred.await(host.firstAnswer));
      made();
      yield* withClockMoving(Effect.promise(() => deleted.promise));

      expect(host.outcomes.map(({ outcome }) => outcome)).toEqual([SANDBOX_OUTCOME.FAILED]);
      expect(host.machines.has(SANDBOX)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );
});
