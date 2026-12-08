import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { builtPage } from "./build-page.ts";
import { HOUSEKEEPING, type Housekeeping, housekeepingOf } from "./page/housekeeping.ts";
import { profileReport } from "./profile.ts";

const DATABASE_OPENED = "<database opened>";

const LABEL = /^[\w-]+$/;

const MARK = {
  OPENING: "launch.store.opening",
  OPENED: "launch.store.opened",
  DRAWN: "launch.list.drawn",
} as const;

const CONTENT_TYPES = new Map([
  [".html", "text/html"],
  [".js", "text/javascript"],
  [".wasm", "application/wasm"],
  [".map", "application/json"],
]);

const TAKEN = `({
  launched: window.launched,
  marks: Object.fromEntries(performance.getEntriesByType("mark").map((mark) => [mark.name, mark.startTime])),
})`;

interface SqlCall {
  readonly file: string;
  readonly sql: string;
  readonly start: number;
  readonly end: number;
  readonly rows: number;
}

interface Launched {
  readonly result?: {
    openMs: number;
    listedMs: number;
    tasks: number;
    agents: number;
    blocks?: {
      settledMs: number | null;
      worstGapMs: number | null;
      worstGapBeforeListedMs: number;
    };
  };
  readonly sql?: readonly SqlCall[];
  readonly failure?: string;
}

interface Taken {
  readonly launched: Launched;
  readonly marks: Record<string, number>;
}

interface CpuProfileJson {
  readonly nodes: readonly object[];
  readonly samples: readonly number[];
}

interface ProfilerParams {
  readonly interval?: number;
}

interface Attached {
  readonly sessionId: string;
  readonly waitingForDebugger: boolean;
}

interface WorkerReply {
  readonly id?: number;
  readonly result?: { readonly profile?: CpuProfileJson };
}

interface CdpSession {
  send(method: "Profiler.enable" | "Profiler.start"): Promise<void>;
  send(method: "Profiler.setSamplingInterval", params: ProfilerParams): Promise<void>;
  send(method: "Profiler.stop"): Promise<{ profile: CpuProfileJson }>;
  send(
    method: "Target.setAutoAttach",
    params: { autoAttach: boolean; waitForDebuggerOnStart: boolean; flatten: boolean },
  ): Promise<void>;
  send(
    method: "Target.sendMessageToTarget",
    params: { sessionId: string; message: string },
  ): Promise<void>;
  on(event: "Target.attachedToTarget", listener: (attached: Attached) => void): void;
  on(
    event: "Target.receivedMessageFromTarget",
    listener: (said: { message: string }) => void,
  ): void;
}

interface Page {
  goto(url: string): Promise<void>;
  evaluate<Result>(script: string): Promise<Result>;
  waitForFunction(script: string, arg: undefined, options: { timeout: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
}

interface Context {
  newPage(): Promise<Page>;
  newCDPSession(page: Page): Promise<CdpSession>;
  close(): Promise<void>;
}

interface Playwright {
  chromium: {
    launchPersistentContext(dir: string, options: { headless: boolean }): Promise<Context>;
  };
}

interface Build {
  readonly label: string;
  readonly root: string;
  readonly housekeeping: Housekeeping;
  readonly query: string;
  origin: string;
  template: string;
}

interface Run {
  readonly label: string;
  readonly round: number;
  readonly listedMs: number;
  readonly databaseOpenedMs: number;
  readonly listedAfterDatabaseMs: number;
  readonly sqlWaitedMs: number;
  readonly lastSqlToListedMs: number;
  readonly statements: number;
  readonly tasks: number;
  readonly agents: number;
  readonly settledMs: number;
  readonly worstGapMs: number;
  readonly worstGapBeforeListedMs: number;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, "../../..");

const { values } = parseArgs({
  args: process.argv.slice(2).filter((each) => each !== "--"),
  options: {
    build: { type: "string", multiple: true },
    housekeeping: { type: "string", multiple: true },
    page: { type: "string", multiple: true },
    runs: { type: "string", default: "20" },
    warm: { type: "string", default: "2" },
    tasks: { type: "string", default: "300" },
    agents: { type: "string", default: "600" },
    profile: { type: "string" },
    report: { type: "string" },
    statements: { type: "boolean", default: false },
    work: { type: "string", default: path.join(tmpdir(), "web-launch") },
    out: { type: "string" },
  },
});

function labeled(flags: readonly string[] | undefined): Map<string, string> {
  return new Map(
    (flags ?? []).map((flag) => {
      const at = flag.indexOf("=");

      const label = flag.slice(0, at);

      if (at < 1 || !LABEL.test(label)) {
        throw new Error(
          `expected label=value with a label of letters, digits, _ and -, got ${flag}`,
        );
      }

      return [label, flag.slice(at + 1)];
    }),
  );
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function loadPlaywright(): Playwright {
  const require = createRequire(import.meta.url);

  try {
    // SAFETY: the playwright package's main export is the module `Playwright` names.
    return require("playwright") as Playwright;
  } catch {
    const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();

    // SAFETY: the global playwright package's main export is the module `Playwright` names.
    return require(path.join(root, "playwright")) as Playwright;
  }
}

function servedFile(dist: string, asked: string): string | undefined {
  const file = path.join(dist, asked === "/" ? "index.html" : asked);

  if (!existsSync(file) || !statSync(file).isFile()) return undefined;
  const real = realpathSync(file);

  return real.startsWith(`${realpathSync(dist)}${path.sep}`) ? real : undefined;
}

function served(dist: string): Promise<{ server: Server; origin: string }> {
  const server = createServer((request, response) => {
    const file = servedFile(dist, new URL(request.url ?? "/", "http://localhost").pathname);

    if (file === undefined) {
      response.writeHead(404).end();

      return;
    }

    response.writeHead(200, {
      "content-type": CONTENT_TYPES.get(path.extname(file)) ?? "application/octet-stream",
    });
    response.end(readFileSync(file));
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      // SAFETY: a server listening on a TCP port answers its address as an AddressInfo.
      const { port } = server.address() as AddressInfo;
      resolve({ server, origin: `http://127.0.0.1:${port}` });
    });
  });
}

function percentile(numbers: readonly number[], fraction: number): number {
  const sorted = [...numbers].sort((left, right) => left - right);

  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)] ?? Number.NaN;
}

async function launchedIn(
  playwright: Playwright,
  profileDir: string,
  url: string,
  profiled: string | undefined,
): Promise<Taken> {
  const context = await playwright.chromium.launchPersistentContext(profileDir, { headless: true });

  try {
    return await takenIn(context, url, profiled);
  } finally {
    await context.close();
  }
}

async function takenIn(
  context: Context,
  url: string,
  profiled: string | undefined,
): Promise<Taken> {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const workers: string[] = [];
  const answers = new Map<number, (reply: WorkerReply["result"]) => void>();
  let asked = 1_000;

  const toWorker = (sessionId: string, method: string, params: ProfilerParams = {}) =>
    new Promise<WorkerReply["result"]>((resolve) => {
      asked += 1;
      answers.set(asked, resolve);
      cdp
        .send("Target.sendMessageToTarget", {
          sessionId,
          message: JSON.stringify({ id: asked, method, params }),
        })
        .catch(() => resolve(undefined));
    });

  cdp.on("Target.receivedMessageFromTarget", ({ message }) => {
    const reply: WorkerReply = JSON.parse(message);

    if (reply.id === undefined) return;
    answers.get(reply.id)?.(reply.result);
    answers.delete(reply.id);
  });

  if (profiled !== undefined) {
    cdp.on("Target.attachedToTarget", async ({ sessionId, waitingForDebugger }) => {
      workers.push(sessionId);
      await toWorker(sessionId, "Profiler.enable");
      await toWorker(sessionId, "Profiler.setSamplingInterval", { interval: 100 });
      await toWorker(sessionId, "Profiler.start");

      if (waitingForDebugger) await toWorker(sessionId, "Runtime.runIfWaitingForDebugger");
    });
    await cdp.send("Target.setAutoAttach", {
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: false,
    });
  }

  await page.goto(url);
  await page.waitForFunction('"launch" in window', undefined, { timeout: 60_000 });
  await page.waitForTimeout(300);

  if (profiled !== undefined) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 100 });
    await cdp.send("Profiler.start");
  }

  const startedAt = await page.evaluate<number>("performance.now()");
  await page.evaluate<void>("window.launch()");
  await page.waitForFunction('"launched" in window', undefined, { timeout: 600_000 });
  const { launched, marks } = await page.evaluate<Taken>(TAKEN);

  if (profiled !== undefined) {
    const { profile } = await cdp.send("Profiler.stop");
    writeFileSync(`${profiled}.page.cpuprofile`, JSON.stringify(profile));

    for (const [at, sessionId] of workers.entries()) {
      const stopped = await toWorker(sessionId, "Profiler.stop");

      if (stopped?.profile !== undefined) {
        writeFileSync(`${profiled}.worker${at}.cpuprofile`, JSON.stringify(stopped.profile));
      }
    }

    writeFileSync(
      `${profiled}.launch.json`,
      JSON.stringify({ startedAt, marks, sql: launched.sql ?? [] }),
    );
  }

  return { launched, marks };
}

function awaited(calls: readonly SqlCall[]): number {
  let total = 0;
  let reached = Number.NEGATIVE_INFINITY;

  for (const call of [...calls].sort((one, other) => one.start - other.start)) {
    total += Math.max(0, call.end - Math.max(call.start, reached));
    reached = Math.max(reached, call.end);
  }

  return total;
}

function runOf(
  build: Build,
  round: number,
  launched: Launched,
  marks: Record<string, number>,
): Run {
  if (launched.result === undefined)
    throw new Error(launched.failure ?? "the launch answered nothing");
  const sql = launched.sql ?? [];
  const opening = marks[MARK.OPENING] ?? 0;
  const drawnAt = marks[MARK.DRAWN] ?? 0;

  const databaseOpened = Math.max(
    sql.find((call) => call.sql === DATABASE_OPENED)?.end ?? opening,
    opening,
  );

  const before = sql.filter((call) => call.sql !== DATABASE_OPENED && call.end <= drawnAt);
  const after = before.filter((call) => call.start >= databaseOpened);

  return {
    label: build.label,
    round,
    listedMs: launched.result.listedMs,
    databaseOpenedMs: databaseOpened - opening,
    listedAfterDatabaseMs: drawnAt - databaseOpened,
    sqlWaitedMs: awaited(after),
    lastSqlToListedMs: drawnAt - Math.max(databaseOpened, ...after.map((call) => call.end)),
    statements: before.length,
    tasks: launched.result.tasks,
    agents: launched.result.agents,
    settledMs: launched.result.blocks?.settledMs ?? Number.NaN,
    worstGapMs: launched.result.blocks?.worstGapMs ?? Number.NaN,
    worstGapBeforeListedMs: launched.result.blocks?.worstGapBeforeListedMs ?? Number.NaN,
  };
}

function statementsOf(launched: Launched, marks: Record<string, number>): string[] {
  const opening = marks[MARK.OPENING] ?? 0;
  const drawnAt = marks[MARK.DRAWN] ?? 0;

  return (launched.sql ?? []).flatMap((call) =>
    call.start > drawnAt
      ? []
      : [
          `${(call.start - opening).toFixed(1).padStart(7)} ${(call.end - call.start).toFixed(1).padStart(6)} ${String(call.rows).padStart(5)} ${call.file.slice(0, 5).padEnd(5)} ${call.sql.replace(/\s+/g, " ").trim().slice(0, 150)}`,
        ],
  );
}

const roots = labeled(values.build);

if (roots.size === 0) roots.set("here", repositoryRoot);

if (values.report !== undefined) {
  for (const [label, root] of roots) {
    say(`# ${label}: where the time between the database opening and the list drawn went`);
    say(
      profileReport(
        values.report,
        label,
        path.join(values.work, `dist-${label}`),
        path.resolve(repositoryRoot, root),
      ),
    );
  }

  process.exit(0);
}

const housekeeping = new Map(
  [...labeled(values.housekeeping)].map(([label, asked]) => {
    const mode = housekeepingOf(asked);

    if (!roots.has(label)) throw new Error(`--housekeeping names ${label}, which no --build names`);

    if (mode === undefined) throw new Error(`unknown housekeeping ${asked}`);

    return [label, mode];
  }),
);

const pageQueries = labeled(values.page);

for (const label of pageQueries.keys()) {
  if (!roots.has(label)) throw new Error(`--page names ${label}, which no --build names`);
}

const playwright = loadPlaywright();

mkdirSync(values.work, { recursive: true });

const builds: Build[] = [];
const servers: Server[] = [];
const sizes = `tasks=${values.tasks}&agents=${values.agents}`;

for (const [label, root] of roots) {
  const dist = path.join(values.work, `dist-${label}`);
  say(`building ${label} from ${root}`);
  await builtPage(path.resolve(repositoryRoot, root), dist);
  const { server, origin } = await served(dist);
  servers.push(server);
  const template = path.join(values.work, `filled-${label}-${values.tasks}-${values.agents}`);
  rmSync(template, { recursive: true, force: true });

  const filled = await launchedIn(
    playwright,
    template,
    `${origin}/?phase=fill&${sizes}`,
    undefined,
  );

  if (filled.launched.failure !== undefined) throw new Error(filled.launched.failure);
  say(`filled ${label}: ${JSON.stringify(filled.launched.result)}`);
  builds.push({
    label,
    root: path.resolve(repositoryRoot, root),
    housekeeping: housekeeping.get(label) ?? HOUSEKEEPING.AFTER_LIST,
    query: pageQueries.get(label) ?? "",
    origin,
    template,
  });
}

const runs: Run[] = [];
const warm = Number(values.warm);
const rounds = Number(values.runs) + warm;

if (values.profile !== undefined) mkdirSync(values.profile, { recursive: true });

for (let round = 0; round < rounds; round += 1) {
  const order = round % 2 === 0 ? builds : [...builds].reverse();

  for (const build of order) {
    const dir = path.join(values.work, `run-${build.label}`);
    rmSync(dir, { recursive: true, force: true });
    cpSync(build.template, dir, { recursive: true });

    const profiled =
      values.profile !== undefined && round >= warm
        ? path.join(values.profile, `${build.label}-${round - warm}`)
        : undefined;

    const url = `${build.origin}/?phase=relaunch&housekeeping=${build.housekeeping}&${build.query}`;
    const { launched, marks } = await launchedIn(playwright, dir, url, profiled);
    rmSync(dir, { recursive: true, force: true });
    const run = runOf(build, round, launched, marks);

    if (round >= warm) runs.push(run);
    say(
      `${build.label} ${round < warm ? "warm" : round - warm}: listed ${run.listedMs.toFixed(1)} ms, after the database was ready ${run.listedAfterDatabaseMs.toFixed(1)} ms, ${run.statements} statements`,
    );

    if (values.statements && round === rounds - 1)
      for (const line of statementsOf(launched, marks)) say(line);
  }
}

for (const server of servers) server.close();

const COLUMNS = [
  ["listedMs", "store opened → list drawn"],
  ["databaseOpenedMs", "store opening → database ready"],
  ["listedAfterDatabaseMs", "database ready → list drawn"],
  ["sqlWaitedMs", "  of it, awaiting SQL"],
  ["lastSqlToListedMs", "  of it, last SQL → list drawn"],
  ["statements", "statements before the draw"],
  ["worstGapBeforeListedMs", "longest main-thread gap to the draw"],
  ["worstGapMs", "longest main-thread gap to settled"],
  ["settledMs", "store opened → list settled"],
] as const;

say("");

say(`${"".padEnd(36)}${builds.map((build) => `${build.label} p50 / p90`.padStart(24)).join("")}`);

for (const [key, words] of COLUMNS) {
  if (runs.every((run) => Number.isNaN(run[key]))) continue;

  const cells = builds.map((build) => {
    const of = runs.flatMap((run) =>
      run.label === build.label && !Number.isNaN(run[key]) ? [run[key]] : [],
    );

    if (of.length === 0) return "—".padStart(24);

    return `${percentile(of, 0.5).toFixed(1)} / ${percentile(of, 0.9).toFixed(1)}`.padStart(24);
  });

  say(`${words.padEnd(36)}${cells.join("")}`);
}

if (values.out !== undefined) writeFileSync(values.out, JSON.stringify(runs, null, 1));

if (values.profile !== undefined) {
  for (const build of builds) {
    say("");
    say(`# ${build.label}: where the time between the database opening and the list drawn went`);
    say(
      profileReport(
        values.profile,
        build.label,
        path.join(values.work, `dist-${build.label}`),
        build.root,
      ),
    );
  }
}
