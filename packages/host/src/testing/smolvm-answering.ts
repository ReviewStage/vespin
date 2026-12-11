import { createServer } from "node:http";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { Effect } from "effect";
import { HOST_VM_EGRESS_RULES } from "../daemon/host-vms.js";

const SMOLVM_API = "/api";

export const SMOLVM_MACHINES = `${SMOLVM_API}/v1/machines`;

export interface SmolvmAsked {
  readonly method: string;
  readonly url: string;
}

export const SMOLVM_BOOT_REFUSED = "agent did not become ready within 30 seconds";

const DELETE_REFUSED = "machine is busy";

export const SMOLVM_REFUSES = {
  START: "start",
  LEFTOVER_DELETE: "leftover-delete",
  FIRST_CLEANUP_DELETE: "first-cleanup-delete",
  EGRESS_RULES: "egress-rules",
} as const;

type SmolvmRefuses = (typeof SMOLVM_REFUSES)[keyof typeof SMOLVM_REFUSES];

export const isSmolvmCreate = (ask: SmolvmAsked) =>
  ask.method === "POST" && ask.url === SMOLVM_MACHINES;

const deleteRefused = (asked: readonly SmolvmAsked[], refuses: SmolvmRefuses | undefined) => {
  const firstCreate = asked.findIndex(isSmolvmCreate);

  if (refuses === SMOLVM_REFUSES.LEFTOVER_DELETE) return firstCreate === -1;

  if (refuses !== SMOLVM_REFUSES.FIRST_CLEANUP_DELETE || firstCreate === -1) return false;

  return asked.slice(firstCreate).filter((ask) => ask.method === "DELETE").length === 1;
};

const answerTo = (
  method: string,
  url: string,
  bootId: string,
  refuses: SmolvmRefuses | undefined,
  asked: readonly SmolvmAsked[],
) => {
  if (url === SMOLVM_MACHINES && method === "GET") {
    return { status: 200, body: { machines: [{ name: "agent-a" }, { name: "agent-b" }] } };
  }

  if (url === SMOLVM_MACHINES && method === "POST") return { status: 200, body: {} };

  if (method === "DELETE") {
    return deleteRefused(asked, refuses)
      ? { status: 500, body: { error: DELETE_REFUSED } }
      : { status: 200, body: {} };
  }

  if (url.startsWith(`${SMOLVM_MACHINES}/`) && method === "GET") {
    const egressRules = refuses === SMOLVM_REFUSES.EGRESS_RULES ? [] : HOST_VM_EGRESS_RULES;

    return { status: 200, body: { name: url.split("/").at(-1), state: "created", egressRules } };
  }

  if (url.endsWith("/start")) {
    return refuses === SMOLVM_REFUSES.START
      ? { status: 500, body: { error: SMOLVM_BOOT_REFUSED } }
      : { status: 200, body: { name: url.split("/").at(-2), state: "running" } };
  }

  if (url.endsWith("/exec")) return { status: 200, body: { exitCode: 0, stdout: "", stderr: "" } };

  if (url === "/capacity") return { status: 200, body: { boot_id: bootId } };

  return { status: 200, body: { status: "ok", version: SMOLVM_VERSION, uptime_seconds: 60 } };
};

export const smolvmAnswering = (
  socket: string,
  asked: SmolvmAsked[] = [],
  bootId = "boot-1",
  refuses?: SmolvmRefuses,
  status?: (asked: SmolvmAsked) => number,
) =>
  Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((request, response) => {
        const each = { method: request.method ?? "", url: request.url ?? "" };
        asked.push(each);
        const answer = answerTo(each.method, each.url, bootId, refuses, asked);
        response.writeHead(status?.(each) ?? answer.status, { "content-type": "application/json" });

        response.end(JSON.stringify(answer.body));
      });

      server.listen(socket, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );
