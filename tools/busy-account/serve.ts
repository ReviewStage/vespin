import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";
import { Predicate } from "effect";
import { busyAccountAnswers } from "../../apps/mobile/src/host/busy-account-answers.js";

const UNANSWERED_HEADER = "x-busy-account-unanswered";

const LOOPBACK = "127.0.0.1";

function within(answers: string, name: string): string | undefined {
  const file = path.resolve(answers, name);

  return file.startsWith(`${path.resolve(answers)}${path.sep}`) ? file : undefined;
}

async function requestOf(incoming: IncomingMessage, origin: string): Promise<Request> {
  const chunks: Buffer[] = [];

  for await (const chunk of incoming) chunks.push(Buffer.from(chunk));
  const method = incoming.method ?? "GET";
  const headers = new Headers();

  for (const [name, values] of Object.entries(incoming.headersDistinct)) {
    for (const value of values ?? []) headers.append(name, value);
  }

  const body = method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks);

  return new Request(`${origin}${incoming.url ?? "/"}`, {
    method,
    headers,
    ...(body === undefined ? undefined : { body }),
  });
}

async function serveOne(
  answer: (request: Request) => Promise<Response> | undefined,
  origin: string,
  incoming: IncomingMessage,
  outgoing: ServerResponse,
): Promise<void> {
  const answered = answer(await requestOf(incoming, origin));

  if (answered === undefined) {
    outgoing.writeHead(404, { [UNANSWERED_HEADER]: "1" }).end();

    return;
  }

  const response = await answered;
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}

function main(): void {
  const { values } = parseArgs({
    options: { answers: { type: "string" }, ready: { type: "string" } },
  });

  const { answers, ready } = values;

  if (answers === undefined || ready === undefined || !existsSync(answers)) {
    throw new Error("usage: serve.ts --answers <seed's busy-account folder> --ready <file>");
  }

  const answer = busyAccountAnswers({
    text: async (name) => {
      const file = within(answers, name);

      return file === undefined || !existsSync(file) ? undefined : readFile(file, "utf8");
    },
    textSync: (name) => {
      const file = within(answers, name);

      return file === undefined || !existsSync(file) ? undefined : readFileSync(file, "utf8");
    },
    write: (name, text) => {
      const file = within(answers, name);

      if (file !== undefined) writeFileSync(file, text);
    },
  });

  let origin = "";
  let listening = process.cpuUsage();

  const server = createServer((incoming, outgoing) => {
    serveOne(answer, origin, incoming, outgoing).catch((cause: unknown) => {
      console.error(cause);
      outgoing.writeHead(500).end();
    });
  });

  const stop = () => {
    const { user, system } = process.cpuUsage(listening);
    writeFileSync(`${ready}.cpu`, String(Math.round((user + system) / 1000)));
    server.close();
    process.exit(0);
  };

  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);

  server.listen(0, LOOPBACK, () => {
    const address = server.address();

    if (address === null || Predicate.isString(address))
      throw new Error("The server took no port.");
    origin = `http://${LOOPBACK}:${address.port}`;
    listening = process.cpuUsage();
    writeFileSync(ready, String(address.port));
  });
}

main();
