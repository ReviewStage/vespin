import { Duration, Effect, Predicate, Redacted, type Schema } from "effect";
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http";
import type { SandboxCreate } from "../vocabulary.js";
import { instaboxProvider } from "./instabox-provider.js";

export const FIXTURE_KEY = "fixture-instabox-key";

const CREATED_AT = "2026-10-13T09:12:04Z";

export const LIFETIME = Duration.hours(5);

export const ASK: SandboxCreate = {
  label: "adapter-fixture",
  from: { blank: true },
  tags: { task: "fixture" },
  env: {},
};

interface FakeMachine {
  readonly id: string;
  readonly env: Readonly<Record<string, string>>;
  readonly files: Map<string, Uint8Array<ArrayBuffer>>;
  state: string;
  autoSuspendAfterSeconds: number;
  operationId: string | null;
}

interface Asked {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly headers: Readonly<Record<string, string | undefined>>;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

type Intercepted = (asked: Asked) => Response | undefined;

export const json = (status: number, body: Schema.Json) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

export const refusal = (
  status: number,
  code: string,
  retryable = false,
  message = `said ${code}`,
) =>
  json(status, {
    error: { code, message, requestId: "req_fixture", retryable, operationId: null },
  });

const askedByFetch = async (sent: Request): Promise<Asked> => {
  const url = new URL(sent.url);

  return {
    method: sent.method,
    path: url.pathname,
    query: url.searchParams,
    headers: Object.fromEntries(sent.headers),
    bytes: new Uint8Array(await sent.arrayBuffer()),
  };
};

const askedOf = (request: HttpClientRequest.HttpClientRequest, url: URL): Asked => ({
  method: request.method,
  path: url.pathname,
  query: url.searchParams,
  headers: request.headers,
  bytes: Predicate.isTagged(request.body, "Uint8Array")
    ? new Uint8Array(request.body.body)
    : new Uint8Array(),
});

export const bodyOf = ({ bytes }: Asked) => JSON.parse(new TextDecoder().decode(bytes));

export function hostedInstabox(
  intercepted: Intercepted = () => undefined,
  answerHeld: (asked: Asked) => Effect.Effect<void> = () => Effect.void,
) {
  const createdUnder = new Map<string | undefined, string>();
  const machines = new Map<string, FakeMachine>();
  const snapshots = new Map<string, FakeMachine["files"]>();
  const asked: Asked[] = [];
  let made = 0;

  const operation = (machineId: string, state = "queued") => ({
    id: `op_${machineId}`,
    machineId,
    type: "create",
    state,
    error: null,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  });

  const machineAnswer = (machine: FakeMachine) => ({
    id: machine.id,
    name: ASK.label,
    state: machine.state,
    desiredState: machine.state,
    revision: 3,
    operationId: machine.operationId,
    template: { id: "agent-browser", version: "2026-10-13.10", digest: "sha256:fixture" },
    spec: { vcpus: 4, memMiB: 8192, persistentDiskGiB: 20 },
    storage: { sizeGiB: 20, mountPath: "/data", persistent: true, synced: true },
    runtime: { ready: true },
    autoSuspendAfterSeconds: machine.autoSuspendAfterSeconds,
    metadata: ASK.tags,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  });

  const ran = (machine: FakeMachine, request: Asked): Effect.Effect<Response> => {
    const { cmd, envs, timeoutSeconds } = bodyOf(request);

    const answer = (exitCode: number, stdout: string, stderr: string, timedOut = false) =>
      json(200, { stdout, stderr, exitCode, timedOut, truncated: false });

    if (cmd.includes("exec 'sleep' 'infinity'")) {
      return Effect.as(Effect.sleep(Duration.seconds(timeoutSeconds)), answer(124, "", "", true));
    }

    if (cmd.includes("exec 'printenv'")) {
      const env = { ...machine.env, ...envs };

      return Effect.succeed(answer(0, `${env.FROM_CREATE}\n${env.FROM_COMMAND}\n`, ""));
    }

    return Effect.succeed(cmd.includes("exit 3") ? answer(3, "out", "err") : answer(0, "", ""));
  };

  const changedTo = (machine: FakeMachine, from: string, to: string) => {
    if (machine.state !== from) return refusal(409, "operation_conflict");
    machine.state = to;

    return json(202, operation(machine.id));
  };

  const onMachine = (
    machine: FakeMachine,
    route: string,
    request: Asked,
  ): Effect.Effect<Response> => {
    const offline = machine.state !== "running";

    switch (`${request.method} ${route}`) {
      case "GET ":
        return Effect.succeed(json(200, machineAnswer(machine)));
      case "PATCH ":
        machine.autoSuspendAfterSeconds = bodyOf(request).autoSuspendAfterSeconds;

        return Effect.succeed(json(200, machineAnswer(machine)));
      case "DELETE ":
        if (request.headers["x-confirm-delete"] !== machine.id) {
          return Effect.succeed(refusal(409, "delete_confirmation_required"));
        }

        machines.delete(machine.id);

        return Effect.succeed(json(202, operation(machine.id)));
      case "POST suspend":
        return Effect.succeed(changedTo(machine, "running", "suspended"));
      case "POST resume":
        return Effect.succeed(changedTo(machine, "suspended", "running"));
      case "POST start":
        return Effect.succeed(changedTo(machine, "stopped", "running"));
      default:
    }

    if (offline) return Effect.succeed(refusal(409, "machine_not_running"));
    const path = request.query.get("path") ?? "";

    switch (`${request.method} ${route}`) {
      case "POST exec":
        return ran(machine, request);
      case "PUT files":
        machine.files.set(path, request.bytes);

        return Effect.succeed(json(201, { path, size: request.bytes.byteLength, created: true }));

      case "GET files/content": {
        const contents = machine.files.get(path);

        return Effect.succeed(
          contents === undefined ? refusal(404, "not_found") : new Response(contents),
        );
      }

      case "POST ports": {
        const { port } = bodyOf(request);
        const url = `https://${port}-fixture.instabox.tech`;

        return Effect.succeed(
          json(201, {
            port,
            url,
            access: "private",
            token: "ibp_fixture",
            tokenUrl: `${url}/?_token=ibp_fixture`,
            createdAt: CREATED_AT,
          }),
        );
      }

      case "POST snapshots": {
        const id = `sn_${snapshots.size}`;
        snapshots.set(id, new Map(machine.files));

        return Effect.succeed(json(202, { id, status: "pending" }));
      }

      default:
        return Effect.succeed(refusal(400, "bad_request"));
    }
  };

  const answerTo = (request: Asked): Effect.Effect<Response> => {
    const [, , collection, id = "", ...route] = request.path.split("/");

    if (request.headers["x-api-key"] !== FIXTURE_KEY) {
      return Effect.succeed(refusal(401, "invalid_key"));
    }

    if (request.method === "POST" && collection === "machines" && id === "") {
      const key = request.headers["idempotency-key"];
      const before = createdUnder.get(key);

      if (before !== undefined) return Effect.succeed(json(202, operation(before)));
      const { env = {}, snapshotId, autoSuspendAfterSeconds } = bodyOf(request);
      const kept = snapshotId === undefined ? new Map() : snapshots.get(snapshotId);

      if (kept === undefined) return Effect.succeed(refusal(404, "not_found"));

      const machine: FakeMachine = {
        id: `m_${made++}`,
        env,
        files: new Map(kept),
        state: "running",
        autoSuspendAfterSeconds,
        operationId: null,
      };

      machines.set(machine.id, machine);
      createdUnder.set(key, machine.id);

      return Effect.succeed(json(202, operation(machine.id)));
    }

    if (collection === "templates") {
      return Effect.succeed(json(200, { templates: [{ id: "agent-browser" }] }));
    }

    if (collection === "operations") {
      return Effect.succeed(json(200, operation(id.replace("op_", ""), "succeeded")));
    }

    if (collection === "snapshots") return Effect.succeed(json(200, { id, status: "ready" }));
    const machine = machines.get(id);

    return machine === undefined
      ? Effect.succeed(refusal(404, "not_found"))
      : onMachine(machine, route.join("/"), request);
  };

  const fetched: typeof globalThis.fetch = async (input, init) => {
    const one = await askedByFetch(new Request(input, init));
    asked.push(one);

    return intercepted(one) ?? Effect.runPromise(answerTo(one));
  };

  const client = HttpClient.make((request, url) => {
    const one = askedOf(request, url);
    asked.push(one);
    const early = intercepted(one);

    return (early === undefined ? answerTo(one) : Effect.succeed(early)).pipe(
      Effect.tap(() => answerHeld(one)),
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    );
  });

  return {
    machines,
    asked,
    fetch: fetched,
    provider: instaboxProvider({
      apiKey: Redacted.make(FIXTURE_KEY),
      client,
      lifetime: LIFETIME,
    }),
  };
}
