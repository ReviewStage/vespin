import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gunzipSync } from "node:zlib";
import { Effect } from "effect";

const TRACE_ID = "4f1d2c3b4a5968778695a4b3c2d1e0f1";

export const SENTRY_TRACE = `${TRACE_ID}-1a2b3c4d5e6f7a8b-1`;

export interface SentSpan {
  readonly name: string;
  readonly traceId: string;
  readonly end: number;
  readonly status: string;
  readonly attributes: Readonly<
    Partial<Record<"input_tokens" | "tool" | "tool_reached" | "harness_version", string | number>>
  >;
}

interface StreamedSpan {
  readonly name: string;
  readonly trace_id: string;
  readonly end_timestamp: number;
  readonly status: string;
  readonly attributes?: Readonly<Record<string, { readonly value: string | number }>>;
}

function sentSpansOf(envelope: string): readonly SentSpan[] {
  return envelope
    .split("\n")
    .filter((line) => line.startsWith('{"version":2,"items":'))
    .flatMap((line) =>
      JSON.parse(line).items.map((span: StreamedSpan) => ({
        name: span.name,
        traceId: span.trace_id,
        end: span.end_timestamp,
        status: span.status,
        attributes: Object.fromEntries(
          Object.entries(span.attributes ?? {}).map(([key, { value }]) => [key, value]),
        ),
      })),
    );
}

export function sentSpan(spans: readonly SentSpan[], name: string): SentSpan | undefined {
  return spans.find((span) => span.name === name && span.traceId === TRACE_ID);
}

export const fakeSentry = Effect.acquireRelease(
  Effect.callback<{ readonly dsn: string; readonly spans: SentSpan[]; readonly server: Server }>(
    (resume) => {
      const spans: SentSpan[] = [];

      const server = createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on("data", (chunk: Buffer) => chunks.push(chunk));
        request.on("end", () => {
          const body = Buffer.concat(chunks);
          const bytes = request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body;
          spans.push(...sentSpansOf(bytes.toString("utf8")));
          response.end("{}");
        });
      });

      server.listen(0, "127.0.0.1", () => {
        // SAFETY: a server listening on a TCP port answers its address as one.
        const { port } = server.address() as AddressInfo;
        resume(Effect.succeed({ dsn: `http://public@127.0.0.1:${port}/1`, spans, server }));
      });
    },
  ),
  (sentry) => Effect.sync(() => sentry.server.close()),
);
