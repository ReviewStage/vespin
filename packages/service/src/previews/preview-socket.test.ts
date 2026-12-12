import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { it } from "@effect/vitest";
import { PAGE_SANDBOX_ORIGIN } from "@repo/features/page-frame";
import { Effect, Redacted } from "effect";
import { expect } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { PORT_PROXY } from "../agents/sandbox-port-proxy.js";
import { PREVIEW_ORIGIN_HEADER } from "../agents/terminal/preview-relay.js";
import { RELAY_UPGRADE_STATUS } from "../http/relay-upgrade.js";
import type { PageSandbox } from "../pages/page-links.js";
import {
  mintPreviewSession,
  PREVIEW_LINK,
  PREVIEW_NAME_KIND,
  type PreviewName,
  previewLabel,
  previewOrigin,
} from "./preview-links.js";
import { previewSocketServer, standPreviewSocket } from "./preview-socket.js";

const SANDBOX: PageSandbox = {
  origin: PAGE_SANDBOX_ORIGIN,
  key: Redacted.make("synthetic-page-link-key-for-tests-only-0000"),
  appOrigins: ["https://tryluke.dev"],
};

const MEMBER = { userId: "user-ada", agentId: "0f8fad5b-d9cb-469f-a165-70867728950e" };

const NAME: PreviewName = { kind: PREVIEW_NAME_KIND.AGENT, agentId: MEMBER.agentId };

const SIBLING_ORIGIN = "https://acme-7-abcdef.vespin.page";

const listening = (server: http.Server) =>
  Effect.acquireRelease(
    Effect.promise(async () => {
      server.listen(0, "127.0.0.1");
      await once(server, "listening");

      // SAFETY: a listening TCP server answers its bound address as AddressInfo, never a pipe path.
      return (server.address() as AddressInfo).port;
    }),
    () =>
      Effect.sync(() => {
        server.closeAllConnections();
        server.close();
      }),
  );

const devServer = Effect.gen(function* () {
  const asked: { url: string | undefined; headers: http.IncomingHttpHeaders }[] = [];
  const server = http.createServer((_request, response) => response.writeHead(200).end());
  const sockets = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket, head) => {
    asked.push({ url: request.url, headers: request.headers });
    sockets.handleUpgrade(request, socket, head, (webSocket) => {
      webSocket.on("message", (data) => webSocket.send(`echo ${String(data)}`));
    });
  });

  const port = yield* listening(server);

  return { asked, url: `http://127.0.0.1:${port}` };
});

const standing = (upstream: string) =>
  Effect.gen(function* () {
    const relay = previewSocketServer();
    const port = yield* listening(relay.server);
    yield* standPreviewSocket({
      server: relay,
      sandbox: SANDBOX,
      upstream: () =>
        Effect.succeed({ url: upstream, headers: { [PORT_PROXY.TARGET_HEADER]: "9402" } }),
    });

    return port;
  });

const upgraded = (port: number, headers: Readonly<Record<string, string>>) =>
  Effect.callback<{ readonly refused: number } | { readonly echoed: string }>((resume) => {
    const carried = new URLSearchParams({ [PREVIEW_LINK.SOCKET_PATH_QUERY]: "_next/hmr" });
    const url = `ws://127.0.0.1:${port}${PREVIEW_LINK.SOCKET_PATH}?${carried}&id=7`;

    const socket = new WebSocket(url, {
      headers: { host: `${previewLabel(NAME)}.vespin.page`, ...headers },
    });

    socket.once("unexpected-response", (_request, response) => {
      resume(Effect.succeed({ refused: response.statusCode ?? 0 }));
      socket.terminate();
    });
    socket.once("open", () => socket.send("ping"));
    socket.once("message", (data) => {
      resume(Effect.succeed({ echoed: String(data) }));
      socket.close();
    });
    socket.on("error", () => undefined);

    return Effect.sync(() => socket.terminate());
  });

it.effect(
  "a signed-in member's page upgrades through to the dev server's socket, which hears the preview's origin, and a page without the session or of a sibling preview is refused",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const server = yield* devServer;
        const port = yield* standing(server.url);
        const origin = previewOrigin(SANDBOX, NAME);
        const session = mintPreviewSession(SANDBOX, MEMBER, 0);
        const cookie = `${PREVIEW_LINK.COOKIE}=${session}; theme=dark`;

        assert.deepEqual(yield* upgraded(port, { origin, cookie, constructor: "kept" }), {
          echoed: "echo ping",
        });
        assert.equal(server.asked.length, 1);
        assert.equal(server.asked[0]?.url, "/_next/hmr?id=7");
        assert.equal(server.asked[0]?.headers[PREVIEW_ORIGIN_HEADER], origin);
        assert.equal(server.asked[0]?.headers.cookie, "theme=dark");
        assert.equal(server.asked[0]?.headers.constructor, "kept");
        assert.equal(server.asked[0]?.headers[PORT_PROXY.TARGET_HEADER], "9402");

        assert.deepEqual(yield* upgraded(port, { origin }), {
          refused: RELAY_UPGRADE_STATUS.UNAUTHORIZED,
        });
        assert.deepEqual(yield* upgraded(port, { origin: SIBLING_ORIGIN, cookie }), {
          refused: RELAY_UPGRADE_STATUS.FORBIDDEN,
        });
        assert.equal(server.asked.length, 1, "no refused page reached the dev server");
      }),
    ),
);

it.effect("a malformed request target is refused with 404 instead of dropping the socket", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const server = yield* devServer;
      const port = yield* standing(server.url);

      const response = yield* Effect.callback<string>((resume) => {
        const request = http.request({
          host: "127.0.0.1",
          port,
          path: "//[",
          headers: {
            host: `${previewLabel(NAME)}.vespin.page`,
            connection: "Upgrade",
            upgrade: "websocket",
          },
        });

        request.on("response", (res) => {
          res.resume();
          resume(Effect.succeed(String(res.statusCode)));
        });
        request.on("error", (err) => resume(Effect.succeed(err.message)));
        request.end();

        return Effect.sync(() => request.destroy());
      });

      expect(response).toBe(String(RELAY_UPGRADE_STATUS.NOT_FOUND));
    }),
  ),
);
