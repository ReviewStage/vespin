import { readFileSync } from "node:fs";
import { createServer, IncomingMessage, type Server } from "node:http";
import { createRequire, registerHooks } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  NodeHttpServer,
  NodeHttpServerRequest,
  NodeRuntime,
  NodeServices,
} from "@effect/platform-node";
import { AUTH_DEPLOYMENT_ENVIRONMENT } from "@repo/service/auth/auth-deployment";
import { localServerRefusal } from "@repo/service/local/local-server-guard";
import {
  CRON_ENVIRONMENT,
  MAINTENANCE_RECONCILE,
  MAINTENANCE_RECONCILE_PATH,
  MAINTENANCE_SWEEP,
  MAINTENANCE_SWEEP_PATH,
} from "@repo/service/maintenance/maintenance-bounds";
import type { Route } from "@repo/service/route";
import {
  Config,
  ConfigProvider,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  type PlatformError,
  Redacted,
  Schedule,
  Schema,
} from "effect";
import {
  HttpEffect,
  type HttpPlatform,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { createServer as createViteServer, type InlineConfig, type ViteDevServer } from "vite";
import type { LocalDeployment } from "../server/local-deployment.js";

const WEB = join(import.meta.dirname, "..");

const LOOPBACK = "127.0.0.1";

const DEFAULT_PORT = 5173;

const PORT_FLAG = "--port";

const BUILT_PAGES_FLAG = "--built-pages";

const ENV = {
  PORT: "PORT",
  BUILT_PAGES: "LOCAL_SERVER_BUILT_PAGES",
  AUTH_URL: AUTH_DEPLOYMENT_ENVIRONMENT.PRODUCTION_URL,
  CRON_SECRET: CRON_ENVIRONMENT.CRON_SECRET,
} as const;

const STATUS = { NOT_FOUND: 404, SERVER_ERROR: 500 } as const;

const RAW_QUERY = "?raw";

const WASM_EXTENSION = ".wasm";

const SHUTDOWN_GRACE = Duration.seconds(1);

const CONFIG_LOADER = "runner";

const VITE: InlineConfig = {
  root: WEB,
  configLoader: CONFIG_LOADER,
  server: { middlewareMode: true, ws: false },
};

const BUILT_PAGES = join(WEB, ".build", "local-pages");

const VITE_BIN = join(
  dirname(createRequire(import.meta.url).resolve("vite/package.json")),
  "bin",
  "vite.js",
);

const BUILD_HEAP = "--max-old-space-size=4096";

const PAGE = { INDEX: "index.html", NOT_FOUND: "404.html" } as const;

class LocalServerRefused extends Schema.TaggedError<LocalServerRefused>()("LocalServerRefused", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

function flagsProvider(argv: readonly string[]): ConfigProvider.ConfigProvider {
  const flag = argv.indexOf(PORT_FLAG);
  const port = flag === -1 ? undefined : argv[flag + 1];

  const flags: Record<string, string> = {};

  if (port !== undefined) flags[ENV.PORT] = port;

  if (argv.includes(BUILT_PAGES_FLAG)) flags[ENV.BUILT_PAGES] = "true";

  return ConfigProvider.fromEnvRecord(flags);
}

function answerRawImports(): void {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith(WASM_EXTENSION)) {
        const bytes = readFileSync(fileURLToPath(url)).toString("base64");

        return {
          format: "module",
          shortCircuit: true,
          source: `export default Uint8Array.from(atob(${JSON.stringify(bytes)}), (c) => c.charCodeAt(0));`,
        };
      }

      if (!url.endsWith(RAW_QUERY)) return nextLoad(url, context);
      const text = readFileSync(fileURLToPath(url), "utf8");

      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${JSON.stringify(text)};`,
      };
    },
  });
}

async function localRoutes(): Promise<ReadonlyMap<string, Route>> {
  const [{ auth }, { DEMO_DEAN }, { LOCAL_SIGN_IN_PATH, localSignIn }] = await Promise.all([
    import("@repo/service/auth/auth"),
    import("@repo/service/demo/demo-seed"),
    import("../server/local-sign-in.js"),
  ]);

  return new Map([[LOCAL_SIGN_IN_PATH, localSignIn(auth, DEMO_DEAN.id)]]);
}

function page(
  vite: ViteDevServer,
  request: HttpServerRequest.HttpServerRequest,
  served: URL,
): Effect.Effect<HttpServerResponse.HttpServerResponse> {
  return Effect.callback((resume) => {
    const incoming = NodeHttpServerRequest.toIncomingMessage(request);
    const outgoing = NodeHttpServerRequest.toServerResponse(request);
    incoming.url = `${served.pathname}${served.search}`;
    outgoing.once("close", () => resume(Effect.succeed(HttpServerResponse.empty())));
    vite.middlewares(incoming, outgoing, (cause?: unknown) => {
      outgoing.statusCode = cause === undefined ? STATUS.NOT_FOUND : STATUS.SERVER_ERROR;
      outgoing.end();
    });
  });
}

const builtFile = Effect.fnUntraced(function* (directory: string, pathname: string) {
  const fs = yield* FileSystem.FileSystem;
  const decoded = Option.liftThrowable(decodeURIComponent)(pathname);

  const named = Option.filter(
    Option.map(decoded, (path) => resolve(directory, `.${path}`)),
    (path) => path === directory || path.startsWith(`${directory}${sep}`),
  );

  if (Option.isNone(named)) return Option.none<string>();

  const info = yield* Effect.option(fs.stat(named.value));

  const file =
    Option.isSome(info) && info.value.type === "Directory"
      ? join(named.value, PAGE.INDEX)
      : named.value;

  const found = yield* Effect.option(fs.stat(file));

  return Option.isSome(found) && found.value.type === "File" ? Option.some(file) : Option.none();
});

function builtPage(directory: string, served: URL) {
  return Effect.flatMap(builtFile(directory, served.pathname), (file) =>
    Option.isSome(file)
      ? HttpServerResponse.file(file.value)
      : HttpServerResponse.file(join(directory, PAGE.NOT_FOUND), { status: STATUS.NOT_FOUND }),
  );
}

const buildPages = Effect.fnUntraced(function* (directory: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const exitCode = yield* spawner.exitCode(
    ChildProcess.make(
      process.execPath,
      [
        BUILD_HEAP,
        VITE_BIN,
        "build",
        "--configLoader",
        CONFIG_LOADER,
        "--outDir",
        directory,
        "--emptyOutDir",
        "--logLevel",
        "error",
      ],
      { cwd: WEB, stdin: "ignore", stdout: "inherit", stderr: "inherit" },
    ),
  );

  if (exitCode !== 0) {
    return yield* new LocalServerRefused({ reason: `The pages' build exited ${exitCode}` });
  }
});

type Pages = (
  request: HttpServerRequest.HttpServerRequest,
  served: URL,
) => Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  PlatformError.PlatformError,
  FileSystem.FileSystem | HttpPlatform.HttpPlatform
>;

function sitePages(built: boolean) {
  if (built) {
    const fromBuild: Pages = (_request, served) => builtPage(BUILT_PAGES, served);

    return Effect.as(buildPages(BUILT_PAGES), fromBuild);
  }

  return Effect.map(
    Effect.acquireRelease(
      Effect.promise(() => createViteServer(VITE)),
      (server) => Effect.promise(() => server.close()),
    ),
    (vite): Pages =>
      (request, served) =>
        page(vite, request, served),
  );
}

interface LocalSite {
  readonly local: ReadonlyMap<string, Route>;
  readonly deployment: LocalDeployment;
  readonly pageOf: (pathname: string) => string;
  readonly pages: Pages;
}

function answer(origin: string, site: LocalSite) {
  return Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const asked = new URL(request.url, origin);
    const own = site.local.get(asked.pathname);

    if (own !== undefined) return yield* HttpEffect.fromWebHandler(own.fetch);

    if (site.deployment.answers(asked.pathname)) {
      return yield* HttpEffect.fromWebHandler(site.deployment.fetch);
    }

    const served = new URL(asked);
    served.pathname = site.pageOf(asked.pathname);

    return yield* site.pages(request, served);
  });
}

function routingUpgrades(upgrades: ReadonlyMap<string, Server>): Server {
  const server = createServer();
  const emit = server.emit.bind(server);

  // SAFETY: the replacement takes every event `emit` does and hands each on with the arguments it came with, so its overloads still hold.
  server.emit = ((event: string | symbol, ...args: Array<unknown>) => {
    const [request] = args;

    const pathname =
      event === "upgrade" && request instanceof IncomingMessage
        ? new URL(request.url ?? "/", `http://${LOOPBACK}`).pathname
        : undefined;

    const target = pathname === undefined ? undefined : upgrades.get(pathname);

    return target === undefined ? emit(event, ...args) : target.emit(event, ...args);
  }) as Server["emit"];

  return server;
}

function calledOnSchedule(
  deployment: LocalDeployment,
  origin: string,
  secret: Redacted.Redacted,
  scheduled: { readonly path: string; readonly crontab: string },
) {
  const sweep = Effect.tryPromise(async () => {
    const answered = await deployment.fetch(
      new Request(new URL(scheduled.path, origin), {
        headers: { authorization: `Bearer ${Redacted.value(secret)}` },
      }),
    );

    await answered.body?.cancel();

    return answered.status;
  }).pipe(
    Effect.flatMap((status) =>
      status < 300
        ? Effect.void
        : Effect.logWarning(`The scheduled ${scheduled.path} answered ${status}`),
    ),
    Effect.catch((error) => Effect.logWarning(`The scheduled ${scheduled.path} failed`, error)),
  );

  return Effect.repeat(sweep, Schedule.cron(scheduled.crontab)).pipe(Effect.orDie);
}

const program = Effect.gen(function* () {
  const refusal = localServerRefusal(process.env);

  if (refusal !== undefined) return yield* new LocalServerRefused({ reason: refusal });
  const port = yield* Config.Port(ENV.PORT).pipe(Config.withDefault(DEFAULT_PORT));
  const built = yield* Config.Boolean(ENV.BUILT_PAGES).pipe(Config.withDefault(false));
  const cronSecret = yield* Config.option(Config.Redacted(ENV.CRON_SECRET));
  const origin = `http://${LOOPBACK}:${port}`;
  yield* Effect.sync(() => {
    if (!process.env[ENV.AUTH_URL]?.trim()) process.env[ENV.AUTH_URL] = origin;
  });
  yield* Effect.sync(answerRawImports);

  const { localDeployment, localPages } = yield* Effect.promise(
    () => import("../server/local-deployment.js"),
  );

  const deployment = yield* Effect.promise(() => localDeployment(WEB));
  const pageOf = yield* Effect.promise(() => localPages(WEB));
  const local = yield* Effect.promise(localRoutes);

  const pages = yield* sitePages(built);

  if (Option.isSome(cronSecret)) {
    yield* Effect.forkScoped(
      calledOnSchedule(deployment, origin, cronSecret.value, {
        path: MAINTENANCE_SWEEP_PATH,
        crontab: MAINTENANCE_SWEEP.CRONTAB,
      }),
    );

    yield* Effect.forkScoped(
      calledOnSchedule(deployment, origin, cronSecret.value, {
        path: MAINTENANCE_RECONCILE_PATH,
        crontab: MAINTENANCE_RECONCILE.CRONTAB,
      }),
    );
  } else {
    yield* Effect.logWarning(
      `${ENV.CRON_SECRET} is not set, so the scheduled sweep and reconcile do not run`,
    );
  }

  const listening = NodeHttpServer.layer(() => routingUpgrades(deployment.upgrades), {
    port,
    host: LOOPBACK,
    gracefulShutdownTimeout: SHUTDOWN_GRACE,
  });

  return yield* Layer.launch(
    HttpServer.serve(answer(origin, { local, deployment, pageOf, pages })).pipe(
      HttpServer.withLogAddress,
      Layer.provide(listening),
    ),
  );
}).pipe(
  Effect.scoped,
  Effect.provide(NodeServices.layer),
  Effect.provide(
    ConfigProvider.layer(
      ConfigProvider.orElse(flagsProvider(process.argv.slice(2)), ConfigProvider.fromEnv()),
    ),
  ),
);

NodeRuntime.runMain(program);
