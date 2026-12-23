import {
  Client,
  type FetchLike,
  isJSONRPCRequest,
  type JSONRPCMessage,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { fetchThrough } from "@repo/wire/effect";
import { Effect, Redacted } from "effect";
import * as HttpClient from "effect/http/HttpClient";

const JSON_RPC_INTERNAL_ERROR = -32603;

const CLIENT_INFO = { name: "vespin-agent-runner", version: "1.0.0" } as const;

export const serviceFetch = Effect.gen(function* () {
  return fetchThrough(yield* HttpClient.HttpClient, yield* Effect.context<never>());
});

export function mcpTransport(url: string, bearer: Redacted.Redacted, fetch: FetchLike) {
  return new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${Redacted.value(bearer)}` } },
    fetch,
  });
}

export async function forwardMessage(
  remote: StreamableHTTPClientTransport,
  message: JSONRPCMessage,
  wordsOf: (cause: unknown) => string,
): Promise<JSONRPCMessage | undefined> {
  try {
    await remote.send(message);

    return undefined;
  } catch (cause) {
    if (!isJSONRPCRequest(message)) return undefined;

    return {
      jsonrpc: "2.0",
      id: message.id,
      error: { code: JSON_RPC_INTERNAL_ERROR, message: wordsOf(cause) },
    };
  }
}

export const openMcpClient = Effect.fn("agent-runner/openMcpClient")(function* (
  url: string,
  bearer: Redacted.Redacted,
) {
  const fetch = yield* serviceFetch;

  const client = yield* Effect.acquireRelease(
    Effect.sync(() => new Client(CLIENT_INFO)),
    (opened) => Effect.promise(() => opened.close().catch(() => undefined)),
  );

  yield* Effect.tryPromise((signal) =>
    client.connect(mcpTransport(url, bearer, fetch), { signal }),
  );

  return client;
});
