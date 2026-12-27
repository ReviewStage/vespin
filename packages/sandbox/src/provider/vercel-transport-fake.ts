import { gunzipSync } from "node:zlib";
import { Schema } from "effect";
import { extract } from "tar-stream";

const AT = Date.UTC(2026, 11, 9);

const NDJSON = { "content-type": "application/x-ndjson" } as const;

const KILLED_EXIT = 137;

interface BoxRecord {
  readonly name: string;
  readonly env: Readonly<Record<string, string>>;
  readonly ports: readonly number[];
  readonly timeout: number;
  readonly files: Map<string, Buffer>;
  session: string;
  status: "running" | "stopped";
}

interface SnapshotRecord {
  readonly id: string;
  readonly source: string;
  readonly files: ReadonlyMap<string, Buffer>;
  readonly creationMethod: "automatic" | "manual";
}

const EnvSchema = Schema.Record(Schema.String, Schema.String);

const CommandBodySchema = Schema.Struct({
  command: Schema.String,
  args: Schema.Array(Schema.String),
  env: EnvSchema,
});

const CreateBodySchema = Schema.Struct({
  name: Schema.String,
  env: Schema.optionalKey(EnvSchema),
  ports: Schema.Array(Schema.Number),
  timeout: Schema.Number,
  source: Schema.optionalKey(Schema.Struct({ snapshotId: Schema.String })),
});

const commandBodyOf = Schema.decodeUnknownSync(Schema.fromJsonString(CommandBodySchema));

const createBodyOf = Schema.decodeUnknownSync(Schema.fromJsonString(CreateBodySchema));

const readBodyOf = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ path: Schema.String })),
);

type CommandLine =
  | { readonly command: { readonly id: string; readonly exitCode: number | null } }
  | { readonly stream: "stdout" | "stderr"; readonly data: string };

export interface VercelRequest {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: Buffer;
}

export interface VercelTransport {
  readonly fetch: typeof globalThis.fetch;
  readonly requests: readonly VercelRequest[];
}

export function vercelRefused(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status });
}

const missing = () => vercelRefused(404, "not_found", "Not found");

const stopped = () => vercelRefused(410, "sandbox_stopped", "The sandbox has stopped");

async function unpacked(body: Uint8Array): Promise<ReadonlyMap<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const archive = extract();
  archive.end(gunzipSync(body));

  for await (const entry of archive) {
    const chunks: Buffer[] = [];

    for await (const chunk of entry) chunks.push(Buffer.from(chunk));
    files.set(`/${entry.header.name}`, Buffer.concat(chunks));
  }

  return files;
}

function sessionOf(box: BoxRecord) {
  return {
    id: box.session,
    memory: 4096,
    vcpus: 2,
    region: "iad1",
    timeout: box.timeout,
    status: box.status,
    requestedAt: AT,
    startedAt: AT,
    createdAt: AT,
    updatedAt: AT,
    cwd: "/vercel/sandbox",
  };
}

function boxOf(box: BoxRecord) {
  return {
    name: box.name,
    persistent: true,
    vcpus: 2,
    createdAt: AT,
    updatedAt: AT,
    currentSessionId: box.session,
    status: box.status,
  };
}

function standing(box: BoxRecord) {
  return {
    sandbox: boxOf(box),
    session: sessionOf(box),
    routes: box.ports.map((port) => ({
      url: `https://sb-fixture-${port}.vercel.run`,
      subdomain: `sb-fixture-${port}`,
      port,
    })),
  };
}

function snapshotOf({ id, source, creationMethod }: SnapshotRecord) {
  return {
    id,
    sourceSessionId: source,
    region: "iad1",
    status: "created",
    sizeBytes: 1,
    createdAt: AT,
    updatedAt: AT,
    creationMethod,
  };
}

export function vercelTransport(
  answered: (request: VercelRequest) => Response | undefined = () => undefined,
): VercelTransport {
  const boxes = new Map<string, BoxRecord>();
  const snapshots = new Map<string, SnapshotRecord>();
  const requests: VercelRequest[] = [];
  let made = 0;

  const nextId = (kind: string) => {
    made += 1;

    return `${kind}_fixture_${made}`;
  };

  const saved = (box: BoxRecord, creationMethod: SnapshotRecord["creationMethod"]) => {
    const snapshot = {
      id: nextId("snap"),
      source: box.session,
      files: new Map(box.files),
      creationMethod,
    };

    snapshots.set(snapshot.id, snapshot);
    box.status = "stopped";

    return snapshotOf(snapshot);
  };

  const created = (body: typeof CreateBodySchema.Type) => {
    const source = body.source === undefined ? undefined : snapshots.get(body.source.snapshotId);

    if (body.source !== undefined && source === undefined) {
      return vercelRefused(410, "snapshot_not_found", "Snapshot not found");
    }

    const box: BoxRecord = {
      name: body.name,
      env: body.env ?? {},
      ports: body.ports,
      timeout: body.timeout,
      files: new Map(source?.files),
      session: nextId("sbx"),
      status: "running",
    };

    boxes.set(box.name, box);

    return Response.json(standing(box));
  };

  const ran = (box: BoxRecord, { command, args, env }: typeof CommandBodySchema.Type) => {
    const asked = args.at(-1) ?? "";
    const printed = /exec 'printenv' (.+)$/u.exec(asked)?.[1]?.replaceAll("'", "").split(" ") ?? [];

    const id = nextId("cmd");
    const encoder = new TextEncoder();

    const started = {
      id,
      name: command,
      args,
      cwd: "/vercel/sandbox",
      sessionId: box.session,
      exitCode: null,
      startedAt: AT,
    };

    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        const line = (value: CommandLine) =>
          controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));

        const ended = (exitCode: number) => {
          line({ command: { ...started, exitCode } });
          controller.close();
        };

        line({ command: started });

        if (asked.includes("exec 'sleep'")) return;

        if (asked.includes("exit 3")) {
          line({ stream: "stdout", data: "out" });
          line({ stream: "stderr", data: "err" });
          ended(3);

          return;
        }

        const values = new Map(Object.entries({ ...box.env, ...env }));

        line({ stream: "stdout", data: printed.map((name) => `${values.get(name)}\n`).join("") });
        ended(0);
      },
    });

    return new Response(stream, { headers: NDJSON });
  };

  const onSession = async (box: BoxRecord, act: string, body: Buffer): Promise<Response> => {
    if (box.status === "stopped") return stopped();

    if (act === "stop") {
      const snapshot = saved(box, "automatic");

      return Response.json({ session: sessionOf(box), sandbox: boxOf(box), snapshot });
    }

    if (act === "snapshot") {
      const snapshot = saved(box, "manual");

      return Response.json({ session: sessionOf(box), snapshot });
    }

    if (act === "extend-timeout") return Response.json({ session: sessionOf(box) });

    if (act === "cmd") return ran(box, commandBodyOf(body.toString()));

    if (act === "fs/write") {
      for (const [path, contents] of await unpacked(body)) {
        box.files.set(path, contents);
      }

      return Response.json({});
    }

    if (act === "fs/read") {
      const contents = box.files.get(readBodyOf(body.toString()).path);

      return contents === undefined
        ? missing()
        : new Response(new Uint8Array(contents), {
            headers: { "content-type": "application/octet-stream" },
          });
    }

    const killed = /^cmd\/(\w+)\/kill$/u.exec(act)?.[1] ?? "";

    return Response.json({
      command: {
        id: killed,
        name: "sleep",
        args: [],
        cwd: "/vercel/sandbox",
        sessionId: box.session,
        exitCode: KILLED_EXIT,
        startedAt: AT,
      },
    });
  };

  const onBox = (name: string, { method, query }: VercelRequest): Response => {
    const box = boxes.get(name);

    if (box === undefined) return missing();

    if (method === "DELETE") {
      boxes.delete(name);

      return Response.json({ sandbox: boxOf(box) });
    }

    if (query.get("resume") === "true" && box.status === "stopped") {
      box.status = "running";
      box.session = nextId("sbx");
    }

    return Response.json(standing(box));
  };

  const answer = async (request: VercelRequest): Promise<Response> => {
    const { path, body } = request;

    if (path === "/v3/sandboxes") return created(createBodyOf(body.toString()));

    if (path === "/v2/sandboxes/snapshots") {
      const listed = [...snapshots.values()].map(snapshotOf);

      return Response.json({
        snapshots: listed,
        pagination: { count: listed.length, next: null },
      });
    }

    const [, session, act] = /^\/v2\/sandboxes\/sessions\/(\w+)\/(.+)$/u.exec(path) ?? [];

    if (session !== undefined && act !== undefined) {
      const box = [...boxes.values()].find((each) => each.session === session);

      return box === undefined ? stopped() : onSession(box, act, body);
    }

    return onBox(decodeURIComponent(path.slice("/v2/sandboxes/".length)), request);
  };

  return {
    requests,
    fetch: async (input, init) => {
      const sent = new Request(input, init);
      const url = new URL(sent.url);

      const request: VercelRequest = {
        method: sent.method,
        path: url.pathname,
        query: url.searchParams,
        body: Buffer.from(await sent.arrayBuffer()),
      };

      requests.push(request);

      return answered(request) ?? answer(request);
    },
  };
}
