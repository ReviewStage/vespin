import { type ClientHttp2Session, connect, constants } from "node:http2";
import { Effect, Layer } from "effect";
import {
  APNS_REQUEST_TIMEOUT,
  type ApnsAnswer,
  type ApnsRequest,
  ApnsTransport,
  ApnsTransportFailure,
} from "./apns.js";

const { HTTP2_HEADER_METHOD, HTTP2_HEADER_PATH, HTTP2_HEADER_STATUS, NGHTTP2_CANCEL } = constants;

export const apnsHttp2Transport: Layer.Layer<ApnsTransport> = Layer.effect(
  ApnsTransport,
  Effect.gen(function* () {
    const sessions = new Map<string, ClientHttp2Session>();

    const sessionFor = (host: string): ClientHttp2Session => {
      const held = sessions.get(host);

      if (held !== undefined && !held.closed && !held.destroyed) return held;
      const session = connect(`https://${host}:443`);

      const forget = () => {
        if (sessions.get(host) === session) sessions.delete(host);
      };

      session.on("error", forget);
      session.on("goaway", forget);
      session.on("close", forget);
      sessions.set(host, session);

      return session;
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        for (const session of sessions.values()) session.close();
        sessions.clear();
      }),
    );

    const send = (request: ApnsRequest) =>
      Effect.callback<ApnsAnswer, ApnsTransportFailure>((resume) => {
        const stream = sessionFor(request.host).request({
          [HTTP2_HEADER_METHOD]: "POST",
          [HTTP2_HEADER_PATH]: request.path,
          ...request.headers,
        });

        let status = 0;
        const chunks: Buffer[] = [];
        stream.on("response", (headers) => {
          status = Number(headers[HTTP2_HEADER_STATUS] ?? 0);
        });
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.on("end", () =>
          resume(Effect.succeed({ status, body: Buffer.concat(chunks).toString("utf8") })),
        );
        stream.on("error", (cause: unknown) =>
          resume(
            Effect.fail(
              new ApnsTransportFailure({
                errorName: cause instanceof Error ? cause.name : undefined,
              }),
            ),
          ),
        );
        stream.end(request.body);

        return Effect.sync(() => stream.close(NGHTTP2_CANCEL));
      }).pipe(
        Effect.timeoutOrElse({
          duration: APNS_REQUEST_TIMEOUT,
          orElse: () => Effect.fail(new ApnsTransportFailure({ errorName: "Timeout" })),
        }),
      );

    return { send };
  }),
);
