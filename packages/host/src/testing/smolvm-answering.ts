import { createServer } from "node:http";
import { SMOLVM_VERSION } from "@repo/agent-runner/pins";
import { Effect } from "effect";
import type { GatewayDecider } from "../daemon/gateway-decider.js";
import { HOST_VM_EGRESS_RULES } from "../daemon/host-vms.js";

export const SMOLVM_MACHINES = "/api/v1/machines";

export const SMOLVM_INTERCEPTOR = { address: "127.0.0.1:9", token: "0".repeat(64) } as const;

export const ENV_KEPT_DECIDER: GatewayDecider = {
  interceptorFor: () => Effect.succeed(SMOLVM_INTERCEPTOR),
  envFor: (_name, env) => Effect.succeed(env),
  forget: () => Effect.void,
};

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

export const SMOLVM_DELETE_ANSWER = {
  DELETED: "deleted",
  CONFLICT_UNFORCED: "conflict-unforced",
  ALWAYS_CONFLICT: "always-conflict",
} as const;

type SmolvmDeleteAnswer = (typeof SMOLVM_DELETE_ANSWER)[keyof typeof SMOLVM_DELETE_ANSWER];

const PLAIN_MACHINES: ReadonlyMap<string, SmolvmDeleteAnswer> = new Map([
  ["agent-a", SMOLVM_DELETE_ANSWER.DELETED],
  ["agent-b", SMOLVM_DELETE_ANSWER.DELETED],
]);

export const isSmolvmCreate = (ask: SmolvmAsked) =>
  ask.method === "POST" && ask.url === SMOLVM_MACHINES;

const deleteRefused = (asked: readonly SmolvmAsked[], refuses: SmolvmRefuses | undefined) => {
  const firstCreate = asked.findIndex(isSmolvmCreate);

  if (refuses === SMOLVM_REFUSES.LEFTOVER_DELETE) return firstCreate === -1;

  if (refuses !== SMOLVM_REFUSES.FIRST_CLEANUP_DELETE || firstCreate === -1) return false;

  return asked.slice(firstCreate).filter((ask) => ask.method === "DELETE").length === 1;
};

interface SmolvmAnswer {
  readonly status: number;
  readonly body: unknown;
  readonly deletes?: string;
}

const deleteStatus = (answer: SmolvmDeleteAnswer | undefined, forced: boolean) => {
  if (answer === undefined || answer === SMOLVM_DELETE_ANSWER.DELETED) return 200;

  return answer === SMOLVM_DELETE_ANSWER.CONFLICT_UNFORCED && forced ? 200 : 409;
};

const deleteAnswer = (url: string, machines: ReadonlyMap<string, SmolvmDeleteAnswer>) => {
  const parsed = new URL(url, "http://smolvm");
  const name = decodeURIComponent(parsed.pathname.slice(`${SMOLVM_MACHINES}/`.length));
  const status = deleteStatus(machines.get(name), parsed.searchParams.get("force") === "true");

  return { status, body: status === 200 ? {} : { error: "conflict" }, deletes: name };
};

const answerTo = (
  method: string,
  url: string,
  bootId: string,
  refuses: SmolvmRefuses | undefined,
  asked: readonly SmolvmAsked[],
  machines: ReadonlyMap<string, SmolvmDeleteAnswer>,
  running: ReadonlySet<string>,
): SmolvmAnswer => {
  if (url === SMOLVM_MACHINES && method === "GET") {
    const listed = [...machines.keys()].map((name) => ({
      name,
      state: running.has(name) ? "running" : "stopped",
    }));

    return { status: 200, body: { machines: listed } };
  }

  if (url === SMOLVM_MACHINES && method === "POST") return { status: 200, body: {} };

  if (method === "DELETE") {
    return deleteRefused(asked, refuses)
      ? { status: 500, body: { error: DELETE_REFUSED } }
      : deleteAnswer(url, machines);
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

  if (url.endsWith("/stop") || url.endsWith("/pause")) return { status: 200, body: {} };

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
  standing: ReadonlyMap<string, SmolvmDeleteAnswer> = PLAIN_MACHINES,
) => {
  const machines = new Map(standing);
  const running = new Set<string>();

  return Effect.acquireRelease(
    Effect.callback<ReturnType<typeof createServer>>((resume) => {
      const server = createServer((request, response) => {
        const each = { method: request.method ?? "", url: request.url ?? "" };
        asked.push(each);
        const answer = answerTo(each.method, each.url, bootId, refuses, asked, machines, running);
        const sent = status?.(each) ?? answer.status;
        const acted = each.url.split("/").at(-2) ?? "";

        if (sent === 200 && each.url.endsWith("/start")) running.add(acted);

        if (sent === 200 && /\/(stop|pause)$/.test(each.url)) running.delete(acted);

        if (sent === 200 && answer.deletes !== undefined) machines.delete(answer.deletes);
        response.writeHead(sent, { "content-type": "application/json" });

        response.end(JSON.stringify(answer.body));
      });

      server.listen(socket, () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
      }),
  );
};
