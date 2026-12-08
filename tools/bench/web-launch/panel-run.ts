import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const LABEL = /^[\w-]+$/;

const LONG_FRAME_MS = 50;

const BUILD_HEAP_MB = 6_500;

const LAUNCH_TIMEOUT_MS = 30_000;

const FIRST_USABLE = "window.first_usable";

const REPORT_PATH = "/__panel-launch";

const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".wasm", "application/wasm"],
  [".json", "application/json"],
  [".svg", "image/svg+xml"],
  [".woff2", "font/woff2"],
]);

const REPORTER = `<script>(() => {
  const frames = [];
  let lcp = null;
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) frames.push({ start: entry.startTime, duration: entry.duration, script: [...entry.scripts].sort((a, b) => b.duration - a.duration).map((s) => s.invokerType + " " + (s.sourceFunctionName || s.invoker)).at(0) ?? "" }); }).observe({ type: "long-animation-frame", buffered: true });
  new PerformanceObserver((list) => { for (const entry of list.getEntries()) lcp = entry.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  const started = performance.now();
  const report = () => fetch("${REPORT_PATH}", { method: "POST", body: JSON.stringify({ frames, lcp, firstPaint: performance.getEntriesByName("first-contentful-paint").at(0)?.startTime ?? null, firstUsable: performance.getEntriesByName("${FIRST_USABLE}").at(0)?.startTime ?? null }) });
  const settle = () => {
    const usable = performance.getEntriesByName("${FIRST_USABLE}").length > 0;
    const quiet = frames.every((frame) => performance.now() - frame.start - frame.duration > 2000);
    if ((usable && quiet) || performance.now() - started > 15000) report(); else setTimeout(settle, 250);
  };
  setTimeout(settle, 1000);
})();</script>`;

interface Frame {
  readonly start: number;
  readonly duration: number;
  readonly script: string;
}

interface Launch {
  readonly frames: readonly Frame[];
  readonly lcp: number | null;
  readonly firstPaint: number | null;
  readonly firstUsable: number | null;
}

interface Build {
  readonly label: string;
  readonly root: string;
  readonly dist: string;
  readonly launches: Launch[];
  origin: string;
  waiting?: (launch: Launch) => void;
}

interface Playwright {
  readonly chromium: { executablePath(): string };
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, "../../..");

const { values } = parseArgs({
  args: process.argv.slice(2).filter((each) => each !== "--"),
  options: {
    build: { type: "string", multiple: true },
    route: { type: "string", default: "/personal/task/42?fixture=tasks-transcript" },
    runs: { type: "string", default: "10" },
    warm: { type: "string", default: "1" },
    frames: { type: "boolean", default: false },
    work: { type: "string", default: path.join(tmpdir(), "web-launch-panel") },
    "build-only": { type: "string", multiple: true },
  },
});

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function labeled(flags: readonly string[]): Map<string, string> {
  return new Map(
    flags.map((flag) => {
      const at = flag.indexOf("=");
      const label = flag.slice(0, at);

      if (at < 1 || !LABEL.test(label)) {
        throw new Error(
          `expected label=checkout with a label of letters, digits, _ and -, got ${flag}`,
        );
      }

      return [label, path.resolve(repositoryRoot, flag.slice(at + 1))];
    }),
  );
}

function chromePath(): string {
  const require = createRequire(import.meta.url);

  try {
    // SAFETY: the playwright package's main export is the module `Playwright` names.
    return (require("playwright") as Playwright).chromium.executablePath();
  } catch {
    const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();

    // SAFETY: the global playwright package's main export is the module `Playwright` names.
    return (require(path.join(root, "playwright")) as Playwright).chromium.executablePath();
  }
}

async function buildApp(root: string, outDir: string): Promise<void> {
  const web = path.join(root, "apps/web");
  const fromWeb = createRequire(path.join(web, "package.json"));
  const vite = await import(pathToFileURL(fromWeb.resolve("vite")).href);

  await vite.build({
    configFile: path.join(web, "vite.config.ts"),
    configLoader: "runner",
    root: web,
    logLevel: "error",
    define: { "import.meta.env.DEV": "true" },
    plugins: [
      {
        name: "app-page-only",
        config(config: { build: { rollupOptions: { input: unknown } } }) {
          config.build.rollupOptions.input = { app: path.join(web, "app.html") };
        },
      },
    ],
    build: { outDir, emptyOutDir: true, sourcemap: false, reportCompressedSize: false },
  });
}

function builtInChild(root: string, outDir: string): void {
  const built = spawnSync(
    process.execPath,
    [
      `--max-old-space-size=${BUILD_HEAP_MB}`,
      fileURLToPath(import.meta.url),
      "--build-only",
      root,
      "--build-only",
      outDir,
    ],
    { stdio: "inherit" },
  );

  if (built.status !== 0) throw new Error(`building ${root}'s web app failed`);
}

function servedFile(dist: string, asked: string): string {
  const file = path.join(dist, asked);

  const found =
    existsSync(file) &&
    statSync(file).isFile() &&
    realpathSync(file).startsWith(`${realpathSync(dist)}${path.sep}`);

  return found ? file : path.join(dist, "app.html");
}

function body(request: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => resolve(text));
  });
}

function served(build: Build): Promise<Server> {
  const server = createServer(async (request, response) => {
    const asked = new URL(request.url ?? "/", "http://localhost").pathname;

    if (asked === REPORT_PATH) {
      // SAFETY: the page's reporter posts the JSON `Launch` names.
      build.waiting?.(JSON.parse(await body(request)) as Launch);
      response.end();

      return;
    }

    if (asked.startsWith("/api/")) {
      response.writeHead(404).end();

      return;
    }

    const file = servedFile(build.dist, asked);
    const bytes = readFileSync(file);

    response.writeHead(200, {
      "content-type": CONTENT_TYPES.get(path.extname(file)) ?? "application/octet-stream",
    });
    response.end(
      file.endsWith("app.html") ? bytes.toString().replace("<head>", `<head>${REPORTER}`) : bytes,
    );
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      // SAFETY: a server listening on a TCP port answers its address as an AddressInfo.
      build.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve(server);
    });
  });
}

function closed(browser: ChildProcess): Promise<void> {
  return new Promise((resolve) => {
    if (browser.exitCode !== null || browser.signalCode !== null) {
      resolve();

      return;
    }

    browser.once("exit", () => resolve());
    browser.kill();
  });
}

async function launched(chrome: string, build: Build, profileDir: string): Promise<Launch> {
  const reported = new Promise<Launch>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${build.label} never reported`)),
      LAUNCH_TIMEOUT_MS,
    );

    build.waiting = (launch) => {
      clearTimeout(timer);
      resolve(launch);
    };
  });

  const browser = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--no-first-run",
      "--window-size=1440,900",
      `--user-data-dir=${profileDir}`,
      `${build.origin}${values.route}`,
    ],
    { stdio: "ignore" },
  );

  try {
    return await reported;
  } finally {
    build.waiting = undefined;
    await closed(browser);
  }
}

function percentile(numbers: readonly number[], fraction: number): number {
  const sorted = [...numbers].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? Number.NaN;
}

function column(name: string, numbers: readonly (number | null)[]): string {
  const known = numbers.filter((each) => each !== null);
  const missing = numbers.length - known.length;
  const shown = `${name}: p50 ${percentile(known, 0.5).toFixed(0)} ms, p90 ${percentile(known, 0.9).toFixed(0)} ms`;

  return missing > 0 ? `${shown} (${missing} launches never said it)` : shown;
}

function reported(build: Build): void {
  const long = build.launches.map((launch) =>
    launch.frames.filter((frame) => frame.duration >= LONG_FRAME_MS),
  );

  say(`\n${build.label} (${build.launches.length} launches)`);
  say(
    `  ${column(
      "first paint",
      build.launches.map((launch) => launch.firstPaint),
    )}`,
  );
  say(
    `  ${column(
      "largest contentful paint",
      build.launches.map((launch) => launch.lcp),
    )}`,
  );
  say(
    `  ${column(
      FIRST_USABLE,
      build.launches.map((launch) => launch.firstUsable),
    )}`,
  );
  say(
    `  ${column(
      "longest frame",
      long.map((frames) => Math.max(0, ...frames.map((frame) => frame.duration))),
    )}`,
  );
  say(
    `  ${column(
      `time in frames over ${LONG_FRAME_MS} ms`,
      long.map((frames) => frames.reduce((sum, frame) => sum + frame.duration, 0)),
    )}`,
  );
  say(
    `  frames over ${LONG_FRAME_MS} ms: p50 ${percentile(
      long.map((frames) => frames.length),
      0.5,
    )}`,
  );

  if (!values.frames) return;

  for (const frames of long) {
    say(
      `    ${frames.map((frame) => `${frame.duration.toFixed(0)} ms @${frame.start.toFixed(0)} ${frame.script}`).join(" | ")}`,
    );
  }
}

async function main(): Promise<void> {
  const [buildRoot, buildOut] = values["build-only"] ?? [];

  if (buildRoot !== undefined && buildOut !== undefined) {
    await buildApp(buildRoot, buildOut);

    return;
  }

  const work = path.resolve(values.work);
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const checkouts = labeled(values.build ?? ["here=."]);

  const builds: Build[] = [...checkouts].map(([label, root]) => ({
    label,
    root,
    dist: path.join(work, label, "dist"),
    launches: [],
    origin: "",
  }));

  for (const build of builds) {
    say(`building ${build.label} from ${build.root}`);
    builtInChild(build.root, build.dist);
  }

  const servers = await Promise.all(builds.map(served));
  const chrome = chromePath();
  const warm = Number(values.warm);
  const runs = Number(values.runs);

  for (let round = 0; round < warm + runs; round++) {
    for (const build of builds) {
      const profileDir = path.join(work, build.label, `profile-${round}`);
      const launch = await launched(chrome, build, profileDir);
      rmSync(profileDir, { recursive: true, force: true });

      if (round >= warm) build.launches.push(launch);
    }
  }

  for (const server of servers) server.close();

  for (const build of builds) reported(build);
}

await main();
