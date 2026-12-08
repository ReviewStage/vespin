import { createServer, type IncomingMessage, type Server } from "node:http";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { NodeFileSystem } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { DEVICE_ARCH } from "@repo/features/device-agent-wire";
import {
  type ClaimedSandboxRequest,
  SANDBOX_FILE_ENCODING,
  SANDBOX_OUTCOME,
  SANDBOX_REQUEST_KIND,
  SANDBOX_VM_STATE,
  type SandboxOutcome,
  type SandboxRequestKind,
} from "@repo/features/sandbox-request-wire";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { jsonResponse, recordingHttpClient } from "@repo/wire/testing";
import { Deferred, Effect, Layer, Schema, Stream } from "effect";
import { composeSandboxRequests } from "./compose-sandbox-requests.js";
import { reporterLayer } from "./effect/seams.js";
import { SMOLVM_STREAM } from "./node/smolvm-client.js";

const DEVICE_ID = "8d0f6a52-58d8-4d6b-9d1f-0e8e1d3f6c11";
const REQUEST_ID = "0b6c1c55-5e0e-4b8e-9a41-3a6f1c9c2f10";
const SANDBOX = "agent-7f3a";
const DIGEST = `sha256:${"a".repeat(64)}`;
const DEFAULT_GROUP = "ubuntu";

const SMOLVM_API = "/api";

const MACHINES = `${SMOLVM_API}/v1/machines`;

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

interface FakeVm {
  readonly machines: Map<string, string>;
  readonly sessions: Map<string, FakeSession>;
  readonly bound: Set<string>;
  readonly bootedBound: Set<string>;
}

const COMMAND_ID = "5a1c3d0e-7b2f-4e8a-9c6d-2f4b1e3a7c90";
const WRITE_ID = "9e2b7c14-6a3d-4f1e-8b5c-0d7a2e9f3c61";
const NEXT_WRITE_ID = "1f6a8d3b-2c9e-4b7a-9d4f-5e0c8a1b7d22";
const AGENT_UID = 1001;
const AGENT_GID = 1002;
const ENDING_COMMAND = ["sh", "-c", "echo out; echo boom >&2; exit 7"];

const decodeBindings = Schema.decodeUnknownSync(
  Schema.Struct({
    credentials: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        allowed_hosts: Schema.Array(Schema.String),
        set_header: Schema.String,
      }),
    ),
  }),
);

const decodeValues = Schema.decodeUnknownSync(
  Schema.Struct({ values: Schema.Record(Schema.String, Schema.String) }),
);

const decodeNamed = Schema.decodeUnknownSync(
  Schema.Struct({
    name: Schema.String,
    credentials: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  }),
);

interface FakeMachine {
  readonly name: string;
  readonly state: string | undefined;
}

type FakeSmolvmAnswer =
  | FakeMachine
  | { readonly machines: readonly FakeMachine[] }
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
  | { readonly path: string; readonly size: number }
  | { readonly live: boolean; readonly atNextStart: boolean };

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

const fakeSmolvm = (socket: string, vm: FakeVm) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly calls: SmolvmCall[]; readonly server: Server }>((resume) => {
      const calls: SmolvmCall[] = [];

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

        if (url.pathname === MACHINES && method === "GET") {
          return answer(200, {
            machines: [...machines].map(([machine, state]) => ({ name: machine, state })),
          });
        }

        if (url.pathname === MACHINES && method === "POST") {
          const { name: made, credentials = [] } = decodeNamed(body);
          machines.set(made, "created");

          if (credentials.length > 0) vm.bound.add(made);

          return answer(200, { name: made, state: "created" });
        }

        if (name === undefined) return missing();
        const decoded = decodeURIComponent(name);
        const state = machines.get(decoded);

        if (state === undefined) return missing();

        if (action === undefined && method === "DELETE") {
          machines.delete(decoded);

          return answer(200, { deleted: decoded });
        }

        if (action === undefined) return answer(200, { name: decoded, state });

        if (action === "credential-bindings") {
          vm.bound.add(decoded);
          const running = state === "running";

          return answer(200, {
            live: running && vm.bootedBound.has(decoded),
            atNextStart: running && !vm.bootedBound.has(decoded),
          });
        }

        if (action === "credential-values") return response.writeHead(204).end();

        if (action === "start") {
          machines.set(decoded, "running");

          if (vm.bound.has(decoded)) vm.bootedBound.add(decoded);
        }

        if (action === "stop") machines.set(decoded, "stopped");

        if (action === "exec") return answer(200, execAnswer(decodeExecAsk(body).command));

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

        if (action === "execs") {
          const [status, value] = sessionAnswer(
            vm,
            method,
            rest,
            url.searchParams,
            JSON.stringify(body),
          );

          return status === 204 ? response.writeHead(204).end() : answer(status, value);
        }

        if (action === "files") {
          return answer(200, { path: `/${rest.join("/")}`, size: Buffer.byteLength(String(body)) });
        }

        return answer(200, { name: decoded, state: machines.get(decoded) });
      });

      server.listen(socket, () => resume(Effect.succeed({ calls, server })));
    }),
    ({ server }) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );

interface Asked {
  readonly kind: SandboxRequestKind;
  readonly args?: ClaimedSandboxRequest["args"];
}

const answeringAll = (vm: FakeVm, asked: readonly Asked[], standing?: string) =>
  Effect.gen(function* () {
    const folder = yield* temporaryDirectoryScoped();
    const socket = path.join(folder, "s.sock");
    const smolvm = yield* fakeSmolvm(socket, vm);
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
      arch: DEVICE_ARCH.ARM64,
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
        reporterLayer(() => undefined),
        recordingHttpClient(() => jsonResponse({}, 500)).layer,
      ),
    ),
  );

const fakeVm = (machines = new Map<string, string>()): FakeVm => ({
  machines,
  sessions: new Map(),
  bound: new Set(),
  bootedBound: new Set(),
});

const answering = (
  machines: Map<string, string>,
  kind: SandboxRequestKind,
  args: ClaimedSandboxRequest["args"] = {},
  standing?: string,
) =>
  Effect.map(answeringAll(fakeVm(machines), [{ kind, args }], standing), ({ outcomes, calls }) => ({
    outcome: outcomes[0],
    calls,
  }));

const done = (answer: Extract<SandboxOutcome, { outcome: "done" }>["answer"]) => ({
  outcome: SANDBOX_OUTCOME.DONE,
  answer,
});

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
        credentialBindings: [{ host: "api.anthropic.com", header: "x-api-key" }],
        tags: {},
        branchable: false,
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
        credentials: [
          {
            name: expect.any(String),
            allowed_hosts: ["api.anthropic.com"],
            set_header: "x-api-key",
          },
        ],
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

  it.effect(
    "boots a VM with its credential bindings, then sets and replaces their values without a restart",
    () =>
      Effect.gen(function* () {
        const targets = [
          { host: "api.anthropic.com", header: "x-api-key" },
          { host: "github.com", header: "authorization" },
          { host: "api.github.com", header: "authorization" },
        ] as const;

        const credentials = (anthropic: string, github: string) => ({
          bindings: [
            { ...targets[0], placeholder: "fixture-anthropic-placeholder", value: anthropic },
            { ...targets[1], value: github },
            { ...targets[2], value: github },
          ],
        });

        const { outcomes, calls } = yield* answeringAll(fakeVm(), [
          {
            kind: SANDBOX_REQUEST_KIND.CREATE,
            args: {
              image: DIGEST,
              vcpus: 4,
              memoryMib: 8192,
              user: "agent",
              homeFolders: [],
              credentialBindings: targets,
              tags: {},
              branchable: false,
            },
          },
          {
            kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
            args: credentials("fixture-anthropic-1", "Basic fixture-github-1"),
          },
          {
            kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
            args: credentials("fixture-anthropic-2", "Basic fixture-github-2"),
          },
        ]);

        expect(outcomes.slice(1)).toEqual([
          done({ kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS }),
          done({ kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS }),
        ]);

        const { credentials: bound } = decodeBindings(
          calls.find((call) => call.path === MACHINES)?.body,
        );

        expect(bound.map(({ allowed_hosts, set_header }) => [allowed_hosts, set_header])).toEqual([
          [["api.anthropic.com"], "x-api-key"],
          [["github.com"], "authorization"],
          [["api.github.com"], "authorization"],
        ]);

        const valuesByHost = (values: Readonly<Record<string, string>>) =>
          bound.map((binding) => [binding.allowed_hosts[0], values[binding.name]]);

        const credentialCalls = calls.filter((call) => call.path.includes("/credential-"));

        expect(touched(credentialCalls)).toEqual([
          `PUT ${MACHINES}/${SANDBOX}/credential-bindings`,
          `PUT ${MACHINES}/${SANDBOX}/credential-values`,
          `PUT ${MACHINES}/${SANDBOX}/credential-bindings`,
          `PUT ${MACHINES}/${SANDBOX}/credential-values`,
        ]);

        expect(calls.filter((call) => call.path.endsWith("/start"))).toHaveLength(1);

        expect(valuesByHost(decodeValues(credentialCalls[1]?.body).values)).toEqual([
          ["api.anthropic.com", "fixture-anthropic-1"],
          ["github.com", "Basic fixture-github-1"],
          ["api.github.com", "Basic fixture-github-1"],
        ]);

        expect(valuesByHost(decodeValues(credentialCalls[3]?.body).values)).toEqual([
          ["api.anthropic.com", "fixture-anthropic-2"],
          ["github.com", "Basic fixture-github-2"],
          ["api.github.com", "Basic fixture-github-2"],
        ]);
      }),
  );

  it.effect("restarts a running VM made without credential bindings so they take effect", () =>
    Effect.gen(function* () {
      const { outcome, calls } = yield* answering(
        new Map<string, string>(),
        SANDBOX_REQUEST_KIND.SET_CREDENTIALS,
        { bindings: [{ host: "github.com", header: "authorization", value: "Basic fixture" }] },
        "running",
      );

      expect(outcome).toEqual(done({ kind: SANDBOX_REQUEST_KIND.SET_CREDENTIALS }));

      expect(touched(calls)).toEqual([
        `PUT ${MACHINES}/${SANDBOX}/credential-bindings`,
        `POST ${MACHINES}/${SANDBOX}/stop`,
        `POST ${MACHINES}/${SANDBOX}/start`,
        `PUT ${MACHINES}/${SANDBOX}/credential-values`,
      ]);
    }),
  );

  it.effect("stops the VMs it finds running when it starts, and only those", () =>
    Effect.gen(function* () {
      const machines = new Map([
        ["left-running", "running"],
        ["left-stopped", "stopped"],
      ]);

      yield* answering(machines, SANDBOX_REQUEST_KIND.GET);

      expect(Object.fromEntries(machines)).toEqual({
        "left-running": "stopped",
        "left-stopped": "stopped",
      });
    }),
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
        expect.objectContaining({ execId: COMMAND_ID, interactive: true, user: "agent" }),
        expect.objectContaining({ execId: COMMAND_ID, interactive: true, user: "agent" }),
      ]);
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
              ],
            },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([done({ kind: SANDBOX_REQUEST_KIND.WRITE_FILES })]);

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
      ]);
    }),
  );

  it.effect("answers a batch's steps in order, stopping at the first that fails", () =>
    Effect.gen(function* () {
      const run = {
        kind: SANDBOX_REQUEST_KIND.RUN,
        args: { command: ["git", "status"], user: "agent", env: {}, timeoutMs: 1_000 },
      };

      const { outcomes } = yield* answeringAll(
        fakeVm(),
        [
          {
            kind: SANDBOX_REQUEST_KIND.BATCH,
            args: {
              steps: [
                run,
                {
                  kind: SANDBOX_REQUEST_KIND.WRITE_STDIN,
                  args: { commandId: COMMAND_ID, writeId: WRITE_ID, data: "e30K" },
                },
                run,
              ],
            },
          },
        ],
        "running",
      );

      expect(outcomes).toEqual([
        done({
          kind: SANDBOX_REQUEST_KIND.BATCH,
          outcomes: [
            {
              outcome: SANDBOX_OUTCOME.DONE,
              answer: {
                kind: SANDBOX_REQUEST_KIND.RUN,
                exitCode: 3,
                stdout: "said\n",
                stderr: "failed\n",
              },
            },
            { outcome: SANDBOX_OUTCOME.FAILED, reason: "no such exec" },
          ],
        }),
      ]);
    }),
  );
});
