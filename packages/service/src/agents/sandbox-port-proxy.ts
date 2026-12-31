import { createHash, createHmac, hkdfSync, randomUUID, timingSafeEqual } from "node:crypto";
import { posix } from "node:path";
import {
  type CommandAsk,
  type CommandRun,
  SANDBOX_PORT_AUTH,
  SANDBOX_ROUTED_PORT,
  type SandboxError,
  type SandboxRoute,
  type SandboxRunning,
  type SandboxService,
} from "@repo/sandbox";
import { Context, Data, Duration, Effect, Option, Redacted, Schema, type Scope } from "effect";
import { WebSocket } from "ws";
import { authSecrets } from "../auth/auth-deployment.js";
import { SANDBOX_BROWSER } from "./browser/sandbox-browser.js";
import { type CredentialFolder, ranWithCredentialFolder } from "./credential-folder.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "./sandbox-state-folder.js";

export const SANDBOX_SERVICE_PORT = {
  PROXY: SANDBOX_ROUTED_PORT,
  TUNNEL_BRIDGE: 9401,
  PREVIEW_RELAY: 9402,
  DESKTOP_BRIDGE: 9403,
  BROWSER_DEVTOOLS: SANDBOX_BROWSER.DEVTOOLS_PORT,
} as const;

const ROUTE_TOKEN_NAME = "route-token";

const SERVICE_PORTS: ReadonlySet<number> = new Set(Object.values(SANDBOX_SERVICE_PORT));

export const PORT_PROXY = {
  PORT: SANDBOX_SERVICE_PORT.PROXY,
  TARGET_HEADER: "x-vespin-port",
  MARK_HEADER: "x-vespin-port-proxy",
  AUTH_HEADER: "x-vespin-proxy-auth",
  APP_AUTH_HEADER: "x-vespin-app-authorization",
  ROUTE_AUTH_MARK_HEADER: "x-vespin-route-auth",
  STATE_DIRECTORY: `${SANDBOX_STATE_FOLDER}/port-proxy`,
  BEARER_FILE: `${SANDBOX_STATE_FOLDER}/port-proxy/bearer`,
  ROUTE_TOKEN_FILE: `${SANDBOX_STATE_FOLDER}/port-proxy/${ROUTE_TOKEN_NAME}`,
  ROUTE_SEAL_INFO: "vespin port-proxy route seal v1",
  BEARER_MODE: 0o600,
  BEARER_INFO: "vespin port-proxy bearer v1",
  WAIT_TENTHS: 50,
  KEEP_ALIVE: Duration.seconds(30),
  BEARER_BYTES: 32,
  OPEN_TIMEOUT: Duration.seconds(10),
} as const;

const PORT_PROXY_START_EXIT = { NOT_STARTED: 6 } as const;

const ROUTE_REFUSED: ReadonlySet<number> = new Set([401, 403]);

const KeptRoute = Schema.fromJsonString(
  Schema.Struct({ url: Schema.String, token: Schema.String, seal: Schema.String }),
);

const keptRouteOf = Schema.decodeUnknownOption(KeptRoute);

const keptRouteText = Schema.encodeSync(KeptRoute);

export const PORT_PROXY_SOURCE = `"use strict";
const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const fs = require("node:fs");
const [listen, bearerFile, mark] = process.argv.slice(-3).map(String);
const own = Number(listen);
const digest = (text) => crypto.createHash("sha256").update(text).digest();
const held = () => {
  try {
    const bearer = fs.readFileSync(bearerFile, "utf8").trim();
    return bearer === "" ? undefined : digest(bearer);
  } catch {
    return undefined;
  }
};
const admitted = (headers) => {
  const offered = headers["${PORT_PROXY.AUTH_HEADER}"];
  const bearer = held();
  return typeof offered === "string" && bearer !== undefined && crypto.timingSafeEqual(digest(offered), bearer);
};
const targetOf = (headers) => {
  const port = Number(headers["${PORT_PROXY.TARGET_HEADER}"]);
  return Number.isInteger(port) && port > 0 && port < 65536 && port !== own ? port : undefined;
};
const forwarded = (headers, port) => {
  const out = { ...headers, host: "127.0.0.1:" + port };
  if (out["${PORT_PROXY.ROUTE_AUTH_MARK_HEADER}"] !== undefined) {
    delete out.authorization;
    if (out["${PORT_PROXY.APP_AUTH_HEADER}"] !== undefined) out.authorization = out["${PORT_PROXY.APP_AUTH_HEADER}"];
  }
  delete out["${PORT_PROXY.APP_AUTH_HEADER}"];
  delete out["${PORT_PROXY.ROUTE_AUTH_MARK_HEADER}"];
  delete out["${PORT_PROXY.AUTH_HEADER}"];
  delete out["${PORT_PROXY.TARGET_HEADER}"];
  return out;
};
const MARKED = { "${PORT_PROXY.MARK_HEADER}": mark };
const said = (status) => "HTTP/1.1 " + status + " " + http.STATUS_CODES[status] + "\\r\\n${PORT_PROXY.MARK_HEADER}: " + mark + "\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n";
// Note that a paused sandbox wakes with its connections open and nobody at their far end, so the kernel probes a quiet one to learn that it is gone.
const server = http.createServer({ keepAlive: true, keepAliveInitialDelay: ${Duration.toMillis(PORT_PROXY.KEEP_ALIVE)} }, (request, response) => {
  const port = targetOf(request.headers);
  if (!admitted(request.headers)) return void response.writeHead(401, MARKED).end();
  if (port === undefined) return void response.writeHead(400, MARKED).end();
  const upstream = http.request(
    { host: "127.0.0.1", port, method: request.method, path: request.url, headers: forwarded(request.headers, port) },
    (answer) => {
      response.writeHead(answer.statusCode || 502, answer.headers);
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  response.on("close", () => {
    if (!response.writableFinished) upstream.destroy();
  });
  const leftMidBody = () => upstream.destroy();
  request.socket.once("close", leftMidBody);
  request.once("end", () => request.socket.off("close", leftMidBody));
  request.pipe(upstream);
});
server.on("clientError", (_failure, socket) => socket.destroy());
server.on("upgrade", (request, socket, head) => {
  socket.on("error", () => socket.destroy());
  const port = targetOf(request.headers);
  if (!admitted(request.headers)) return void socket.end(said(401));
  if (port === undefined) return void socket.end(said(400));
  const upstream = net.connect(port, "127.0.0.1");
  const drop = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.on("error", drop);
  socket.on("error", drop);
  upstream.on("close", drop);
  socket.on("close", drop);
  upstream.on("connect", () => {
    const lines = [request.method + " " + request.url + " HTTP/1.1"];
    for (const [name, value] of Object.entries(forwarded(request.headers, port))) {
      for (const one of Array.isArray(value) ? value : [value]) lines.push(name + ": " + one);
    }
    upstream.write(lines.join("\\r\\n") + "\\r\\n\\r\\n");
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
});
server.on("error", () => process.exit(1));
server.listen(own, "0.0.0.0");
`;

const SOURCE_HASH = createHash("sha256").update(PORT_PROXY_SOURCE).digest("hex").slice(0, 12);

const START_SCRIPT = [
  "set -u",
  'source="$1" hash="$2" port="$3" dir="$HOME/$4"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'mkdir -p "$dir" && chmod 700 "$dir"',
  'exec 9>"$dir/start.lock"',
  "flock -w 30 9 || exit",
  'if [ -n "$6" ]; then bearer="$6/$(id -un)/$5"; else bearer="$HOME/$5"; fi',
  '(umask 077 && mkdir -p "$(dirname "$bearer")")',
  'script="$dir/port-proxy-$hash.cjs"',
  'pid=$(cat "$dir/pid" 2>/dev/null)',
  `cmdline=$(tr '\\0' '\\n' <"/proc/$pid/cmdline" 2>/dev/null)`,
  `if ! printf '%s\\n' "$cmdline" | grep -qxF "$script" || ! printf '%s\\n' "$cmdline" | grep -qxF "$bearer"; then`,
  `  if printf '%s\\n' "$cmdline" | grep -q '/port-proxy-[0-9a-f]*\\.cjs$' && kill "$pid" 2>/dev/null; then`,
  "    tries=0",
  '    while kill -0 "$pid" 2>/dev/null && [ "$tries" -le 20 ]; do tries=$((tries + 1)); sleep 0.1; done',
  "  fi",
  '  rm -f "$dir"/port-proxy-*.cjs',
  `  printf '%s' "$source" >"$script"`,
  '  setsid node "$script" "$port" "$bearer" "$hash" >"$dir/proxy.log" 2>&1 </dev/null 9>&- &',
  '  pid="$!"',
  '  echo "$pid" >"$dir/pid"',
  "  tries=0",
  `  until kill -0 "$pid" 2>/dev/null && curl -s -o /dev/null -D - --max-time 1 "http://127.0.0.1:$port/" | tr -d '\\r' | grep -qixF "${PORT_PROXY.MARK_HEADER}: $hash"; do`,
  `    tries=$((tries + 1)); [ "$tries" -le ${PORT_PROXY.WAIT_TENTHS} ] || { echo 'the port proxy did not start' >&2; tail -n 20 "$dir/proxy.log" >&2; exit ${PORT_PROXY_START_EXIT.NOT_STARTED}; }`,
  "    sleep 0.1",
  "  done",
  "fi",
  `route=$(tr -d '\\n' 2>/dev/null <"$(dirname "$bearer")/${ROUTE_TOKEN_NAME}")`,
  `digest=$(chmod ${PORT_PROXY.BEARER_MODE.toString(8)} "$bearer" 2>/dev/null && sha256sum <"$bearer" | cut -d ' ' -f 1)`,
  `printf '%s\\n' "$route" "$digest" "$bearer"`,
].join("\n");

export class PortProxyRefused extends Data.TaggedError("PortProxyRefused")<{
  readonly status?: number;
  readonly detail: string;
}> {
  override get message(): string {
    return this.status === undefined
      ? `the sandbox's port proxy refused: ${this.detail}`
      : `the sandbox's port proxy refused with ${this.status}: ${this.detail}`;
  }
}

export const PortProxyKey = Context.Reference<Redacted.Redacted | undefined>(
  "@repo/service/PortProxyKey",
  { defaultValue: () => authSecrets(process.env).sessionSecret },
);

export interface PortProxy {
  readonly url: string;
  readonly bearer: Redacted.Redacted<string>;
  readonly routeToken: Redacted.Redacted<string> | undefined;
}

export type PortRouteLock = <A, E>(
  rotation: Effect.Effect<A, E>,
) => Effect.Effect<A, E | PortProxyRefused>;

function startPortProxy(folder: CredentialFolder): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      START_SCRIPT,
      "port-proxy",
      PORT_PROXY_SOURCE,
      SOURCE_HASH,
      String(PORT_PROXY.PORT),
      PORT_PROXY.STATE_DIRECTORY,
      PORT_PROXY.BEARER_FILE,
      folder.homes,
    ],
  };
}

const STANDING_PROXY = {
  OUTPUT_CHARS: 16_384,
  LINES: 3,
  DIGEST: /^(?:[0-9a-f]{64})?$/u,
  FOLDER: /^(?:\/[\w.-]+)+$/u,
} as const;

interface StandingProxy {
  readonly bearerFile: string;
  readonly bearerDigest: string;
  readonly keptRoute: string;
}

function standingProxyOf(run: CommandRun): StandingProxy | undefined {
  if (run.exitCode !== 0 || run.stdout.length > STANDING_PROXY.OUTPUT_CHARS) return undefined;

  const [keptRoute, bearerDigest, bearerFile] = run.stdout
    .trimEnd()
    .split("\n")
    .slice(-STANDING_PROXY.LINES);

  return keptRoute !== undefined &&
    bearerDigest !== undefined &&
    STANDING_PROXY.DIGEST.test(bearerDigest) &&
    bearerFile !== undefined &&
    STANDING_PROXY.FOLDER.test(bearerFile) &&
    bearerFile.endsWith(`/${PORT_PROXY.BEARER_FILE}`)
    ? { bearerFile, bearerDigest, keptRoute }
    : undefined;
}

function bearerStands(bearer: Redacted.Redacted<string>, digest: string): boolean {
  return createHash("sha256").update(Redacted.value(bearer)).digest("hex") === digest;
}

function portProxyBearer(
  key: Redacted.Redacted,
  running: SandboxRunning,
): Redacted.Redacted<string> {
  const derived = hkdfSync(
    "sha256",
    Redacted.value(key),
    JSON.stringify([running.name, running.running]),
    PORT_PROXY.BEARER_INFO,
    PORT_PROXY.BEARER_BYTES,
  );

  return Redacted.make(Buffer.from(derived).toString("base64url"));
}

function secretPlaced(staged: string, file: string): CommandAsk {
  return { command: "mv", args: ["-f", "--", staged, file] };
}

function stagedDropped(staged: string): CommandAsk {
  return { command: "rm", args: ["-f", "--", staged] };
}

function secretWritten(
  api: SandboxService,
  running: SandboxRunning,
  file: string,
  secret: string,
): Effect.Effect<void, SandboxError | PortProxyRefused> {
  const staged = `${file}.staged-${randomUUID()}`;

  return Effect.gen(function* () {
    yield* api.writeFiles(running, [
      {
        path: staged,
        contents: new TextEncoder().encode(secret),
        mode: PORT_PROXY.BEARER_MODE,
      },
    ]);

    const placed = yield* api.run(running, secretPlaced(staged, file));

    if (placed.exitCode !== 0) {
      return yield* new PortProxyRefused({ detail: "a secret was not put in place" });
    }
  }).pipe(Effect.onError(() => Effect.ignore(api.run(running, stagedDropped(staged)))));
}

function routeSeal(
  key: Redacted.Redacted,
  running: SandboxRunning,
  url: string,
  token: string,
): Buffer {
  const sealKey = hkdfSync(
    "sha256",
    Redacted.value(key),
    JSON.stringify([running.name, running.running]),
    PORT_PROXY.ROUTE_SEAL_INFO,
    PORT_PROXY.BEARER_BYTES,
  );

  return createHmac("sha256", Buffer.from(sealKey))
    .update(JSON.stringify([PORT_PROXY.PORT, url, token]))
    .digest();
}

function sealHolds(expected: Buffer, offered: string): boolean {
  const given = Buffer.from(offered, "base64url");

  return given.length === expected.length && timingSafeEqual(given, expected);
}

function sealedRoute(
  running: SandboxRunning,
  key: Redacted.Redacted,
  kept: string,
): Option.Option<SandboxRoute> {
  return Option.flatMap(keptRouteOf(kept), ({ url, token, seal }) =>
    sealHolds(routeSeal(key, running, url, token), seal)
      ? Option.some({ port: PORT_PROXY.PORT, url, token: Redacted.make(token) })
      : Option.none(),
  );
}

function keptRoute(
  api: SandboxService,
  running: SandboxRunning,
  routeFile: string,
  key: Redacted.Redacted,
): Effect.Effect<Option.Option<SandboxRoute>, SandboxError> {
  return Effect.map(api.run(running, { command: "cat", args: ["--", routeFile] }), (read) =>
    read.exitCode !== 0 ? Option.none() : sealedRoute(running, key, read.stdout.trim()),
  );
}

export function isRouteRefusal(answered: Response): boolean {
  return ROUTE_REFUSED.has(answered.status) && !answered.headers.has(PORT_PROXY.MARK_HEADER);
}

function routeRefused(
  route: SandboxRoute,
  bearer: Redacted.Redacted<string>,
): Effect.Effect<boolean> {
  return Effect.tryPromise((signal) =>
    fetch(route.url, {
      headers: portProxyHeaders({ url: route.url, bearer, routeToken: route.token }),
      redirect: "manual",
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(Duration.toMillis(PORT_PROXY.OPEN_TIMEOUT)),
      ]),
    }),
  ).pipe(
    Effect.map((answered) => {
      void answered.body?.cancel();

      return isRouteRefusal(answered);
    }),
    Effect.orElseSucceed(() => false),
  );
}

function tokenOf(route: Option.Option<SandboxRoute>): string | undefined {
  const token = Option.getOrUndefined(route)?.token;

  return token === undefined ? undefined : Redacted.value(token);
}

function admittedRoute(
  route: Option.Option<SandboxRoute>,
  bearer: Redacted.Redacted<string>,
): Effect.Effect<Option.Option<SandboxRoute>> {
  return Option.match(route, {
    onNone: () => Effect.succeedNone,
    onSome: (kept) =>
      Effect.map(routeRefused(kept, bearer), (refused) =>
        refused ? Option.none() : Option.some(kept),
      ),
  });
}

function tokenRoute(
  api: SandboxService,
  running: SandboxRunning,
  routeFile: string,
  seen: Option.Option<SandboxRoute>,
  key: Redacted.Redacted,
  bearer: Redacted.Redacted<string>,
  routeLocked: PortRouteLock,
): Effect.Effect<SandboxRoute, SandboxError | PortProxyRefused> {
  return Effect.gen(function* () {
    const admitted = yield* admittedRoute(seen, bearer);

    if (Option.isSome(admitted)) return admitted.value;

    return yield* routeLocked(
      Effect.gen(function* () {
        const now = yield* keptRoute(api, running, routeFile, key);
        const rotatedElsewhere = tokenOf(now) === tokenOf(seen) ? Option.none() : now;
        const standing = yield* admittedRoute(rotatedElsewhere, bearer);

        if (Option.isSome(standing)) return standing.value;

        const minted = yield* api.route(running, PORT_PROXY.PORT);

        if (minted.token === undefined) {
          return yield* new PortProxyRefused({ detail: "the private route came without a token" });
        }

        yield* secretWritten(
          api,
          running,
          routeFile,
          keptRouteText({
            url: minted.url,
            token: Redacted.value(minted.token),
            seal: routeSeal(key, running, minted.url, Redacted.value(minted.token)).toString(
              "base64url",
            ),
          }),
        );

        return minted;
      }),
    );
  });
}

export function isSandboxServicePort(port: number): boolean {
  return SERVICE_PORTS.has(port);
}

export function openPortProxy(
  api: SandboxService,
  running: SandboxRunning,
  routeLocked: PortRouteLock,
): Effect.Effect<PortProxy, SandboxError | PortProxyRefused> {
  return Effect.gen(function* () {
    const key = yield* PortProxyKey;

    if (key === undefined) {
      return yield* new PortProxyRefused({ detail: "the service holds no key for its bearer" });
    }

    const standing = standingProxyOf(yield* ranWithCredentialFolder(api, running, startPortProxy));

    if (standing === undefined) {
      return yield* new PortProxyRefused({ detail: "the proxy did not start" });
    }

    const { bearerFile, bearerDigest, keptRoute: kept } = standing;
    const bearer = portProxyBearer(key, running);

    if (!bearerStands(bearer, bearerDigest)) {
      yield* secretWritten(api, running, bearerFile, Redacted.value(bearer));
    }

    const route =
      api.portAuth === SANDBOX_PORT_AUTH.TOKEN_RETURNED_ONCE
        ? yield* tokenRoute(
            api,
            running,
            posix.join(posix.dirname(bearerFile), ROUTE_TOKEN_NAME),
            sealedRoute(running, key, kept),
            key,
            bearer,
            routeLocked,
          )
        : yield* api.route(running, PORT_PROXY.PORT);

    return { url: route.url, bearer, routeToken: route.token };
  });
}

export function portProxyHeaders(proxy: PortProxy, port?: number) {
  return {
    [PORT_PROXY.AUTH_HEADER]: Redacted.value(proxy.bearer),
    ...(port === undefined ? undefined : { [PORT_PROXY.TARGET_HEADER]: String(port) }),
    ...(proxy.routeToken === undefined
      ? undefined
      : {
          authorization: `Bearer ${Redacted.value(proxy.routeToken)}`,
          [PORT_PROXY.ROUTE_AUTH_MARK_HEADER]: "1",
        }),
  };
}

export function proxiedOver<V>(
  caller: Readonly<Record<string, V>>,
  proxied: Readonly<Record<string, string>>,
) {
  const {
    [PORT_PROXY.APP_AUTH_HEADER]: _sent,
    [PORT_PROXY.ROUTE_AUTH_MARK_HEADER]: _marked,
    ...kept
  } = caller;

  const appAuthorization = caller.authorization;

  const moved =
    PORT_PROXY.ROUTE_AUTH_MARK_HEADER in proxied && appAuthorization !== undefined
      ? { [PORT_PROXY.APP_AUTH_HEADER]: appAuthorization }
      : undefined;

  return { ...kept, ...moved, ...proxied };
}

function proxyAddress(
  proxy: PortProxy,
  path: string,
  scheme: "http" | "ws",
): Effect.Effect<URL, PortProxyRefused> {
  return Effect.suspend(() => {
    const address = new URL(path, proxy.url);

    if (address.origin !== new URL(proxy.url).origin) {
      return Effect.fail(new PortProxyRefused({ detail: "the path left the proxy's origin" }));
    }

    if (scheme === "ws") address.protocol = address.protocol === "https:" ? "wss:" : "ws:";

    return Effect.succeed(address);
  });
}

export function proxyFetch(
  proxy: PortProxy,
  port: number,
  path: string,
): Effect.Effect<Response, PortProxyRefused> {
  return Effect.flatMap(proxyAddress(proxy, path, "http"), (address) =>
    Effect.tryPromise({
      try: (signal) =>
        fetch(address, {
          headers: portProxyHeaders(proxy, port),
          redirect: "manual",
          signal,
        }),
      catch: () => new PortProxyRefused({ detail: "the request failed" }),
    }),
  );
}

function openedSocket(
  proxy: PortProxy,
  port: number,
  address: URL,
): Effect.Effect<WebSocket, PortProxyRefused> {
  return Effect.callback<WebSocket, PortProxyRefused>((resume) => {
    const socket = new WebSocket(address, {
      headers: portProxyHeaders(proxy, port),
      handshakeTimeout: Duration.toMillis(PORT_PROXY.OPEN_TIMEOUT),
    });

    socket.once("open", () => {
      socket.pause();
      resume(Effect.succeed(socket));
    });
    socket.once("unexpected-response", (_request, response) => {
      socket.terminate();
      resume(
        Effect.fail(
          new PortProxyRefused({
            ...(response.statusCode === undefined ? undefined : { status: response.statusCode }),
            detail: "the upgrade was refused",
          }),
        ),
      );
    });
    socket.once("error", () =>
      resume(Effect.fail(new PortProxyRefused({ detail: "the socket failed" }))),
    );

    return Effect.sync(() => socket.terminate());
  });
}

export function proxySocket(
  proxy: PortProxy,
  port: number,
  path: string,
): Effect.Effect<WebSocket, PortProxyRefused, Scope.Scope> {
  return Effect.flatMap(proxyAddress(proxy, path, "ws"), (address) =>
    Effect.acquireRelease(openedSocket(proxy, port, address), (open) =>
      Effect.sync(() => open.close()),
    ),
  );
}

export function proxyRequest(
  proxy: PortProxy,
  port: number,
  path: string,
  init: RequestInit & { readonly duplex?: "half" },
): Effect.Effect<Response, PortProxyRefused> {
  return Effect.flatMap(proxyAddress(proxy, path, "http"), (address) => {
    const headers = new Headers(
      proxiedOver(Object.fromEntries(new Headers(init.headers)), portProxyHeaders(proxy, port)),
    );

    return Effect.tryPromise({
      try: (signal) => fetch(address, { ...init, headers, redirect: "manual", signal }),
      catch: () => new PortProxyRefused({ detail: "the request failed" }),
    });
  });
}
