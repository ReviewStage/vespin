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
import { Deferred, Effect, Layer, Schema, Stream } from "effect";
import { composeSandboxRequests } from "./compose-sandbox-requests.js";
import { reporterLayer } from "./effect/seams.js";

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

const fakeSmolvm = (socket: string, machines: Map<string, string>) =>
  Effect.acquireRelease(
    Effect.callback<{ readonly calls: SmolvmCall[]; readonly server: Server }>((resume) => {
      const calls: SmolvmCall[] = [];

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

        if (url.pathname === "/drain" && method === "POST") {
          for (const [machine, state] of machines) {
            if (state === "running") machines.set(machine, "stopped");
          }

          response.writeHead(200);

          return response.end();
        }

        if (url.pathname === MACHINES && method === "POST") {
          const { name: made } = decodeNamed(body);
          machines.set(made, "created");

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
});
