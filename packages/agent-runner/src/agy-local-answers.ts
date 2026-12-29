import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { Effect, Predicate, type Scope } from "effect";
import { AcpFailed } from "./acp.js";
import { RUNNER_FAILURE } from "./protocol.js";

export const GEMINI_BASE_URL = "GOOGLE_GEMINI_BASE_URL";

const LOOPBACK = "127.0.0.1";

const GENERATES = /:(stream)?generateContent\b/iu;

const NOTED = JSON.stringify({
  candidates: [
    { content: { role: "model", parts: [{ text: "Noted." }] }, finishReason: "STOP", index: 0 },
  ],
  usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 },
});

function answer(incoming: IncomingMessage, outgoing: ServerResponse): void {
  const asked = GENERATES.exec(incoming.url ?? "");
  const streams = asked?.[1] !== undefined;

  incoming.resume();
  outgoing.setHeader("content-type", streams ? "text/event-stream" : "application/json");
  outgoing.end(asked === null ? '{"models":[]}' : streams ? `data: ${NOTED}\r\n\r\n` : NOTED);
}

const unopened = (detail: string) =>
  new AcpFailed({
    failure: RUNNER_FAILURE.CRASHED,
    detail: `the local answers could not be opened: ${detail}`,
  });

const listening = (server: Server) =>
  Effect.callback<string, AcpFailed>((resume) => {
    server.once("error", (cause) => resume(Effect.fail(unopened(cause.message))));
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      resume(
        address === null || Predicate.isString(address)
          ? Effect.fail(unopened("no port"))
          : Effect.succeed(`http://${LOOPBACK}:${address.port}`),
      );
    });
  });

export const openLocalAnswers: Effect.Effect<string, AcpFailed, Scope.Scope> = Effect.flatMap(
  Effect.acquireRelease(
    Effect.sync(() => createServer(answer)),
    (server) =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
      }),
  ),
  listening,
).pipe(Effect.withSpan("agent-runner/openLocalAnswers"));
