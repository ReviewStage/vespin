import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { SdkHttpError, type StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { Effect, type Redacted, type Scope } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import { forwardMessage, mcpTransport, serviceFetch } from "./mcp-client.js";

type SdkServer = McpSdkServerConfigWithInstance["instance"];

function failureWords(cause: unknown): string {
  if (SdkHttpError.isInstance(cause)) return `The service answered ${cause.status}`;

  return HttpClientError.isHttpClientError(cause)
    ? "Service unreachable"
    : "The service's answer was no JSON-RPC";
}

export const openMcpRelay = Effect.fn("agent-runner/openMcpRelay")(function* (
  name: string,
  target: string,
  bearer: Redacted.Redacted,
): Effect.fn.Return<McpSdkServerConfigWithInstance, never, HttpClient.HttpClient | Scope.Scope> {
  const fetch = yield* serviceFetch;

  const remotes = yield* Effect.acquireRelease(
    Effect.sync(() => new Set<StreamableHTTPClientTransport>()),
    (opened) => Effect.promise(() => Promise.allSettled([...opened].map((each) => each.close()))),
  );

  const server: Pick<SdkServer, "connect"> = {
    connect: async (local) => {
      const remote = mcpTransport(target, bearer, fetch);
      remotes.add(remote);

      remote.onmessage = (message) => void local.send(message).catch(() => undefined);

      local.onmessage = (message) =>
        void forwardMessage(remote, message, failureWords)
          .then((failure) => (failure === undefined ? undefined : local.send(failure)))
          .catch(() => undefined);

      await remote.start();
      await local.start();
    },
  };

  // SAFETY: the SDK calls the instance's `connect` and nothing else of it
  // (0.3.304's `connectSdkMcpServer`), so a relay stands in for an McpServer.
  const instance = server as SdkServer;

  return { type: "sdk", name, instance };
});
