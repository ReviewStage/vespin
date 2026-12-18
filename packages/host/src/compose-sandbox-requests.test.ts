import { createServer, type IncomingMessage, type Server } from "node:http";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import type { HostedDeviceAgentClient } from "@repo/features";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import {
  type ClaimedSandboxRequest,
  SANDBOX_FAILURE_CODE,
  SANDBOX_FILE_ENCODING,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_SEED,
  SANDBOX_VM_STATE,
  SANDBOX_VM_WANTED,
  type SandboxOutcome,
  type SandboxRequestKind,
  type WaitingSandboxRequest,
} from "@repo/features/sandbox-request-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import {
  Array as Arr,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Layer,
  Logger,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect";
import * as FileSystem from "effect/FileSystem";
import { TestClock } from "effect/testing";
import { composeSandboxRequests } from "./compose-sandbox-requests.js";
import { HOST_VM_GATEWAY_STAND_IN } from "./daemon/gateway-decider.js";
import { type HostVmsServe, SMOLVM_SERVE_STATE } from "./daemon/host-vms.js";
import type { DiskFreeBytes } from "./daemon/smolvm-disk.js";
import { reporterLayer } from "./effect/seams.js";
import {
  SMOLVM_EGRESS_ACTION,
  SMOLVM_MACHINE_STATE,
  SMOLVM_STREAM,
  SMOLVM_TRANSPORT,
} from "./node/smolvm/smolvm-client.js";
import { ENV_KEPT_DECIDER, SMOLVM_INTERCEPTOR } from "./testing/smolvm-answering.js";

const DEVICE_ID = "8d0f6a52-58d8-4d6b-9d1f-0e8e1d3f6c11";
const REQUEST_ID = "0b6c1c55-5e0e-4b8e-9a41-3a6f1c9c2f10";
const OTHER_REQUEST_ID = "5f1d2e3c-7a8b-4c9d-8e0f-1a2b3c4d5e6f";
const THIRD_REQUEST_ID = "9c2e4a61-3b5d-4f7e-8a1c-6d0b2f4e8a13";
const SANDBOX = "agent-7f3a";
const DIGEST = `sha256:${"a".repeat(64)}`;
const DEFAULT_GROUP = "ubuntu";

const MACHINES = "/api/v1/machines";

interface SmolvmCall {
  readonly method: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly body: unknown;
}

interface FakeChunk {
  readonly stream: (typeof SMOLVM_STREAM)[keyof typeof SMOLVM_STREAM];
  readonly offset: number;
  readonly data: string;
}

interface FakeSession {
  readonly output: FakeChunk[];
  stdin: string;
  stdinApplied: number;
  exitCode: number | undefined;
  readonly moved: (() => void)[];
}

type FakeMachineState = (typeof SMOLVM_MACHINE_STATE)[keyof typeof SMOLVM_MACHINE_STATE];

interface FakeVm {
  readonly machines: Map<string, FakeMachineState>;
  readonly sessions: Map<string, FakeSession>;
  readonly boots: Map<string, number>;
  readonly pauseLost: Set<string>;
  readonly rules: Map<string, unknown>;
}

const COMMAND_ID = "5a1c3d0e-7b2f-4e8a-9c6d-2f4b1e3a7c90";
const RESUMED_COMMAND_ID = "8e2d4f1a-3c5b-4a7e-b9d0-6f1e2a3b4c5d";
const UNKNOWN_OWNER = "ghost";

const WRITE_ID = "9e2b7c14-6a3d-4f1e-8b5c-0d7a2e9f3c61";
const NEXT_WRITE_ID = "1f6a8d3b-2c9e-4b7a-9d4f-5e0c8a1b7d22";
const LAST_WRITE_ID = "6b3e9f12-8d4a-4c7b-a5e1-2f0d9c8b7a34";
const AGENT_UID = 1001;
const AGENT_GID = 1002;
const ENDING_COMMAND = ["sh", "-c", "echo out; echo boom >&2; exit 7"];

const decodeMade = Schema.decodeUnknownSync(
  Schema.Struct({ name: Schema.String, egressRules: Schema.Array(Schema.Unknown) }),
);

const HOST_VM_RULES = [
  {
    transport: SMOLVM_TRANSPORT.TCP,
    cidr: `${HOST_VM_GATEWAY_STAND_IN}/32`,
    action: SMOLVM_EGRESS_ACTION.REDIRECT,
  },
  ...[
    "127.0.0.0/8",
    "::1/128",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "fc00::/7",
    "169.254.0.0/16",
    "fe80::/10",
    "100.64.0.0/10",
    "224.0.0.0/4",
    "ff00::/8",
    "255.255.255.255/32",
  ].map((cidr) => ({ cidr, action: SMOLVM_EGRESS_ACTION.DENY })),
  { action: SMOLVM_EGRESS_ACTION.ALLOW },
];

interface FakeMachine {
  readonly name: string;
  readonly state: string | undefined;
  readonly runtime?: { readonly pid: number; readonly startTime: number };
  readonly egressRules?: unknown;
}

const FAKE_VMM_PID = 4242;

type FakeSmolvmAnswer =
  | FakeMachine
  | { readonly error: string; readonly code: string }
  | { readonly deleted: string }
  | { readonly exitCode: number; readonly stdout: string; readonly stderr: string }
  | {
      readonly execId: string;
      readonly done: boolean;
      readonly exitCode: number | null;
      readonly next: number;
      readonly output: readonly FakeChunk[];
    }
  | { readonly stdinApplied: number }
  | { readonly boot_id: string; readonly host_memory_available_mb?: number }
  | { readonly machines: readonly { readonly name: string; readonly state: string }[] }
  | { readonly path: string; readonly size: number }
  | {
      readonly execs: readonly { readonly execId: string; readonly state: string }[];
    };

const ExecAskSchema = Schema.Struct({
  command: Schema.Array(Schema.String),
  execId: Schema.optionalKey(Schema.String),
});

const decodeExecAsk = Schema.decodeUnknownSync(ExecAskSchema);

const decodeExecAskText = Schema.decodeUnknownSync(Schema.fromJsonString(ExecAskSchema));

const decodeFrameText = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ seq: Schema.Int, data: Schema.String })),
);

const bodyOf = (request: IncomingMessage) =>
  new Promise<unknown>((resolve) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const bytes = Buffer.concat(chunks);

      if (request.headers["content-type"] === "application/octet-stream") return resolve(bytes);
      const text = bytes.toString("utf8");
      resolve(text === "" ? undefined : JSON.parse(text));
    });
  });

interface FakeSmolvmOptions {
  readonly drainHeld?: () => void;
  readonly drained?: () => void;
  readonly createAnswerLost?: boolean;
  readonly createRefused?: boolean;
  readonly createHeld?: (made: () => void) => void;
  readonly deleteRefused?: () => boolean;
  readonly deleted?: () => void;
  readonly deleteHeld?: (release: () => void) => void;
  readonly stdinReplyLostAt?: number;
  readonly stdinUntaken?: string;
  readonly readsFailed?: number;
  readonly startedOnResume?: string;
  readonly execDeletesFailed?: boolean;
  readonly resumesHeld?: number;
  readonly pausesFailed?: boolean;
  readonly goneOn?: "start" | "resume" | "pause" | "stop";
  readonly hostMemoryAvailableMb?: number;
  readonly capacityHeld?: () => void;
}

const chunkOf = (
  output: readonly FakeChunk[],
  stream: FakeChunk["stream"],
  text: string,
): FakeChunk => {
  const last = output.at(-1);
  const offset = last === undefined ? 0 : last.offset + Buffer.from(last.data, "base64").length;

  return { stream, offset, data: Buffer.from(text).toString("base64") };
};

const startedSession = (command: readonly string[]): FakeSession => {
  const session: FakeSession = {
    output: [],
    stdin: "",
    stdinApplied: 0,
    exitCode: undefined,
    moved: [],
  };

  if (command.join(" ") !== ENDING_COMMAND.join(" ")) return session;
  session.output.push(chunkOf(session.output, SMOLVM_STREAM.STDOUT, "out\n"));
  session.output.push(chunkOf(session.output, SMOLVM_STREAM.STDERR, "boom\n"));
  session.exitCode = 7;

  return session;
};

const execAnswer = (command: readonly string[]): FakeSmolvmAnswer => {
  if (command[0] === "git") return { exitCode: 3, stdout: "said\n", stderr: "failed\n" };

  if (command[2]?.includes("id -u") === true && command[4] === UNKNOWN_OWNER) {
    return { exitCode: 1, stdout: "", stderr: "no such user\n" };
  }

  if (command[2]?.includes("id -u") === true) {
    return { exitCode: 0, stdout: `${AGENT_UID}\n${AGENT_GID}\n`, stderr: "" };
  }

  return { exitCode: 0, stdout: `${DEFAULT_GROUP}\n`, stderr: "" };
};

const sessionAnswer = (
  vm: FakeVm,
  method: string,
  rest: readonly string[],
  query: URLSearchParams,
  body: string,
  untaken?: string,
): readonly [number, FakeSmolvmAnswer] => {
  const [execId, sub] = rest;

  if (execId === undefined && method === "POST") {
    const ask = decodeExecAskText(body);
    const id = ask.execId ?? "generated";
    const standing = vm.sessions.has(id);

    if (!standing) vm.sessions.set(id, startedSession(ask.command));

    return [standing ? 200 : 201, { stdinApplied: 0 }];
  }

  const session = execId === undefined ? undefined : vm.sessions.get(execId);

  if (session === undefined || execId === undefined) {
    return [404, { error: "no such exec", code: "NOT_FOUND" }];
  }

  if (sub === "stdin") {
    const frame = decodeFrameText(body);

    if (Buffer.from(frame.data, "base64").toString("utf8") === untaken) {
      return [
        503,
        { error: "the command did not take its input within 30 s", code: "UNAVAILABLE" },
      ];
    }

    if (frame.seq > session.stdinApplied + 1) {
      return [409, { error: "a stdin frame is missing before this one", code: "CONFLICT" }];
    }

    if (frame.seq === session.stdinApplied + 1) {
      session.stdin += Buffer.from(frame.data, "base64").toString("utf8");
      session.stdinApplied = frame.seq;
    }

    return [200, { stdinApplied: session.stdinApplied }];
  }

  if (method === "DELETE") {
    vm.sessions.delete(execId);

    for (const wake of session.moved.splice(0)) wake();

    return [204, { stdinApplied: session.stdinApplied }];
  }

  const after = Number(query.get("after") ?? "0");
  const output = session.output.filter((chunk) => chunk.offset >= after);
  const last = session.output.at(-1);
  const end = last === undefined ? 0 : last.offset + Buffer.from(last.data, "base64").length;

  return [
    200,
    {
      execId,
      done: session.exitCode !== undefined,
      exitCode: session.exitCode ?? null,
      next: end,
      output,
    },
  ];
};

const egressOf = (vm: FakeVm, name: string) => {
  const rules = vm.rules.get(name) ?? HOST_VM_RULES;

  return Arr.isArray(rules) && rules.length === 0 ? {} : { egressRules: rules };
};

const machineOf = (vm: FakeVm, name: string): FakeMachine => {
  const state = vm.machines.get(name);

  return state === SMOLVM_MACHINE_STATE.RUNNING
    ? {
        name,
        state,
        runtime: { pid: FAKE_VMM_PID, startTime: vm.boots.get(name) ?? 0 },
        ...egressOf(vm, name),
      }
    : { name, state, ...egressOf(vm, name) };
};

const booted = (vm: FakeVm, name: string) => {
  vm.machines.set(name, SMOLVM_MACHINE_STATE.RUNNING);
  vm.boots.set(name, (vm.boots.get(name) ?? 0) + 1);
};

const CONFLICT = { error: "the machine is paused", code: "CONFLICT" } as const;

const lifecycleRefusal = (
  vm: FakeVm,
  name: string,
  action: string,
): FakeSmolvmAnswer | undefined => {
  const state = vm.machines.get(name);
  const paused = state === SMOLVM_MACHINE_STATE.PAUSED;

  if (action === "start" && paused) return CONFLICT;

  if (action === "stop" && paused && !vm.pauseLost.has(name)) return CONFLICT;

  if (action === "resume" && (vm.pauseLost.has(name) || state === SMOLVM_MACHINE_STATE.STOPPED))
    return CONFLICT;

  return undefined;
};

const lifecycleMoved = (vm: FakeVm, name: string, action: string) => {
  const state = vm.machines.get(name);

  if (action === "start") booted(vm, name);

  if (action === "stop") {
    vm.machines.set(name, SMOLVM_MACHINE_STATE.STOPPED);
    vm.pauseLost.delete(name);
  }

  const pauseStands =
    state === SMOLVM_MACHINE_STATE.PAUSED || state === SMOLVM_MACHINE_STATE.PAUSING;

  if (action === "pause" && (state === SMOLVM_MACHINE_STATE.RUNNING || pauseStands)) {
    vm.machines.set(name, SMOLVM_MACHINE_STATE.PAUSED);
  }

  if (action === "resume" && pauseStands) booted(vm, name);
};

const fakeSmolvm = (socket: string, vm: FakeVm, options: FakeSmolvmOptions = {}) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly calls: SmolvmCall[]; readonly server: Server }>((resume) => {
      const calls: SmolvmCall[] = [];
      const reserved = new Set<string>();
      let stdinLostAt = options.stdinReplyLostAt;
      let readsFailing = options.readsFailed ?? 0;
      let resumesHeld = options.resumesHeld ?? 0;

      const server = createServer(async (request, response) => {
        const url = new URL(request.url ?? "/", "http://smolvm");
        const body = await bodyOf(request);
        const method = request.method ?? "";
        const { machines } = vm;
        calls.push({
          method,
          path: url.pathname,
          query: Object.fromEntries(url.searchParams),
          body,
        });

        const [name, action, ...rest] = url.pathname.slice(MACHINES.length + 1).split("/");

        const answer = (status: number, value: FakeSmolvmAnswer) => {
          response.writeHead(status, { "content-type": "application/json" });
          response.end(JSON.stringify(value));
        };

        const missing = () => answer(404, { error: "machine not found", code: "NOT_FOUND" });

        if (
          url.pathname === "/capacity" &&
          method === "GET" &&
          options.capacityHeld !== undefined
        ) {
          return options.capacityHeld();
        }

        if (url.pathname === "/capacity" && method === "GET") {
          return answer(200, {
            boot_id: "boot",
            ...(options.hostMemoryAvailableMb === undefined
              ? undefined
              : { host_memory_available_mb: options.hostMemoryAvailableMb }),
          });
        }

        if (url.pathname === "/drain" && method === "POST" && options.drainHeld !== undefined) {
          return options.drainHeld();
        }

        if (url.pathname === "/drain" && method === "POST") {
          for (const [machine, state] of machines) {
            if (state === SMOLVM_MACHINE_STATE.RUNNING) {
              machines.set(machine, SMOLVM_MACHINE_STATE.STOPPED);
            }
          }

          options.drained?.();
          response.writeHead(200);

          return response.end();
        }

        if (url.pathname === MACHINES && method === "GET") {
          return answer(200, {
            machines: [...machines].map(([listed, state]) => ({ name: listed, state })),
          });
        }

        if (url.pathname === MACHINES && method === "POST") {
          const { name: made, egressRules } = decodeMade(body);

          if (machines.has(made) || reserved.has(made)) {
            return answer(409, { error: `machine '${made}' already exists`, code: "CONFLICT" });
          }

          if (options.createRefused === true) {
            return answer(400, {
              error: "no cache disk directory is configured",
              code: "BAD_REQUEST",
            });
          }

          const registered = () => {
            reserved.delete(made);
            machines.set(made, SMOLVM_MACHINE_STATE.CREATED);
            vm.rules.set(made, egressRules);

            if (!response.destroyed) {
              answer(200, { name: made, state: SMOLVM_MACHINE_STATE.CREATED });
            }
          };

          if (options.createHeld !== undefined) {
            reserved.add(made);

            if (options.createAnswerLost === true) response.destroy();

            return options.createHeld(registered);
          }

          machines.set(made, SMOLVM_MACHINE_STATE.CREATED);
          vm.rules.set(made, egressRules);

          if (options.createAnswerLost === true) return response.destroy();

          return answer(200, { name: made, state: SMOLVM_MACHINE_STATE.CREATED });
        }

        if (name === undefined) return missing();
        const decoded = decodeURIComponent(name);
        const state = machines.get(decoded);

        if (state === undefined) return missing();

        if (action === undefined && method === "DELETE" && options.deleteRefused?.() === true) {
          return answer(500, { error: "the machine is busy", code: "INTERNAL" });
        }

        if (action === undefined && method === "DELETE") {
          const release = () => {
            machines.delete(decoded);
            options.deleted?.();
            answer(200, { deleted: decoded });
          };

          return options.deleteHeld === undefined ? release() : options.deleteHeld(release);
        }

        if (action === undefined) return answer(200, machineOf(vm, decoded));

        if (action === "resume" && resumesHeld > 0) {
          resumesHeld -= 1;

          return answer(409, { error: "machine is busy with another operation", code: "CONFLICT" });
        }

        if (action !== undefined && action === options.goneOn) {
          machines.delete(decoded);

          return missing();
        }

        if (action === "pause" && options.pausesFailed === true) {
          return answer(500, { error: "pause capture failed", code: "INTERNAL" });
        }

        const refusal = lifecycleRefusal(vm, decoded, action);

        if (refusal !== undefined) return answer(409, refusal);

        lifecycleMoved(vm, decoded, action);

        if (
          action === "resume" &&
          state === SMOLVM_MACHINE_STATE.PAUSED &&
          options.startedOnResume !== undefined
        ) {
          vm.sessions.set(options.startedOnResume, startedSession(["node", "runner.js"]));
        }

        if (action === "execs" && method === "GET" && rest.length === 0) {
          return answer(200, {
            execs: [...vm.sessions].map(([execId, session]) => ({
              execId,
              state: session.exitCode === undefined ? "running" : "exited",
            })),
          });
        }

        if (action === "exec") return answer(200, execAnswer(decodeExecAsk(body).command));

        if (action === "execs" && method === "GET" && rest.length === 1 && readsFailing > 0) {
          readsFailing -= 1;

          return answer(500, { error: "busy", code: "INTERNAL" });
        }

        const held = rest[0] === undefined ? undefined : vm.sessions.get(rest[0]);

        if (
          action === "execs" &&
          method === "GET" &&
          held !== undefined &&
          held.exitCode === undefined &&
          rest.length === 1
        ) {
          await new Promise<void>((resolve) => {
            held.moved.push(resolve);
            request.on("close", resolve);
          });
        }

        if (action === "execs" && method === "DELETE" && options.execDeletesFailed === true) {
          return answer(500, { error: "busy", code: "INTERNAL" });
        }

        if (action === "execs") {
          const [status, value] = sessionAnswer(
            vm,
            method,
            rest,
            url.searchParams,
            JSON.stringify(body),
            options.stdinUntaken,
          );

          const framed = rest[1] === "stdin" ? decodeFrameText(JSON.stringify(body)).seq : 0;

          if (framed > 0 && framed === stdinLostAt) {
            stdinLostAt = undefined;

            return response.destroy();
          }

          return status === 204 ? response.writeHead(204).end() : answer(status, value);
        }

        if (action === "files") {
          return answer(200, { path: `/${rest.join("/")}`, size: Buffer.byteLength(String(body)) });
        }

        return answer(200, machineOf(vm, decoded));
      });

      server.listen(socket, () => resume(Effect.succeed({ calls, server })));
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
        server.closeAllConnections();
      }),
  );

interface Asked {
  readonly kind: SandboxRequestKind;
  readonly args?: ClaimedSandboxRequest["args"];
}

interface HostCapacity {
  readonly cpus: number;
  readonly memoryMib: number;
}

const ROOMY_MAC: HostCapacity = { cpus: 16, memoryMib: 65536 };

interface AnsweringOptions extends FakeSmolvmOptions {
  readonly heard?: string[];
  readonly capacity?: HostCapacity;
  readonly machines?: string;
  readonly diskFreeBytes?: DiskFreeBytes;
}

const answeringAll = (
  vm: FakeVm,
  asked: readonly Asked[],
  standing?: FakeMachineState,
  options: AnsweringOptions = {},
) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const socket = path.join(folder, "s.sock");
    const smolvm = yield* fakeSmolvm(socket, vm, options);
    const answered = yield* Deferred.make<readonly SandboxOutcome[]>();
    const opened = yield* Deferred.make<void>();
    const outcomes: SandboxOutcome[] = [];
    let turn = opened;

    const idOf = (index: number) => `${REQUEST_ID.slice(0, -2)}${String(index).padStart(2, "0")}`;

    const waiting = () => {
      const index = outcomes.length;
      const next = asked[index];

      return next === undefined ? [] : [{ id: idOf(index), sandboxName: SANDBOX, kind: next.kind }];
    };

    const client = {
      sandboxRequests: () => Effect.suspend(() => Effect.map(Deferred.await(turn), waiting)),
      claimSandboxRequest: () => {
        const index = outcomes.length;
        const next = asked[index];
        turn = Deferred.makeUnsafe<void>();

        return Effect.succeed(
          next === undefined
            ? undefined
            : { id: idOf(index), sandboxName: SANDBOX, kind: next.kind, args: next.args ?? {} },
        );
      },
      answerSandboxRequest: (_deviceId: string, _id: string, outcome: SandboxOutcome) =>
        Effect.suspend(() => {
          outcomes.push(outcome);

          return outcomes.length === asked.length
            ? Effect.as(Deferred.succeed(answered, outcomes), true)
            : Effect.as(Deferred.succeed(turn, undefined), true);
        }),
    };

    const composer = yield* composeSandboxRequests({
      deviceId: DEVICE_ID,
      client,
      socket,
      decider: ENV_KEPT_DECIDER,
      seeds: folder,
      machines: options.machines,
      diskFreeBytes: options.diskFreeBytes,
      arch: DEVICE_ARCH.ARM64,
      capacity: options.capacity ?? ROOMY_MAC,
      serve: Stream.make({ state: SMOLVM_SERVE_STATE.ANSWERING, restarted: false }),
      switchedOn: Stream.make(true),
    });

    yield* composer.lifetime;
    const startCalls = smolvm.calls.length;

    if (standing !== undefined) vm.machines.set(SANDBOX, standing);
    yield* Deferred.succeed(opened, undefined);
    const all = yield* Deferred.await(answered);

    return { outcomes: all, calls: smolvm.calls.slice(startCalls) };
  }).pipe(
    Effect.scoped,
    Effect.provide(
      Layer.mergeAll(
        NodeFileSystem.layer,
        reporterLayer((message, attributes) => {
          options.heard?.push(JSON.stringify({ message, attributes }));
        }),
        Logger.layer([
          Logger.make(({ message }) => {
            options.heard?.push(JSON.stringify(message));
          }),
        ]),
        recordingHttpClient(() => jsonResponse({}, 500)).layer,
      ),
    ),
  );

const fakeVm = (machines = new Map<string, FakeMachineState>()): FakeVm => ({
  machines,
  sessions: new Map(),
  boots: new Map(),
  pauseLost: new Set(),
  rules: new Map(),
});

const answering = (
  machines: Map<string, FakeMachineState>,
  kind: SandboxRequestKind,
  args: ClaimedSandboxRequest["args"] = {},
  standing?: FakeMachineState,
) =>
  Effect.map(answeringAll(fakeVm(machines), [{ kind, args }], standing), ({ outcomes, calls }) => ({
    outcome: outcomes[0],
    calls,
  }));

interface Queued {
  readonly id: string;
  readonly kind: SandboxRequestKind;
  readonly args: ClaimedSandboxRequest["args"];
}

interface HostingOptions extends FakeSmolvmOptions {
  readonly unsavedAnswers?: number;
  readonly standing?: FakeMachineState;
  readonly restarted?: boolean;
  readonly serve?: Stream.Stream<HostVmsServe>;
  readonly machines?: ReadonlyArray<readonly [string, FakeMachineState]>;
  readonly reporting?: {
    readonly client: Pick<HostedDeviceAgentClient, "reportSandboxes">;
    readonly unknownFile: string;
  };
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
    const vm = fakeVm(new Map<string, FakeMachineState>(options.machines));

    if (options.standing !== undefined) vm.machines.set(SANDBOX, options.standing);
    const smolvm = yield* fakeSmolvm(socket, vm, options);
    const settled = yield* Deferred.make<void>();
    const firstAnswer = yield* Deferred.make<void>();
    const events: string[] = [];
    const outcomes: SandboxOutcome[] = [];
    const queue = [...queued];
    const listed = new Set<string>();
    const saved = new Set<string>();
    let unsaved = options.unsavedAnswers ?? 0;
    let grown = Deferred.makeUnsafe<void>();
    const answers = new Map<string, Deferred.Deferred<void>>();
    const outcomesById = new Map<string, SandboxOutcome>();
    const byId = (id: string) => queue.find((request) => request.id === id);

    const unlisted = (): Effect.Effect<readonly WaitingSandboxRequest[]> =>
      Effect.suspend(() => {
        const fresh = queue.filter(({ id }) => !listed.has(id));

        if (fresh.length === 0) return Effect.andThen(Deferred.await(grown), unlisted);

        for (const { id } of fresh) listed.add(id);

        return Effect.succeed(fresh.map(({ id, kind }) => ({ id, kind, sandboxName: SANDBOX })));
      });

    const more = (...requests: readonly Queued[]) =>
      Effect.suspend(() => {
        queue.push(...requests);
        const was = grown;
        grown = Deferred.makeUnsafe<void>();

        return Deferred.succeed(was, undefined);
      });

    const answerOf = (key: string) => {
      const standing = answers.get(key) ?? Deferred.makeUnsafe<void>();
      answers.set(key, standing);

      return standing;
    };

    const client = {
      sandboxRequests: unlisted,
      claimSandboxRequest: (_deviceId: string, id: string) =>
        Effect.sync(() => {
          const request = byId(id);

          if (request === undefined) return undefined;
          events.push(`claim ${request.kind}`);

          return { ...request, sandboxName: SANDBOX };
        }),
      answerSandboxRequest: (_deviceId: string, id: string, outcome: SandboxOutcome) =>
        Effect.gen(function* () {
          outcomesById.set(id, outcome);
          const kind = byId(id)?.kind;
          events.push(`answer ${kind}`);
          outcomes.push(outcome);
          yield* Deferred.succeed(firstAnswer, undefined);

          if (kind !== undefined) yield* Deferred.succeed(answerOf(kind), undefined);
          yield* Deferred.succeed(answerOf(id), undefined);
          const kept = unsaved === 0;
          unsaved = Math.max(0, unsaved - 1);

          if (kept) saved.add(id);

          if (saved.size === queue.length) yield* Deferred.succeed(settled, undefined);

          return kept;
        }),
    };

    const composer = yield* composeSandboxRequests({
      deviceId: DEVICE_ID,
      client,
      socket,
      decider: ENV_KEPT_DECIDER,
      seeds: folder,
      arch: DEVICE_ARCH.ARM64,
      capacity: ROOMY_MAC,
      serve:
        options.serve ??
        Stream.make({ state: SMOLVM_SERVE_STATE.ANSWERING, restarted: options.restarted ?? true }),
      switchedOn: Stream.make(true),
      reporting: options.reporting,
    });

    yield* Effect.forkScoped(composer.lifetime);

    return {
      events,
      outcomes,
      vm,
      machines: vm.machines,
      calls: smolvm.calls,
      settled,
      firstAnswer,
      answerOf,
      more,
      outcomesById,
    };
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
      const machines = new Map<string, FakeMachineState>();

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

      expect(outcome).toEqual(
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64, session: "1" }),
      );
      expect(machines.get(SANDBOX)).toBe("running");

      expect(touched(calls)).toEqual([
        "GET /capacity",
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
        egressRules: HOST_VM_RULES,
        storageGb: 50,
        overlayGb: 10,
        diskVolumes: ["/var/lib/docker"],
        guestSubnet: "203.0.113.0/30",
      });

      const execs = calls.filter((call) => call.path.endsWith("/exec"));
      expect(execs.map((call) => call.body)).toEqual([
        expect.objectContaining({ timeoutSeconds: expect.any(Number) }),
        expect.objectContaining({ timeoutSeconds: expect.any(Number) }),
      ]);

      const [, made] = execs;
      expect(made?.body).toMatchObject({
        user: "root",
        command: expect.arrayContaining(["agent", DEFAULT_GROUP, "/home/agent/.codex"]),
      });
    }),
  );

  it.effect.each([
    {
      name: "to the Mac's CPUs and half its memory",
      options: { capacity: { cpus: 2, memoryMib: 6144 } },
      fitted: { cpus: 2, memoryMb: 3072 },
    },
    {
      name: "to the memory smolvm reports free when that is less",
      options: { hostMemoryAvailableMb: 1536 },
      fitted: { cpus: 4, memoryMb: 1536 },
    },
  ])("fits a VM asked for more than the host holds $name", ({ options, fitted }) =>
    Effect.gen(function* () {
      const { calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.CREATE,
            args: { ...CREATE_ARGS, vcpus: 4, memoryMib: 8192 },
          },
        ],
        undefined,
        options,
      );

      expect(
        calls.find((call) => call.path === MACHINES && call.method === "POST")?.body,
      ).toMatchObject(fitted);
    }),
  );

  it.effect.each([
    {
      name: "starts a stopped VM",
      kind: SANDBOX_REQUEST_KIND.START,
      before: "stopped",
      after: "running",
      answer: { kind: SANDBOX_REQUEST_KIND.START, session: "1" },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/start`],
    },
    {
      name: "resumes a paused VM it is asked to start, never starting it",
      kind: SANDBOX_REQUEST_KIND.START,
      before: "paused",
      after: "running",
      answer: { kind: SANDBOX_REQUEST_KIND.START, session: "1" },
      sent: [
        `GET ${MACHINES}/${SANDBOX}`,
        `GET ${MACHINES}/${SANDBOX}/execs`,
        `POST ${MACHINES}/${SANDBOX}/resume`,
      ],
    },
    {
      name: "pauses a running VM, keeping its memory",
      kind: SANDBOX_REQUEST_KIND.PAUSE,
      before: "running",
      after: "paused",
      answer: { kind: SANDBOX_REQUEST_KIND.PAUSE },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/pause`],
    },
    {
      name: "waits out a pause still in flight, answering it only once smolvm has paused the VM",
      kind: SANDBOX_REQUEST_KIND.PAUSE,
      before: "pausing",
      after: "paused",
      answer: { kind: SANDBOX_REQUEST_KIND.PAUSE },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/pause`],
    },
    {
      name: "resumes a VM still pausing that it is asked to start, never starting it",
      kind: SANDBOX_REQUEST_KIND.START,
      before: "pausing",
      after: "running",
      answer: { kind: SANDBOX_REQUEST_KIND.START, session: "1" },
      sent: [
        `GET ${MACHINES}/${SANDBOX}`,
        `GET ${MACHINES}/${SANDBOX}/execs`,
        `POST ${MACHINES}/${SANDBOX}/resume`,
      ],
    },
    {
      name: "leaves a paused VM paused when asked to stop it",
      kind: SANDBOX_REQUEST_KIND.STOP,
      before: "paused",
      after: "paused",
      answer: { kind: SANDBOX_REQUEST_KIND.STOP },
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "reads a paused VM",
      kind: SANDBOX_REQUEST_KIND.GET,
      before: "paused",
      after: "paused",
      answer: {
        kind: SANDBOX_REQUEST_KIND.GET,
        state: SANDBOX_VM_STATE.PAUSED,
        arch: DEVICE_ARCH.ARM64,
      },
      sent: [`GET ${MACHINES}/${SANDBOX}`],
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
      const machines = new Map<string, FakeMachineState>();
      const { outcome, calls } = yield* answering(machines, kind, {}, before);

      expect(outcome).toEqual(done(answer));
      expect(touched(calls)).toEqual(sent);
      expect(machines.get(SANDBOX)).toBe(after);

      expect(
        calls.filter((call) => /\/(start|resume)$/u.test(call.path)).map((call) => call.body),
      ).toEqual(
        sent
          .filter((each) => /\/(start|resume)$/u.test(each))
          .map(() => ({ egressInterceptor: { ...SMOLVM_INTERCEPTOR, mediated: true } })),
      );
    }),
  );

  it.effect.each([
    { kind: SANDBOX_REQUEST_KIND.START, standing: SMOLVM_MACHINE_STATE.STOPPED },
    { kind: SANDBOX_REQUEST_KIND.RESUME, standing: SMOLVM_MACHINE_STATE.PAUSED },
  ] as const)(
    "refuses to wake a VM made before the local-network rules, keeping it ($kind)",
    ({ kind, standing }) =>
      Effect.gen(function* () {
        const vm = fakeVm();
        vm.rules.set(SANDBOX, []);

        const { outcomes, calls } = yield* answeringAll(vm, [{ kind, args: {} }], standing);

        expect(outcomes).toEqual([
          {
            outcome: SANDBOX_OUTCOME.FAILED,
            code: SANDBOX_FAILURE_CODE.EGRESS_UNRULED,
            reason: "this VM was made before the local-network rules; delete it and send again",
          },
        ]);
        expect(touched(calls)).toEqual([`GET ${MACHINES}/${SANDBOX}`]);
        expect(vm.machines.get(SANDBOX)).toBe(standing);
      }),
  );

  it.effect.each([
    { kind: SANDBOX_REQUEST_KIND.START, standing: SMOLVM_MACHINE_STATE.STOPPED },
    { kind: SANDBOX_REQUEST_KIND.RESUME, standing: SMOLVM_MACHINE_STATE.PAUSED },
  ] as const)(
    "wakes a VM made before the gateway rule on its deny rules alone, binding no interceptor ($kind)",
    ({ kind, standing }) =>
      Effect.gen(function* () {
        const vm = fakeVm();
        vm.rules.set(
          SANDBOX,
          HOST_VM_RULES.filter((rule) => rule.action === SMOLVM_EGRESS_ACTION.DENY),
        );

        const { outcomes, calls } = yield* answeringAll(vm, [{ kind, args: {} }], standing);

        expect(outcomes.map((each) => each.outcome)).toEqual([SANDBOX_OUTCOME.DONE]);
        expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.RUNNING);
        expect(
          calls.filter((call) => /\/(start|resume)$/u.test(call.path)).map((call) => call.body),
        ).toEqual([undefined]);
      }),
  );

  it.effect("stops a running VM made before the local-network rules when read, keeping it", () =>
    Effect.gen(function* () {
      const vm = fakeVm();
      vm.rules.set(SANDBOX, []);

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.GET, args: {} }],
        SMOLVM_MACHINE_STATE.RUNNING,
      );

      expect(outcomes).toEqual([
        done({
          kind: SANDBOX_REQUEST_KIND.GET,
          state: SANDBOX_VM_STATE.STOPPED,
          arch: DEVICE_ARCH.ARM64,
        }),
      ]);
      expect(touched(calls)).toEqual([
        `GET ${MACHINES}/${SANDBOX}`,
        `POST ${MACHINES}/${SANDBOX}/stop`,
        `GET ${MACHINES}/${SANDBOX}`,
      ]);
      expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.STOPPED);
    }),
  );

  it.effect("answers a create from a seed this Mac does not hold as missing, making no VM", () =>
    Effect.gen(function* () {
      const machines = new Map<string, FakeMachineState>();

      const { outcome } = yield* answering(machines, SANDBOX_REQUEST_KIND.CREATE, {
        image: DIGEST,
        vcpus: 4,
        memoryMib: 8192,
        user: "agent",
        homeFolders: [],
        tags: {},
        branchable: false,
        seed: { base: "ws-acme-g3.qcow2", mountPath: "/seed" },
      });

      expect(outcome).toEqual({ outcome: SANDBOX_OUTCOME.MISSING });
      expect(machines.size).toBe(0);
    }),
  );

  it.effect(
    "answers a seeded create smolvm refuses as missing, so the agent boots from its image",
    () =>
      Effect.gen(function* () {
        const vm = fakeVm();

        const { outcomes } = yield* answeringAll(
          vm,
          [
            {
              kind: SANDBOX_REQUEST_KIND.CREATE,
              args: {
                image: DIGEST,
                vcpus: 4,
                memoryMib: 8192,
                user: "agent",
                homeFolders: [],
                tags: {},
                branchable: false,
                seed: { base: SANDBOX_SEED.EMPTY_BASE, mountPath: "/seed" },
              },
            },
          ],
          undefined,
          { createRefused: true },
        );

        expect(outcomes).toEqual([{ outcome: SANDBOX_OUTCOME.MISSING }]);
        expect(vm.machines.size).toBe(0);
      }),
  );

  it.effect("answers a create from a source VM as unsupported", () =>
    Effect.gen(function* () {
      const machines = new Map<string, FakeMachineState>();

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
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64, session: "1" }),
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
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64, session: "1" }),
      ]);
      expect(touched(host.calls).filter((call) => call.startsWith("DELETE"))).toHaveLength(1);
      expect(host.machines.get(SANDBOX)).toBe("running");
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("makes a VM at its ask when smolvm's capacity does not answer within seconds", () =>
    Effect.gen(function* () {
      const asked = Promise.withResolvers<void>();

      const host = yield* hosting(
        [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
        { capacityHeld: () => asked.resolve() },
      );

      yield* Effect.promise(() => asked.promise);
      yield* TestClock.adjust(Duration.seconds(10));
      yield* Deferred.await(host.settled);

      expect(host.outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.CREATE, arch: DEVICE_ARCH.ARM64, session: "1" }),
      ]);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect(
    "leaves a VM whose create began while its report was out, though the answer says deleted",
    () =>
      Effect.gen(function* () {
        const creating = Promise.withResolvers<void>();
        const orphanDeleted = Promise.withResolvers<void>();
        const folder = yield* temporaryDirectoryScoped();
        const reported: string[][] = [];

        const host = yield* hosting(
          [{ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS }],
          {
            restarted: false,
            machines: [
              [SANDBOX, SMOLVM_MACHINE_STATE.CREATED],
              ["agent-orphan", SMOLVM_MACHINE_STATE.STOPPED],
            ],
            capacityHeld: () => creating.resolve(),
            deleted: () => orphanDeleted.resolve(),
            reporting: {
              unknownFile: path.join(folder, "unknown-vms.json"),
              client: {
                reportSandboxes: (_deviceId, vms) =>
                  Effect.promise(async () => {
                    reported.push(vms.map((vm) => vm.name));
                    await creating.promise;

                    return vms.map((vm) => ({ name: vm.name, state: SANDBOX_VM_WANTED.DELETED }));
                  }),
              },
            },
          },
        );

        yield* Effect.promise(() => orphanDeleted.promise);

        expect(reported.flat()).toContain("agent-orphan");
        expect(touched(host.calls).filter((call) => call.startsWith("DELETE"))).toEqual([
          `DELETE ${MACHINES}/agent-orphan`,
        ]);
        expect(host.machines.has(SANDBOX)).toBe(true);
      }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect(
    "holds a request that arrives while its VM is deleted for the service until it is gone",
    () =>
      Effect.gen(function* () {
        const deleting = Promise.withResolvers<() => void>();
        const folder = yield* temporaryDirectoryScoped();

        const host = yield* hosting([], {
          restarted: false,
          machines: [[SANDBOX, SMOLVM_MACHINE_STATE.STOPPED]],
          deleteHeld: deleting.resolve,
          reporting: {
            unknownFile: path.join(folder, "unknown-vms.json"),
            client: {
              reportSandboxes: (_deviceId, vms) =>
                Effect.succeed(
                  vms.map((vm) => ({ name: vm.name, state: SANDBOX_VM_WANTED.DELETED })),
                ),
            },
          },
        });

        const release = yield* Effect.promise(() => deleting.promise);
        yield* host.more({ id: REQUEST_ID, kind: SANDBOX_REQUEST_KIND.GET, args: {} });
        yield* withClockMoving(Effect.sleep(Duration.seconds(10)));

        expect(host.events).toEqual([]);

        release();
        yield* withClockMoving(Deferred.await(host.settled));

        expect(host.outcomes).toEqual([
          done({ kind: SANDBOX_REQUEST_KIND.GET, state: SANDBOX_VM_STATE.MISSING }),
        ]);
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

  it.effect("writes a command's stdin while a wait on that command's exit stands", () =>
    Effect.gen(function* () {
      const host = yield* hosting(
        [
          {
            id: REQUEST_ID,
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["cat"], user: "agent", env: {} },
          },
        ],
        { standing: "running" },
      );

      yield* Deferred.await(host.firstAnswer);

      yield* host.more(
        {
          id: OTHER_REQUEST_ID,
          kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
          args: { commandId: COMMAND_ID, waitMs: 60_000 },
        },
        {
          id: THIRD_REQUEST_ID,
          kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
          args: {
            commandId: COMMAND_ID,
            writeId: WRITE_ID,
            data: Buffer.from("{}\n").toString("base64"),
          },
        },
      );

      yield* Deferred.await(host.answerOf(SANDBOX_REQUEST_KIND.WRITE_STDIN));

      expect(host.vm.sessions.get(COMMAND_ID)?.stdin).toBe("{}\n");
      expect(host.events).not.toContain(`answer ${SANDBOX_REQUEST_KIND.COMMAND_EXIT}`);
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("follows a command again once smolvm reads after the follow gave up", () =>
    Effect.gen(function* () {
      const host = yield* hosting(
        [
          {
            id: REQUEST_ID,
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ENDING_COMMAND, user: "agent", env: {} },
          },
          {
            id: OTHER_REQUEST_ID,
            kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
            args: { commandId: COMMAND_ID, waitMs: 86_400_000 },
          },
        ],
        { standing: "running", readsFailed: 61 },
      );

      yield* TestClock.adjust(Duration.seconds(1)).pipe(
        Effect.repeat({ while: () => !host.outcomesById.has(OTHER_REQUEST_ID) }),
      );

      expect(host.outcomesById.get(OTHER_REQUEST_ID)).toEqual({
        outcome: SANDBOX_OUTCOME.FAILED,
        code: SANDBOX_FAILURE_CODE.OUTPUT_UNFOLLOWED,
        reason: "the command's output stopped reading",
      });

      yield* host.more({
        id: THIRD_REQUEST_ID,
        kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
        args: { commandId: COMMAND_ID, waitMs: 5_000 },
      });

      yield* Deferred.await(host.answerOf(THIRD_REQUEST_ID));

      expect(host.outcomesById.get(THIRD_REQUEST_ID)).toEqual(
        done({ kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT, exitCode: 7 }),
      );
    }).pipe(Effect.scoped, Effect.provide(hostLayer)),
  );

  it.effect("runs a command to its end as the user it names", () =>
    Effect.gen(function* () {
      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.RUN,
            args: {
              command: ["git", "status"],
              user: "agent",
              env: { GIT_TERMINAL_PROMPT: "0" },
              cwd: "/vercel/sandbox",
              timeoutMs: 1_500,
            },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.RUN, exitCode: 3, stdout: "said\n", stderr: "failed\n" }),
      ]);

      expect(calls.map((call) => call.body)).toEqual([
        {
          command: ["git", "status"],
          autoStart: false,
          user: "agent",
          env: { GIT_TERMINAL_PROMPT: "0" },
          cwd: "/vercel/sandbox",
          timeoutSeconds: 2,
        },
      ]);
    }),
  );

  it.effect("puts a command's env only in smolvm's exec body, never a URL, report, or create", () =>
    Effect.gen(function* () {
      const marker = "vespin-env-marker-7c41";
      const env = { ANTHROPIC_API_KEY: marker };
      const heard: string[] = [];

      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          { kind: SANDBOX_REQUEST_KIND.CREATE, args: CREATE_ARGS },
          {
            kind: SANDBOX_REQUEST_KIND.RUN,
            args: { command: ["git", "status"], user: "agent", env, timeoutMs: 1_000 },
          },
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["node", "runner.js"], user: "agent", env },
          },
        ],
        undefined,
        { heard },
      );

      const carrying = calls.filter((call) => JSON.stringify(call).includes(marker));

      expect(carrying.map((call) => `${call.method} ${call.path}`)).toEqual([
        `POST ${MACHINES}/${SANDBOX}/exec`,
        `POST ${MACHINES}/${SANDBOX}/execs`,
      ]);
      expect(carrying.map((call) => call.body)).toEqual([
        expect.objectContaining({ env }),
        expect.objectContaining({ env }),
      ]);

      for (const call of carrying) {
        expect(JSON.stringify({ path: call.path, query: call.query })).not.toContain(marker);
        expect(JSON.stringify(call.body).split(marker)).toHaveLength(2);
      }

      expect(JSON.stringify(outcomes)).not.toContain(marker);
      expect(heard.join("\n")).not.toContain(marker);
    }),
  );

  it.effect("finds the session a retried start made rather than starting a second", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const start = {
        kind: SANDBOX_REQUEST_KIND.START_COMMAND,
        args: { commandId: COMMAND_ID, command: ["node", "runner.js"], user: "agent", env: {} },
      };

      const { outcomes, calls } = yield* answeringAll(vm, [start, start], "running");

      expect(outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.START_COMMAND }),
        done({ kind: SANDBOX_REQUEST_KIND.START_COMMAND }),
      ]);
      expect([...vm.sessions.keys()]).toEqual([COMMAND_ID]);

      expect(calls.filter((call) => call.method === "POST").map((call) => call.body)).toEqual([
        expect.objectContaining({
          execId: COMMAND_ID,
          interactive: true,
          tty: false,
          user: "agent",
        }),
        expect.objectContaining({
          execId: COMMAND_ID,
          interactive: true,
          tty: false,
          user: "agent",
        }),
      ]);
    }),
  );

  it.effect(
    "ends the runner left across a pause, so the runner launched after resume is the only one",
    () =>
      Effect.gen(function* () {
        const vm = fakeVm();

        const launched = (commandId: string) => ({
          kind: SANDBOX_REQUEST_KIND.START_COMMAND,
          args: { commandId, command: ["node", "runner.js"], user: "agent", env: {} },
        });

        const { outcomes, calls } = yield* answeringAll(
          vm,
          [
            { kind: SANDBOX_REQUEST_KIND.GET, args: {} },
            launched(COMMAND_ID),
            { kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} },
            { kind: SANDBOX_REQUEST_KIND.RESUME, args: {} },
            launched(RESUMED_COMMAND_ID),
          ],
          "running",
        );

        expect(outcomes).toEqual([
          done({
            kind: SANDBOX_REQUEST_KIND.GET,
            state: SANDBOX_VM_STATE.RUNNING,
            arch: DEVICE_ARCH.ARM64,
            session: "0",
          }),
          done({ kind: SANDBOX_REQUEST_KIND.START_COMMAND }),
          done({ kind: SANDBOX_REQUEST_KIND.PAUSE }),
          done({ kind: SANDBOX_REQUEST_KIND.RESUME, restarted: false, session: "1" }),
          done({ kind: SANDBOX_REQUEST_KIND.START_COMMAND }),
        ]);
        expect([...vm.sessions.keys()]).toEqual([RESUMED_COMMAND_ID]);
        expect(touched(calls)).not.toContain(`POST ${MACHINES}/${SANDBOX}/start`);
      }),
  );

  it.effect(
    "keeps a command started after the resume when it ends the runners left across a pause",
    () =>
      Effect.gen(function* () {
        const vm = fakeVm();

        yield* answeringAll(
          vm,
          [
            { kind: SANDBOX_REQUEST_KIND.GET, args: {} },
            {
              kind: SANDBOX_REQUEST_KIND.START_COMMAND,
              args: {
                commandId: COMMAND_ID,
                command: ["node", "runner.js"],
                user: "agent",
                env: {},
              },
            },
            { kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} },
            { kind: SANDBOX_REQUEST_KIND.RESUME, args: {} },
          ],
          SMOLVM_MACHINE_STATE.RUNNING,
          { startedOnResume: RESUMED_COMMAND_ID },
        );

        expect([...vm.sessions.keys()]).toEqual([RESUMED_COMMAND_ID]);
      }),
  );

  it.effect("starts a resumed VM afresh when the runners left across a pause can't be ended", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [
          { kind: SANDBOX_REQUEST_KIND.GET, args: {} },
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["node", "runner.js"], user: "agent", env: {} },
          },
          { kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} },
          { kind: SANDBOX_REQUEST_KIND.RESUME, args: {} },
        ],
        SMOLVM_MACHINE_STATE.RUNNING,
        { execDeletesFailed: true },
      );

      expect(outcomes.at(-1)).toEqual(
        done({ kind: SANDBOX_REQUEST_KIND.RESUME, restarted: true, session: "2" }),
      );
      expect(touched(calls).slice(-3)).toEqual([
        `DELETE ${MACHINES}/${SANDBOX}/execs/${COMMAND_ID}`,
        `POST ${MACHINES}/${SANDBOX}/stop`,
        `POST ${MACHINES}/${SANDBOX}/start`,
      ]);
      expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.RUNNING);
    }),
  );

  it.effect("starts a paused VM afresh when its memory image is lost, saying it restarted", () =>
    Effect.gen(function* () {
      const vm = fakeVm();
      vm.pauseLost.add(SANDBOX);

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.RESUME, args: {} }],
        "paused",
      );

      expect(outcomes).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.RESUME, restarted: true, session: "1" }),
      ]);
      expect(touched(calls)).toEqual([
        `GET ${MACHINES}/${SANDBOX}`,
        `GET ${MACHINES}/${SANDBOX}/execs`,
        `POST ${MACHINES}/${SANDBOX}/resume`,
        `POST ${MACHINES}/${SANDBOX}/stop`,
        `POST ${MACHINES}/${SANDBOX}/start`,
      ]);
      expect(vm.machines.get(SANDBOX)).toBe("running");
    }),
  );

  it.effect(
    "resumes a paused VM again after a conflict that kept its pause, never stopping it",
    () =>
      Effect.gen(function* () {
        const vm = fakeVm();
        let finished = false;

        const resuming = yield* Effect.forkChild(
          answeringAll(vm, [{ kind: SANDBOX_REQUEST_KIND.RESUME, args: {} }], "paused", {
            resumesHeld: 1,
          }).pipe(Effect.tap(() => Effect.sync(() => (finished = true)))),
        );

        yield* TestClock.adjust(Duration.seconds(1)).pipe(
          Effect.repeat({ while: () => !finished }),
        );
        const { outcomes, calls } = yield* Fiber.join(resuming);

        expect(outcomes).toEqual([
          done({ kind: SANDBOX_REQUEST_KIND.RESUME, restarted: false, session: "1" }),
        ]);
        expect(touched(calls)).toEqual([
          `GET ${MACHINES}/${SANDBOX}`,
          `GET ${MACHINES}/${SANDBOX}/execs`,
          `POST ${MACHINES}/${SANDBOX}/resume`,
          `POST ${MACHINES}/${SANDBOX}/stop`,
          `GET ${MACHINES}/${SANDBOX}`,
          `POST ${MACHINES}/${SANDBOX}/resume`,
        ]);
        expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.RUNNING);
      }),
  );

  it.effect.each([
    {
      name: "answers a wake of a VM smolvm no longer holds as missing",
      kind: SANDBOX_REQUEST_KIND.RESUME,
      before: undefined,
      options: {},
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "answers a wake of a VM deleted as it resumed as missing",
      kind: SANDBOX_REQUEST_KIND.RESUME,
      before: SMOLVM_MACHINE_STATE.PAUSED,
      options: { goneOn: "resume" },
      sent: [
        `GET ${MACHINES}/${SANDBOX}`,
        `GET ${MACHINES}/${SANDBOX}/execs`,
        `POST ${MACHINES}/${SANDBOX}/resume`,
      ],
    },
    {
      name: "answers a start of a VM deleted as it started as missing",
      kind: SANDBOX_REQUEST_KIND.START,
      before: SMOLVM_MACHINE_STATE.STOPPED,
      options: { goneOn: "start" },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/start`],
    },
    {
      name: "answers a pause of a VM smolvm no longer holds as missing",
      kind: SANDBOX_REQUEST_KIND.PAUSE,
      before: undefined,
      options: {},
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "answers a pause of a VM deleted as it paused as missing",
      kind: SANDBOX_REQUEST_KIND.PAUSE,
      before: SMOLVM_MACHINE_STATE.RUNNING,
      options: { goneOn: "pause" },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/pause`],
    },
    {
      name: "answers a stop of a VM smolvm no longer holds as missing",
      kind: SANDBOX_REQUEST_KIND.STOP,
      before: undefined,
      options: {},
      sent: [`GET ${MACHINES}/${SANDBOX}`],
    },
    {
      name: "answers a stop of a VM deleted as it stopped as missing",
      kind: SANDBOX_REQUEST_KIND.STOP,
      before: SMOLVM_MACHINE_STATE.RUNNING,
      options: { goneOn: "stop" },
      sent: [`GET ${MACHINES}/${SANDBOX}`, `POST ${MACHINES}/${SANDBOX}/stop`],
    },
  ] as const)("$name", ({ kind, before, options, sent }) =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const { outcomes, calls } = yield* answeringAll(vm, [{ kind, args: {} }], before, options);

      expect(outcomes).toEqual([{ outcome: SANDBOX_OUTCOME.MISSING }]);
      expect(touched(calls)).toEqual(sent);
      expect(vm.machines.has(SANDBOX)).toBe(false);
    }),
  );

  it.effect("stops a running VM whose pause failed, so it is put away all the same", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} }],
        SMOLVM_MACHINE_STATE.RUNNING,
        { pausesFailed: true },
      );

      expect(outcomes).toEqual([done({ kind: SANDBOX_REQUEST_KIND.PAUSE })]);
      expect(touched(calls)).toEqual([
        `GET ${MACHINES}/${SANDBOX}`,
        `POST ${MACHINES}/${SANDBOX}/pause`,
        `GET ${MACHINES}/${SANDBOX}`,
        `POST ${MACHINES}/${SANDBOX}/stop`,
      ]);
      expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.STOPPED);
    }),
  );

  it.effect("applies a resent stdin write once, and the next write after it", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const write = (writeId: string, line: string) => ({
        kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
        args: { commandId: COMMAND_ID, writeId, data: Buffer.from(line).toString("base64") },
      });

      const { outcomes } = yield* answeringAll(
        vm,
        [
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["cat"], user: "agent", env: {} },
          },
          write(WRITE_ID, "{}\n"),
          write(WRITE_ID, "{}\n"),
          write(NEXT_WRITE_ID, "[]\n"),
        ],
        "running",
      );

      expect(outcomes.slice(1)).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }),
        done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }),
        done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }),
      ]);
      expect(vm.sessions.get(COMMAND_ID)?.stdin).toBe("{}\n[]\n");
    }),
  );

  it.effect("sends a write whose reply was lost under its own number before the next", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const write = (writeId: string, line: string) => ({
        kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
        args: { commandId: COMMAND_ID, writeId, data: Buffer.from(line).toString("base64") },
      });

      const { outcomes } = yield* answeringAll(
        vm,
        [
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["cat"], user: "agent", env: {} },
          },
          write(WRITE_ID, "{}\n"),
          write(NEXT_WRITE_ID, "[]\n"),
          write(LAST_WRITE_ID, "1\n"),
        ],
        "running",
        { stdinReplyLostAt: 2 },
      );

      expect(outcomes[2]).toEqual({
        outcome: SANDBOX_OUTCOME.FAILED,
        code: SANDBOX_FAILURE_CODE.SMOLVM_UNANSWERED,
        reason: expect.any(String),
      });
      expect(outcomes[3]).toEqual(done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }));
      expect(vm.sessions.get(COMMAND_ID)?.stdin).toBe("{}\n[]\n1\n");
    }),
  );

  it.effect(
    "sends the next write in place of one smolvm refused, never the refused one again",
    () =>
      Effect.gen(function* () {
        const vm = fakeVm();

        const write = (writeId: string, line: string) => ({
          kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
          args: { commandId: COMMAND_ID, writeId, data: Buffer.from(line).toString("base64") },
        });

        const { outcomes } = yield* answeringAll(
          vm,
          [
            {
              kind: SANDBOX_REQUEST_KIND.START_COMMAND,
              args: { commandId: COMMAND_ID, command: ["cat"], user: "agent", env: {} },
            },
            write(WRITE_ID, "{}\n"),
            write(NEXT_WRITE_ID, "untaken\n"),
            write(LAST_WRITE_ID, "1\n"),
          ],
          "running",
          { stdinUntaken: "untaken\n" },
        );

        expect(outcomes[2]).toEqual({
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.SMOLVM_REFUSED,
          reason: expect.any(String),
        });
        expect(outcomes[3]).toEqual(done({ kind: SANDBOX_REQUEST_KIND.WRITE_STDIN }));
        expect(vm.sessions.get(COMMAND_ID)?.stdin).toBe("{}\n1\n");
      }),
  );

  it.effect("answers a detached command's exit code, then the tail of its stderr alone", () =>
    Effect.gen(function* () {
      const { outcomes } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ENDING_COMMAND, user: "agent", env: {} },
          },
          {
            kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT,
            args: { commandId: COMMAND_ID, waitMs: 5_000 },
          },
          { kind: SANDBOX_REQUEST_KIND.STDERR_TAIL, args: { commandId: COMMAND_ID, maxBytes: 3 } },
        ],
        "running",
      );

      expect(outcomes.slice(1)).toEqual([
        done({ kind: SANDBOX_REQUEST_KIND.COMMAND_EXIT, exitCode: 7 }),
        done({ kind: SANDBOX_REQUEST_KIND.STDERR_TAIL, stderr: "om\n" }),
      ]);
    }),
  );

  it.effect("fails a stderr tail of a command that does not run", () =>
    Effect.gen(function* () {
      const { outcomes } = yield* answeringAll(
        fakeVm(),
        [{ kind: SANDBOX_REQUEST_KIND.STDERR_TAIL, args: { commandId: COMMAND_ID, maxBytes: 3 } }],
        "running",
      );

      expect(outcomes).toEqual([
        {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.NO_COMMAND,
          reason: "no command by this id runs in this VM",
        },
      ]);
    }),
  );

  it.effect("kills a detached command", () =>
    Effect.gen(function* () {
      const vm = fakeVm();

      const { outcomes } = yield* answeringAll(
        vm,
        [
          {
            kind: SANDBOX_REQUEST_KIND.START_COMMAND,
            args: { commandId: COMMAND_ID, command: ["sleep", "infinity"], user: "agent", env: {} },
          },
          { kind: SANDBOX_REQUEST_KIND.KILL, args: { commandId: COMMAND_ID } },
        ],
        "running",
      );

      expect(outcomes[1]).toEqual(done({ kind: SANDBOX_REQUEST_KIND.KILL }));
      expect(vm.sessions.size).toBe(0);
    }),
  );

  it.effect("writes each file decompressed, with its mode, owned by the user it names", () =>
    Effect.gen(function* () {
      const token = "ghs_fixtureDaemonToken9b2e71c4";
      const heard: string[] = [];

      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
            args: {
              files: [
                {
                  path: "/opt/runner/runner.js",
                  contents: Buffer.from("run()").toString("base64"),
                  mode: 0o755,
                  owner: "agent",
                },
                {
                  path: "/opt/runner/package.json",
                  contents: zstdCompressSync(Buffer.from("{}")).toString("base64"),
                  encoding: SANDBOX_FILE_ENCODING.ZSTD,
                  mode: 0o644,
                  owner: "agent",
                },
                {
                  path: "/home/agent/.config/vespin/github-token",
                  contents: Buffer.from(token).toString("base64"),
                  mode: 0o600,
                  owner: "agent",
                },
              ],
            },
          },
        ],
        "running",
        { heard },
      );

      expect(outcomes).toEqual([done({ kind: SANDBOX_REQUEST_KIND.WRITE_FILES })]);

      expect(calls.filter((call) => call.path.endsWith("/exec")).map((call) => call.body)).toEqual([
        expect.objectContaining({ user: "root", timeoutSeconds: expect.any(Number) }),
      ]);

      expect(
        calls.flatMap((call) =>
          JSON.stringify({ ...call, body: String(call.body) }).includes(token) ? [call.path] : [],
        ),
      ).toEqual([`${MACHINES}/${SANDBOX}/files/home/agent/.config/vespin/github-token`]);
      expect(heard.filter((line) => line.includes(token))).toEqual([]);

      expect(
        calls
          .filter((call) => call.method === "PUT")
          .map((call) => ({ path: call.path, query: call.query, body: String(call.body) })),
      ).toEqual([
        {
          path: `${MACHINES}/${SANDBOX}/files/opt/runner/runner.js`,
          query: { mode: "0755", uid: String(AGENT_UID), gid: String(AGENT_GID) },
          body: "run()",
        },
        {
          path: `${MACHINES}/${SANDBOX}/files/opt/runner/package.json`,
          query: { mode: "0644", uid: String(AGENT_UID), gid: String(AGENT_GID) },
          body: "{}",
        },
        {
          path: `${MACHINES}/${SANDBOX}/files/home/agent/.config/vespin/github-token`,
          query: { mode: "0600", uid: String(AGENT_UID), gid: String(AGENT_GID) },
          body: token,
        },
      ]);
    }),
  );

  it.effect("writes none of a request's files when one's owner cannot be read", () =>
    Effect.gen(function* () {
      const file = (where: string, owner: string) => ({
        path: where,
        contents: Buffer.from("x").toString("base64"),
        mode: 0o644,
        owner,
      });

      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
            args: { files: [file("/opt/a.txt", "agent"), file("/opt/b.txt", UNKNOWN_OWNER)] },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([
        {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.OWNER_UNREAD,
          reason: expect.any(String),
        },
      ]);
      expect(calls.filter((call) => call.method === "PUT")).toEqual([]);
    }),
  );

  it.effect("refuses files whose path climbs out of its folder, writing none", () =>
    Effect.gen(function* () {
      const file = (where: string) => ({
        path: where,
        contents: Buffer.from("x").toString("base64"),
        mode: 0o644,
        owner: "agent",
      });

      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
            args: { files: [file("/opt/a.txt"), file("/opt/../../../other-vm/stop")] },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([
        {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.PATH_DOTTED,
          reason: expect.stringContaining(".."),
        },
      ]);
      expect(calls.filter((call) => call.method === "PUT")).toEqual([]);
    }),
  );

  it.effect("refuses files whose decoded total passes the request's budget, writing none", () =>
    Effect.gen(function* () {
      const half = zstdCompressSync(Buffer.alloc(33 * 1024 * 1024)).toString("base64");

      const file = (where: string) => ({
        path: where,
        contents: half,
        encoding: SANDBOX_FILE_ENCODING.ZSTD,
        mode: 0o644,
        owner: "agent",
      });

      const { outcomes, calls } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.WRITE_FILES,
            args: { files: [file("/opt/a.bin"), file("/opt/b.bin")] },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([
        {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.FILES_UNDECODED,
          reason: expect.stringContaining("64 MiB"),
        },
      ]);
      expect(calls.filter((call) => call.method === "PUT")).toEqual([]);
    }),
  );

  it.effect("stops instead of pausing when free disk space is too low for a checkpoint", () =>
    Effect.gen(function* () {
      const machines = yield* temporaryDirectoryScoped();
      const heard: string[] = [];
      const vm = fakeVm();

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} }],
        SMOLVM_MACHINE_STATE.RUNNING,
        {
          machines,
          diskFreeBytes: () => Effect.succeed(1024 ** 3),
          heard,
        },
      );

      expect(outcomes).toEqual([done({ kind: SANDBOX_REQUEST_KIND.PAUSE })]);
      expect(touched(calls)).not.toContain(`POST ${MACHINES}/${SANDBOX}/pause`);
      expect(touched(calls)).toContain(`POST ${MACHINES}/${SANDBOX}/stop`);
      expect(vm.machines.get(SANDBOX)).toBe(SMOLVM_MACHINE_STATE.STOPPED);
      expect(heard.some((line) => line.includes("free disk space is low"))).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("cleans up checkpoint scratch after a failed pause settles the VM", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const machines = yield* temporaryDirectoryScoped();
      const cache = path.join(machines, "Library", "Caches", "smolvm");
      const staging = path.join(cache, "checkpoint-staging-abc");
      const capture = path.join(cache, "vms", SANDBOX, "checkpoint-capture-123");
      const pauseDir = path.join(cache, "vms", `.${SANDBOX}.pause`);
      const tmpFile = path.join(pauseDir, "pause-1.smolcheckpoint.tmp");

      yield* fileSystem.makeDirectory(staging, { recursive: true });
      yield* fileSystem.makeDirectory(capture, { recursive: true });
      yield* fileSystem.makeDirectory(pauseDir, { recursive: true });
      yield* fileSystem.writeFileString(tmpFile, "partial");

      const vm = fakeVm();

      const { outcomes } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.PAUSE, args: {} }],
        SMOLVM_MACHINE_STATE.RUNNING,
        {
          machines,
          diskFreeBytes: () => Effect.succeed(100 * 1024 ** 3),
          pausesFailed: true,
        },
      );

      expect(outcomes).toEqual([done({ kind: SANDBOX_REQUEST_KIND.PAUSE })]);
      expect(yield* fileSystem.exists(staging)).toBe(false);
      expect(yield* fileSystem.exists(capture)).toBe(false);
      expect(yield* fileSystem.exists(tmpFile)).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );

  it.effect("refuses publishing a seed when free disk space on the seeds folder is too low", () =>
    Effect.gen(function* () {
      const machines = yield* temporaryDirectoryScoped();
      const heard: string[] = [];
      const checked: string[] = [];
      const vm = fakeVm();

      const { outcomes, calls } = yield* answeringAll(
        vm,
        [{ kind: SANDBOX_REQUEST_KIND.PUBLISH_SEED, args: { base: "seed-v1.qcow2" } }],
        SMOLVM_MACHINE_STATE.RUNNING,
        {
          machines,
          diskFreeBytes: (folder) => {
            checked.push(folder);

            return Effect.succeed(folder === machines ? 100 * 1024 ** 3 : 512 * 1024 ** 2);
          },
          heard,
        },
      );

      expect(outcomes).toEqual([
        {
          outcome: SANDBOX_OUTCOME.FAILED,
          code: SANDBOX_FAILURE_CODE.SEED_UNWRITTEN,
          reason: expect.stringContaining("free disk space"),
        },
      ]);
      expect(checked.length).toBe(1);
      expect(checked[0]).not.toBe(machines);
      expect(touched(calls)).not.toContain(`POST ${MACHINES}/${SANDBOX}/cache-disk/publish`);
      expect(heard.some((line) => line.includes("free disk space is low"))).toBe(true);
    }).pipe(Effect.scoped, Effect.provide(NodeFileSystem.layer)),
  );
});
