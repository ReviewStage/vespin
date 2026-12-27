import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { buffer } from "node:stream/consumers";
import { Data, Effect, Option, Predicate, Schema, type Scope } from "effect";
import { RUNNER_FAILURE, type RunnerFailure } from "./protocol.js";

export const GEMINI_BASE_URL = "GOOGLE_GEMINI_BASE_URL";

const GEMINI_API = "https://generativelanguage.googleapis.com";

const LOOPBACK = "127.0.0.1";

const BAD_GATEWAY = 502;

export class AgySessionProxyFailed extends Data.TaggedError("AgySessionProxyFailed")<{
  readonly failure: RunnerFailure;
  readonly detail: string;
}> {}

export interface AgySessionProxy {
  readonly url: string;
  readonly speakAs: (forkId: string, parentId: string) => void;
}

const decodeRequest = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)),
);

const decodeInstruction = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json));

function spokenAsParent(body: Buffer, parents: ReadonlyMap<string, string>): Buffer {
  const named = [...parents].filter(([forkId]) => body.includes(forkId));

  if (named.length === 0) return body;

  const read = Option.getOrUndefined(decodeRequest(body.toString("utf8")));

  if (read?.systemInstruction === undefined) return body;

  const systemInstruction = named.reduce(
    (text, [forkId, parentId]) => text.replaceAll(forkId, parentId),
    JSON.stringify(read.systemInstruction),
  );

  return Buffer.from(
    JSON.stringify({ ...read, systemInstruction: decodeInstruction(systemInstruction) }),
  );
}

function endToEnd(headers: IncomingHttpHeaders): IncomingHttpHeaders {
  const { connection: _, "transfer-encoding": __, ...kept } = headers;

  return kept;
}

function forward(
  upstream: URL,
  parents: ReadonlyMap<string, string>,
  incoming: IncomingMessage,
  answer: ServerResponse,
): void {
  const refuse = () => {
    if (answer.headersSent) answer.destroy();
    else answer.writeHead(BAD_GATEWAY).end();
  };

  buffer(incoming)
    .then((received) => {
      const body = spokenAsParent(received, parents);
      const send = upstream.protocol === "http:" ? httpRequest : httpsRequest;

      const asked = send(
        {
          protocol: upstream.protocol,
          hostname: upstream.hostname,
          port: upstream.port,
          method: incoming.method,
          path: `${upstream.pathname.replace(/\/$/u, "")}${incoming.url ?? "/"}`,
          headers: {
            ...endToEnd(incoming.headers),
            host: upstream.host,
            "content-length": body.length,
          },
          agent: false,
        },
        (answered) => {
          answer.writeHead(answered.statusCode ?? BAD_GATEWAY, endToEnd(answered.headers));
          answered.on("error", refuse);
          answered.pipe(answer);
        },
      );

      asked.on("error", refuse);
      answer.on("close", () => asked.destroy());
      asked.end(body);
    })
    .catch(refuse);
}

const listening = (server: Server) =>
  Effect.callback<number, AgySessionProxyFailed>((resume) => {
    server.once("error", (cause) =>
      resume(
        Effect.fail(
          new AgySessionProxyFailed({ failure: RUNNER_FAILURE.CRASHED, detail: cause.message }),
        ),
      ),
    );
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      resume(
        address === null || Predicate.isString(address)
          ? Effect.fail(
              new AgySessionProxyFailed({
                failure: RUNNER_FAILURE.CRASHED,
                detail: "it was given no port",
              }),
            )
          : Effect.succeed(address.port),
      );
    });
  });

export const openAgySessionProxy = Effect.fn("agent-runner/openAgySessionProxy")(function* (
  baseUrl: string | undefined,
): Effect.fn.Return<AgySessionProxy, AgySessionProxyFailed, Scope.Scope> {
  const upstream = yield* Effect.try({
    try: () => new URL(baseUrl || GEMINI_API),
    catch: () =>
      new AgySessionProxyFailed({
        failure: RUNNER_FAILURE.REFUSED,
        detail: `${GEMINI_BASE_URL} is not a URL`,
      }),
  });

  const parents = new Map<string, string>();

  const server = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createServer((incoming, answer) => forward(upstream, parents, incoming, answer)),
    ),
    (open) =>
      Effect.sync(() => {
        open.close();
        open.closeAllConnections();
      }),
  );

  const port = yield* listening(server);

  return {
    url: `http://${LOOPBACK}:${port}`,
    speakAs: (forkId, parentId) => {
      parents.set(forkId, parentId);
    },
  };
});
