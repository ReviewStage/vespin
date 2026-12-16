import http, { type IncomingMessage, type OutgoingHttpHeaders } from "node:http";
import https from "node:https";
import type { Duplex } from "node:stream";
import { Clock, Duration, Effect, FiberSet, type Scope } from "effect";
import { proxiedOver } from "../agents/sandbox-port-proxy.js";
import { PREVIEW_ORIGIN_HEADER } from "../agents/terminal/preview-relay.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  RELAY_UPGRADE_STATUS,
  type RelayServer,
  refuseUpgrade,
  relayRequestUrl,
  relayServer,
} from "../http/relay-upgrade.js";
import type { PageSandbox } from "../pages/page-links.js";
import {
  cookiesBesidePreview,
  PREVIEW_LINK,
  type PreviewMember,
  type PreviewName,
  previewCookieOf,
  previewNameOfHost,
  previewOrigin,
  readPreviewSession,
} from "./preview-links.js";

const DROPPED_UPGRADE_HEADERS: ReadonlySet<string> = new Set([
  "host",
  "cookie",
  "keep-alive",
  "transfer-encoding",
  "content-length",
  PREVIEW_ORIGIN_HEADER,
]);

const HANDSHAKE_DEADLINE = Duration.seconds(30);

export type PreviewUpstream =
  | { readonly url: string; readonly headers: Readonly<Record<string, string>> }
  | { readonly status: number };

interface PreviewUpgrade {
  readonly name: PreviewName;
  readonly member: PreviewMember;
  readonly origin: string;
  readonly asked: string;
}

function askedPathOf(url: string | undefined): string | undefined {
  const parsed = relayRequestUrl(url);

  if (parsed === null) return undefined;
  const marker = `${PREVIEW_LINK.SOCKET_PATH_QUERY}=`;
  const parts = parsed.search.slice(1).split("&");
  const carried = parts.find((part) => part.startsWith(marker));

  if (carried === undefined) return undefined;
  const rest = parts.filter((part) => part !== "" && !part.startsWith(marker));
  const path = `/${new URLSearchParams(carried).get(PREVIEW_LINK.SOCKET_PATH_QUERY) ?? ""}`;

  return rest.length === 0 ? path : `${path}?${rest.join("&")}`;
}

function admitPreviewUpgrade(
  sandbox: PageSandbox,
  request: IncomingMessage,
  now: number,
): PreviewUpgrade | { readonly status: number } {
  const asked = askedPathOf(request.url);
  const name = previewNameOfHost(sandbox, request.headers.host ?? "");

  if (asked === undefined || name === undefined) return { status: RELAY_UPGRADE_STATUS.NOT_FOUND };
  const origin = previewOrigin(sandbox, name);

  if (request.headers.origin !== origin) return { status: RELAY_UPGRADE_STATUS.FORBIDDEN };

  const member = readPreviewSession(
    sandbox,
    previewCookieOf(request.headers.cookie ?? "") ?? "",
    now,
  );

  if (member === undefined) return { status: RELAY_UPGRADE_STATUS.UNAUTHORIZED };

  return { name, member, origin, asked };
}

function upstreamHeaders(request: IncomingMessage, origin: string): OutgoingHttpHeaders {
  const headers = new Map<string, string[]>();

  for (let at = 0; at < request.rawHeaders.length; at += 2) {
    const name = (request.rawHeaders[at] ?? "").toLowerCase();
    const value = request.rawHeaders[at + 1] ?? "";

    if (DROPPED_UPGRADE_HEADERS.has(name)) continue;
    headers.set(name, [...(headers.get(name) ?? []), value]);
  }

  const cookies = cookiesBesidePreview(request.headers.cookie ?? "");

  return {
    ...Object.fromEntries(headers),
    ...(cookies !== undefined && { cookie: cookies }),
    [PREVIEW_ORIGIN_HEADER]: origin,
  };
}

function switchingHead(answer: IncomingMessage): string {
  const lines = [`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage ?? ""}`];

  for (let at = 0; at < answer.rawHeaders.length; at += 2) {
    lines.push(`${answer.rawHeaders[at]}: ${answer.rawHeaders[at + 1]}`);
  }

  return `${lines.join("\r\n")}\r\n\r\n`;
}

const passedThrough = (
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  upgrade: PreviewUpgrade,
  upstream: Extract<PreviewUpstream, { readonly url: string }>,
) =>
  Effect.callback<void>((resume) => {
    const routeOrigin = new URL(upstream.url).origin;
    const target = new URL(`${routeOrigin}${upgrade.asked}`);

    if (target.origin !== routeOrigin) {
      refuseUpgrade(socket, RELAY_UPGRADE_STATUS.NOT_FOUND);
      resume(Effect.void);

      return;
    }

    let ended = false;

    const end = (status?: number) => {
      clearTimeout(deadline);

      if (ended) return;
      ended = true;

      if (status !== undefined) refuseUpgrade(socket, status);
      resume(Effect.void);
    };

    const client = target.protocol === "https:" ? https : http;

    const asking = client.request(target, {
      method: request.method,
      headers: proxiedOver(upstreamHeaders(request, upgrade.origin), upstream.headers),
    });

    const deadline = setTimeout(() => {
      end(HOSTED_HTTP_STATUS.BAD_GATEWAY);
      asking.destroy();
    }, Duration.toMillis(HANDSHAKE_DEADLINE));

    asking.on("upgrade", (answer, through, answeredHead) => {
      clearTimeout(deadline);

      if (socket.destroyed) {
        through.destroy();
        end();

        return;
      }

      socket.write(switchingHead(answer));

      if (answeredHead.length > 0) socket.write(answeredHead);

      if (head.length > 0) through.write(head);
      through.on("error", () => socket.destroy());
      through.on("close", () => {
        if (!through.readableEnded || socket.writableFinished) socket.destroy();
        else socket.once("finish", () => socket.destroy());
        end();
      });
      socket.on("close", () => through.destroy());
      through.pipe(socket);
      socket.pipe(through);
    });

    asking.on("response", (answer) => {
      answer.resume();
      end(answer.statusCode ?? HOSTED_HTTP_STATUS.BAD_GATEWAY);
    });

    asking.on("error", () => end(HOSTED_HTTP_STATUS.BAD_GATEWAY));
    socket.on("close", () => {
      asking.destroy();
      end();
    });
    asking.end();

    return Effect.sync(() => {
      clearTimeout(deadline);
      asking.destroy();
      socket.destroy();
    });
  });

export function previewSocketServer(): RelayServer {
  return relayServer(PREVIEW_LINK.SOCKET_PATH);
}

export interface PreviewSocketOptions {
  readonly server: RelayServer;
  readonly sandbox: PageSandbox | undefined;
  readonly upstream: (name: PreviewName, member: PreviewMember) => Effect.Effect<PreviewUpstream>;
}

export function standPreviewSocket(
  options: PreviewSocketOptions,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const fibers = yield* FiberSet.make<void>();
    const fork = yield* FiberSet.runtime(fibers)();
    const { sandbox } = options;

    const connection = (request: IncomingMessage, socket: Duplex, head: Buffer) =>
      Effect.gen(function* () {
        if (sandbox === undefined) {
          refuseUpgrade(socket, RELAY_UPGRADE_STATUS.NOT_FOUND);

          return;
        }

        const upgrade = admitPreviewUpgrade(sandbox, request, yield* Clock.currentTimeMillis);

        if ("status" in upgrade) {
          refuseUpgrade(socket, upgrade.status);

          return;
        }

        const upstream = yield* options.upstream(upgrade.name, upgrade.member);

        if ("status" in upstream) {
          refuseUpgrade(socket, upstream.status);

          return;
        }

        yield* passedThrough(request, socket, head, upgrade, upstream);
      });

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        options.server.serve((request, socket, head) => {
          fork(connection(request, socket, head));
        }),
      ),
      () => Effect.sync(() => options.server.serve(undefined)),
    );
  });
}
