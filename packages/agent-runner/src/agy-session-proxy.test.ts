import { createServer, type IncomingHttpHeaders, type RequestListener } from "node:http";
import { text } from "node:stream/consumers";
import { it } from "@effect/vitest";
import { Effect, Predicate } from "effect";
import { expect } from "vitest";
import { openAgySessionProxy } from "./agy-session-proxy.js";

const PARENT = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";
const FORK = "1c0de184-3080-4a7d-adda-3b6851dc7b51";

const PATH = "/v1beta/models/gemini-4-neon:streamGenerateContent?alt=sse";

function instructionOf(sessionId: string) {
  return {
    parts: [
      { text: `Conversation ID: ${sessionId}\nArtifact Directory Path: /brain/${sessionId}` },
    ],
  };
}

function bodyOf(sessionId: string) {
  return JSON.stringify({
    contents: [{ role: "user", parts: [{ text: `Look at ${FORK}.` }] }],
    systemInstruction: instructionOf(sessionId),
    generationConfig: { temperature: 1 },
  });
}

const upstreamAnswering = (answer: RequestListener) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      const server = createServer(answer);
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      const port = address === null || Predicate.isString(address) ? 0 : address.port;

      return { server, url: `http://127.0.0.1:${port}` };
    }),
    ({ server }) =>
      Effect.sync(() => {
        server.close();
        server.closeAllConnections();
      }),
  );

const recordingUpstream = Effect.gen(function* () {
  const received: { url: string | undefined; headers: IncomingHttpHeaders; body: string }[] = [];

  const { url } = yield* upstreamAnswering(async (request, response) => {
    received.push({ url: request.url, headers: request.headers, body: await text(request) });
    response.writeHead(200, { "content-type": "text/event-stream" }).end("data: {}\n\n");
  });

  return { received, url };
});

const post = (url: string, body: string) =>
  Effect.promise(() =>
    fetch(`${url}${PATH}`, { method: "POST", headers: { "x-goog-api-key": "key" }, body }),
  );

it.live(
  "sends a fork's request with its parent's id through the whole system instruction, its messages left as they were",
  () =>
    Effect.gen(function* () {
      const upstream = yield* recordingUpstream;
      const proxy = yield* openAgySessionProxy(upstream.url);
      proxy.speakAs(FORK, PARENT);

      const answered = yield* post(proxy.url, bodyOf(FORK));

      expect(yield* Effect.promise(() => answered.text())).toBe("data: {}\n\n");
      expect(upstream.received[0]?.body).toBe(bodyOf(PARENT));
      expect(upstream.received[0]?.url).toBe(PATH);
      expect(upstream.received[0]?.headers["x-goog-api-key"]).toBe("key");
    }),
);

it.live("sends any other request byte for byte", () =>
  Effect.gen(function* () {
    const upstream = yield* recordingUpstream;
    const proxy = yield* openAgySessionProxy(upstream.url);
    const spaced = `{ "systemInstruction" : ${JSON.stringify(instructionOf(FORK))} }`;

    yield* post(proxy.url, spaced);

    expect(upstream.received[0]?.body).toBe(spaced);
  }),
);

it.live("reaches the model's server over one connection for requests in a row", () =>
  Effect.gen(function* () {
    const ports = new Set<number | undefined>();

    const upstream = yield* upstreamAnswering((request, response) => {
      ports.add(request.socket.remotePort);
      request.resume().on("end", () => response.end("{}"));
    });

    const proxy = yield* openAgySessionProxy(upstream.url);

    for (const _ of [1, 2, 3]) {
      const answered = yield* post(proxy.url, bodyOf(PARENT));
      yield* Effect.promise(() => answered.text());
    }

    expect(ports.size).toBe(1);
  }),
);

it.live("streams the model's answer as it arrives", () =>
  Effect.gen(function* () {
    let finish = () => {};

    const upstream = yield* upstreamAnswering((_, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" }).write("data: first\n\n");
      finish = () => response.end("data: last\n\n");
    });

    const proxy = yield* openAgySessionProxy(upstream.url);
    const answered = yield* post(proxy.url, bodyOf(PARENT));
    const reader = answered.body?.pipeThrough(new TextDecoderStream()).getReader();

    expect((yield* Effect.promise(async () => reader?.read()))?.value).toBe("data: first\n\n");
    finish();

    expect((yield* Effect.promise(async () => reader?.read()))?.value).toBe("data: last\n\n");
  }),
);

it.live("answers a bad gateway when the model's server cannot be reached", () =>
  Effect.gen(function* () {
    const url = yield* Effect.scoped(
      Effect.map(
        upstreamAnswering(() => {}),
        ({ url }) => url,
      ),
    );

    const proxy = yield* openAgySessionProxy(url);

    expect((yield* post(proxy.url, bodyOf(PARENT))).status).toBe(502);
  }),
);

it.live("answers a bad gateway where the base URL names a scheme it cannot forward to", () =>
  Effect.gen(function* () {
    const proxy = yield* openAgySessionProxy("ftp://127.0.0.1/gemini");

    expect((yield* post(proxy.url, bodyOf(PARENT))).status).toBe(502);
  }),
);
