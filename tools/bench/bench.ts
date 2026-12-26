import { parseArgs } from "node:util";
import { loadPlaywright } from "../polish/playwright.ts";

interface Scene {
  readonly label: string;
  readonly address: string;
  readonly once: string | undefined;
  readonly before: string | undefined;
  readonly press: string | undefined;
  readonly back: string | undefined;
}

interface Expectation {
  readonly scene: string;
  readonly component: string;
  readonly most: number;
  readonly drawn: boolean;
}

interface Budget {
  readonly scene: string;
  readonly kind: string;
  readonly mostMs: number;
}

interface SurfaceOpen {
  readonly kind: string;
  readonly source: string;
  readonly placeholder: string;
  readonly rows: number;
  readonly endedAt: number;
}

interface Build {
  readonly label: string;
  readonly base: string;
}

interface PressTiming {
  readonly paintMs: number;
  readonly inputDelayMs: number;
  readonly processingMs: number;
  readonly presentationMs: number;
}

interface TakenPress {
  readonly startedAt: number | null;
  readonly timing: PressTiming | null;
  readonly opens: readonly SurfaceOpen[];
}

interface StepCost {
  readonly scriptMs: number;
  readonly components: number;
  readonly again: number;
  readonly commits: number;
  readonly named: ReadonlyMap<string, number>;
  readonly namedAgain: ReadonlyMap<string, number>;
  readonly namedStood: ReadonlyMap<string, number>;
  readonly press: PressTiming | undefined;
  readonly settledMs: number | undefined;
  readonly opens: readonly SurfaceOpen[];
  readonly startedAt: number | undefined;
}

interface Playwright {
  chromium: { launch(): Promise<Browser> };
}

interface Browser {
  newContext(options: { viewport: { width: number; height: number } }): Promise<Context>;
  close(): Promise<void>;
}

interface Context {
  newPage(): Promise<Page>;
  newCDPSession(page: Page): Promise<CdpSession>;
  close(): Promise<void>;
}

interface Page {
  mouse: { click(x: number, y: number): Promise<void> };
  addInitScript(script: { content: string }): Promise<void>;
  goto(url: string, options: { waitUntil: "load" }): Promise<void>;
  waitForFunction(script: string, arg: undefined, options: { timeout: number }): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<Result>(script: string): Promise<Result>;
}

interface CdpSession {
  send(method: "Performance.enable"): Promise<void>;
  send(method: "Performance.getMetrics"): Promise<{ metrics: { name: string; value: number }[] }>;
}

const VIEWPORT = { width: 1280, height: 840 } as const;

const PRESS_WAIT_MS = 5000;

const PRESS_INSET_PX = 40;

const WHOLE_COUNT = /^\d+$/;

const RENDER_SHIM = `(() => {
  const COMPONENT_TAGS = new Set([0, 1, 11, 14, 15]);
  const PERFORMED_WORK = 1;
  const tally = { commits: 0, components: 0, again: 0, named: {}, namedAgain: {}, namedStood: {}, fresh: new WeakSet(), lastCommitAt: undefined };
  window.__benchRenders = tally;
  const nameOf = (fiber) => {
    const type = fiber.type && fiber.type.type ? fiber.type.type : fiber.type;
    return (type && (type.displayName || type.name)) || "Anonymous";
  };
  const rendered = (fiber, previous) =>
    previous === null || (fiber.flags & PERFORMED_WORK) === PERFORMED_WORK;
  const walk = (fiber, previous) => {
    if (COMPONENT_TAGS.has(fiber.tag) && fiber.tag !== 14 && rendered(fiber, previous)) {
      tally.components += 1;
      const name = nameOf(fiber);
      tally.named[name] = (tally.named[name] || 0) + 1;
      if (previous === null) tally.fresh.add(fiber);
      else {
        tally.again += 1;
        tally.namedAgain[name] = (tally.namedAgain[name] || 0) + 1;
        if (tally.fresh.has(fiber) || tally.fresh.has(previous)) {
          tally.fresh.add(fiber);
          tally.fresh.add(previous);
        } else tally.namedStood[name] = (tally.namedStood[name] || 0) + 1;
      }
    }
    if (previous !== null && previous.child === fiber.child) return;
    for (let child = fiber.child; child !== null; child = child.sibling) walk(child, child.alternate);
  };
  let renderers = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(renderer) { renderers += 1; this.renderers.set(renderers, renderer); return renderers; },
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      tally.commits += 1;
      tally.lastCommitAt = performance.now();
      const current = root.current;
      const previous = current.alternate;
      if (previous !== null && previous.child === current.child) return;
      for (let child = current.child; child !== null; child = child.sibling) walk(child, child.alternate);
    },
  };
})();`;

const PRESS_SHIM = `(() => {
  const presses = [];
  window.__benchPresses = presses;
  window.__benchPressAt = null;
  addEventListener("pointerdown", (event) => { window.__benchPressAt = event.timeStamp; }, { capture: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.interactionId > 0) presses.push({
        duration: entry.duration,
        startTime: entry.startTime,
        processingStart: entry.processingStart,
        processingEnd: entry.processingEnd,
      });
    }
  }).observe({ type: "event", durationThreshold: 16, buffered: true });
  const opens = [];
  window.__benchOpens = opens;
  new PerformanceObserver((list) => {
    for (const { startTime, duration, detail } of list.getEntriesByName("surface.open")) opens.push({
      kind: detail["surface.kind"],
      source: detail["surface.source"],
      placeholder: detail["surface.placeholder"],
      rows: detail["surface.rows"],
      endedAt: startTime + duration,
    });
  }).observe({ type: "measure" });
})();`;

const TAKE_PRESS = `(() => {
  const presses = window.__benchPresses.splice(0);
  const opens = window.__benchOpens.splice(0);
  const startedAt = window.__benchPressAt;
  window.__benchPressAt = null;
  if (presses.length === 0) return { startedAt, timing: null, opens };
  const longest = presses.reduce((one, other) =>
    other.duration > one.duration ||
    (other.duration === one.duration && other.processingEnd > one.processingEnd) ? other : one);
  return {
    startedAt,
    opens,
    timing: {
      paintMs: longest.duration,
      inputDelayMs: longest.processingStart - longest.startTime,
      processingMs: longest.processingEnd - longest.processingStart,
      presentationMs: longest.startTime + longest.duration - longest.processingEnd,
    },
  };
})()`;

const PRESS_REPORTED = "window.__benchPresses.length > 0";

function pressPlace(selector: string, at: number): string {
  return `(() => {
  const matched = [...document.querySelectorAll(${JSON.stringify(selector)})];
  if (matched.length === 0) throw new Error("matches nothing: " + ${JSON.stringify(selector)});
  const element = matched[${at} % matched.length];
  element.scrollIntoView({ block: "nearest" });
  const box = element.getBoundingClientRect();
  return { x: box.left + Math.min(box.width / 2, ${PRESS_INSET_PX}), y: box.top + box.height / 2 };
})()`;
}

const TAKE_RENDERS = `(() => {
  const tally = window.__benchRenders;
  const taken = {
    commits: tally.commits, components: tally.components, again: tally.again,
    named: tally.named, namedAgain: tally.namedAgain, namedStood: tally.namedStood,
    lastCommitAt: tally.lastCommitAt ?? null,
  };
  tally.commits = 0; tally.components = 0; tally.again = 0; tally.named = {}; tally.namedAgain = {};
  tally.namedStood = {}; tally.fresh = new WeakSet();
  tally.lastCommitAt = undefined;
  return taken;
})()`;

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

interface LabeledFlag {
  readonly label: string;
  readonly value: string;
}

function labeled(flag: string, what: string): LabeledFlag {
  const at = flag.indexOf("=");

  if (at <= 0) throw new Error(`--${what} takes label=value, not "${flag}"`);

  return { label: flag.slice(0, at), value: flag.slice(at + 1) };
}

function byLabel(flags: readonly string[] | undefined, what: string): Map<string, string> {
  return new Map(
    (flags ?? []).map((flag) => {
      const { label, value } = labeled(flag, what);

      return [label, value] as const;
    }),
  );
}

function budgetOf(flag: string): Budget {
  const { label, value } = labeled(flag, "budget");
  const [kind = "", most = ""] = value.split(":");

  if (kind === "" || !WHOLE_COUNT.test(most)) {
    throw new Error(`--budget takes label=kind:ms, not "${flag}"`);
  }

  return { scene: label, kind, mostMs: Number(most) };
}

function expectationOf(flag: string, drawn: boolean): Expectation {
  const option = drawn ? "expect-drawn" : "expect";
  const { label, value } = labeled(flag, option);
  const at = value.lastIndexOf(":");
  const bound = value.slice(at + 1);

  if (at <= 0 || !WHOLE_COUNT.test(bound)) {
    throw new Error(`--${option} takes label=Component:most, not "${flag}"`);
  }

  return { scene: label, component: value.slice(0, at), most: Number(bound), drawn };
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((one, other) => one - other);
  const middle = Math.floor(sorted.length / 2);

  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

async function scriptMs(session: CdpSession): Promise<number> {
  const { metrics } = await session.send("Performance.getMetrics");

  return (metrics.find((metric) => metric.name === "ScriptDuration")?.value ?? 0) * 1000;
}

interface Renders {
  readonly commits: number;
  readonly components: number;
  readonly again: number;
  readonly named: Record<string, number>;
  readonly namedAgain: Record<string, number>;
  readonly namedStood: Record<string, number>;
  readonly lastCommitAt: number | null;
}

async function takeStep(
  page: Page,
  session: CdpSession,
  scene: Scene,
  step: number,
  settle: number,
): Promise<StepCost> {
  if (scene.before !== undefined) {
    await page.evaluate(scene.before);
    await page.waitForTimeout(settle);
  }

  const place =
    scene.press === undefined
      ? undefined
      : await page.evaluate<{ x: number; y: number }>(pressPlace(scene.press, step));

  await page.evaluate(TAKE_RENDERS);
  await page.evaluate(TAKE_PRESS);
  const before = await scriptMs(session);

  if (place === undefined) {
    await page.evaluate("window.vespinFixtureStep()");
  } else {
    await page.mouse.click(place.x, place.y);
    await page
      .waitForFunction(PRESS_REPORTED, undefined, { timeout: PRESS_WAIT_MS })
      .catch(() => undefined);
  }

  await page.waitForTimeout(settle);
  const after = await scriptMs(session);
  const press = place === undefined ? undefined : await page.evaluate<TakenPress>(TAKE_PRESS);
  const renders = await page.evaluate<Renders>(TAKE_RENDERS);

  if (scene.back !== undefined) {
    const back = await page.evaluate<{ x: number; y: number }>(pressPlace(scene.back, step));

    await page.mouse.click(back.x, back.y);
    await page.waitForTimeout(settle);
  }

  return {
    scriptMs: after - before,
    components: renders.components,
    again: renders.again,
    commits: renders.commits,
    named: new Map(Object.entries(renders.named)),
    namedAgain: new Map(Object.entries(renders.namedAgain)),
    namedStood: new Map(Object.entries(renders.namedStood)),
    press: press?.timing ?? undefined,
    settledMs:
      press?.startedAt == null || renders.lastCommitAt === null
        ? undefined
        : renders.lastCommitAt - press.startedAt,
    opens: press?.opens ?? [],
    startedAt: press?.startedAt ?? undefined,
  };
}

async function timeScene(
  browser: Browser,
  build: Build,
  scene: Scene,
  options: { readonly warm: number; readonly steps: number; readonly settle: number },
): Promise<StepCost[]> {
  const context = await browser.newContext({ viewport: VIEWPORT });

  try {
    const page = await context.newPage();
    await page.addInitScript({ content: RENDER_SHIM });
    await page.addInitScript({ content: PRESS_SHIM });
    const session = await context.newCDPSession(page);
    await session.send("Performance.enable");
    await page.goto(new URL(scene.address, build.base).toString(), { waitUntil: "load" });
    await page.waitForFunction("typeof window.vespinFixtureStep === 'function'", undefined, {
      timeout: 60_000,
    });
    await page.waitForTimeout(3000);

    if (scene.once !== undefined) {
      await page.evaluate(scene.once);
      await page.waitForTimeout(3000);
    }

    if (scene.press !== undefined) {
      await page.waitForFunction(
        `document.querySelector(${JSON.stringify(scene.press)}) !== null`,
        undefined,
        { timeout: 60_000 },
      );
    }

    const costs: StepCost[] = [];

    for (let step = 0; step < options.warm + options.steps; step += 1) {
      const cost = await takeStep(page, session, scene, step, options.settle);

      if (step >= options.warm) costs.push(cost);
    }

    return costs;
  } finally {
    await context.close();
  }
}

function rangeCell(medians: readonly number[], digits: number): string {
  const low = Math.min(...medians).toFixed(digits);
  const high = Math.max(...medians).toFixed(digits);

  return low === high ? low : `${low}–${high}`;
}

function printScene(
  scene: Scene,
  builds: readonly Build[],
  rounds: ReadonlyMap<string, StepCost[][]>,
  names: readonly string[],
): void {
  const head = `| ${scene.label}, per step | ${builds.map((build) => build.label).join(" | ")} |`;
  say("");
  say(head);
  say(`| --- | ${builds.map(() => "---").join(" | ")} |`);

  const row = (label: string, figure: (cost: StepCost) => number, digits: number) => {
    const cells = builds.map((build) =>
      rangeCell(
        (rounds.get(build.label) ?? []).map((costs) => median(costs.map(figure))),
        digits,
      ),
    );

    say(`| ${label} | ${cells.join(" | ")} |`);
  };

  if (scene.press !== undefined) {
    const timed = (figure: (timing: PressTiming) => number) => (cost: StepCost) =>
      cost.press === undefined ? 0 : figure(cost.press);

    row(
      "press → paint ms",
      timed((timing) => timing.paintMs),
      0,
    );
    row(
      "· input delay ms",
      timed((timing) => timing.inputDelayMs),
      0,
    );
    row(
      "· handlers ms",
      timed((timing) => timing.processingMs),
      0,
    );
    row(
      "· presentation ms",
      timed((timing) => timing.presentationMs),
      0,
    );
    row("press → last commit ms", (cost) => cost.settledMs ?? 0, 0);
  }

  row("script ms", (cost) => cost.scriptMs, 1);
  row("components rendered", (cost) => cost.components, 0);
  row("· rendered again", (cost) => cost.again, 0);
  row("commits", (cost) => cost.commits, 1);

  for (const name of names) row(`\`${name}\` renders`, (cost) => cost.named.get(name) ?? 0, 1);
}

function ranked(
  last: readonly StepCost[],
  counts: (cost: StepCost) => ReadonlyMap<string, number>,
  top: number,
): string {
  const totals = new Map<string, number>();

  for (const cost of last) {
    for (const [name, count] of counts(cost)) totals.set(name, (totals.get(name) ?? 0) + count);
  }

  return [...totals]
    .toSorted((one, other) => other[1] - one[1])
    .slice(0, top)
    .map(([name, count]) => `${name} ${(count / Math.max(last.length, 1)).toFixed(1)}`)
    .join(", ");
}

function printTop(scene: Scene, rounds: ReadonlyMap<string, StepCost[][]>, top: number): void {
  for (const [label, costs] of rounds) {
    const last = costs.at(-1) ?? [];

    say(`  ${scene.label} · ${label}: ${ranked(last, (cost) => cost.named, top)}`);
    say(`  ${scene.label} · ${label}, again: ${ranked(last, (cost) => cost.namedAgain, top)}`);
  }
}

function heldExpectations(
  scene: Scene,
  builds: readonly Build[],
  rounds: ReadonlyMap<string, StepCost[][]>,
  expectations: readonly Expectation[],
): boolean {
  let held = true;

  for (const expectation of expectations) {
    if (expectation.scene !== scene.label) continue;

    for (const build of builds) {
      const steps = (rounds.get(build.label) ?? []).flat();

      const most = steps.reduce(
        (worst, cost) =>
          Math.max(
            worst,
            (expectation.drawn ? cost.named : cost.namedStood).get(expectation.component) ?? 0,
          ),
        0,
      );

      const kept = steps.length > 0 && most <= expectation.most;
      const seen = steps.some((cost) => cost.named.has(expectation.component));
      held &&= kept;
      say(
        `${kept ? "held" : "BROKEN"}: ${scene.label} · ${build.label} ${expectation.drawn ? "rendered" : "re-rendered"} \`${expectation.component}\` ${most} times in its worst step (at most ${expectation.most})${steps.length === 0 ? ", but timed no step" : seen ? "" : ", and never drew in a step: check the name"}`,
      );
    }
  }

  return held;
}

interface TimedOpen {
  readonly ms: number;
  readonly held: boolean;
}

function timedOpens(cost: StepCost, kind: string): readonly TimedOpen[] {
  const { press, startedAt } = cost;

  if (startedAt === undefined) return [];

  return cost.opens
    .filter((open) => open.kind === kind)
    .map((open) => ({
      ms: Math.max(open.endedAt - startedAt, press?.paintMs ?? 0),
      held: open.source !== "network" && open.placeholder === "none" && open.rows > 0,
    }));
}

function heldBudgets(
  scene: Scene,
  builds: readonly Build[],
  rounds: ReadonlyMap<string, StepCost[][]>,
  budgets: readonly Budget[],
): boolean {
  let held = true;

  for (const { scene: label, kind, mostMs } of budgets) {
    if (label !== scene.label) continue;

    for (const build of builds) {
      const steps = (rounds.get(build.label) ?? []).flat();
      const opens = steps.flatMap((cost) => timedOpens(cost, kind));

      const silent = steps.filter((cost) => timedOpens(cost, kind).length === 0).length;

      if (steps.length === 0 || silent > 0) {
        held = false;
        say(
          `BROKEN: ${label} · ${build.label} ${silent} of ${steps.length} presses opened no \`${kind}\` before the step settled`,
        );
        continue;
      }

      const times = opens.map((open) => open.ms);
      const unheld = opens.filter((open) => !open.held).length;
      const middle = median(times);
      const kept = unheld === 0 && middle < mostMs;
      held &&= kept;
      say(
        `${kept ? "held" : "BROKEN"}: ${label} · ${build.label} press → \`${kind}\` content ${middle.toFixed(0)} ms at the median, ${Math.max(...times).toFixed(0)} ms at worst, over ${opens.length} opens (under ${mostMs})${unheld === 0 ? "" : `, and ${unheld} drew nothing held or a placeholder first`}`,
      );
    }
  }

  return held;
}

const { values } = parseArgs({
  options: {
    build: { type: "string", multiple: true },
    scene: { type: "string", multiple: true },
    once: { type: "string", multiple: true },
    before: { type: "string", multiple: true },
    press: { type: "string", multiple: true },
    back: { type: "string", multiple: true },
    rounds: { type: "string", default: "3" },
    steps: { type: "string", default: "20" },
    warm: { type: "string", default: "3" },
    settle: { type: "string", default: "150" },
    names: { type: "string", default: "" },
    top: { type: "string", default: "0" },
    expect: { type: "string", multiple: true },
    "expect-drawn": { type: "string", multiple: true },
    budget: { type: "string", multiple: true },
    help: { type: "boolean", default: false },
  },
});

if (values.help || values.build === undefined || values.scene === undefined) {
  say(`node tools/bench/bench.ts --build <label>=<base> … --scene <label>=<address> … [options]

  --build    a served build: before=http://localhost:4310 (one or more)
  --scene    an address under each build: open=/app?fixture=tasks-open&scale=large&move=task&every=0
  --once     label=<script> run once on that scene's page as it first stands, never again between steps
  --before   label=<script> run before every step, untimed, then --settle waited: where each press must start
  --press    label=<selector> steps that scene by clicking the elements it matches in turn, timing each press to its paint
  --back     label=<selector> clicks the elements it matches in turn after each press, untimed, to stand the window back
  --rounds   interleaved rounds (3)      --steps   steps timed per page (20)
  --warm     steps taken first, uncounted (3)
  --settle   milliseconds waited after each step for the window to draw (150)
  --names    comma-separated components to count per step: MainTabBars,OverviewAgents
  --top      list each build's N components rendered most per step (0)
  --expect   label=Component:most fails the run when a step of that scene re-renders Component more than most times
  --expect-drawn  label=Component:most the same, counting every render, mounts included
  --budget   label=kind:ms fails the run when the presses' median to that surface.kind's content is ms or more, or one drew nothing held, drew a placeholder first, or never opened

See tools/bench/README.md.`);
  process.exit(values.help ? 0 : 1);
}

const builds = values.build.map((flag) => {
  const { label, value } = labeled(flag, "build");

  return { label, base: value };
});

const onces = byLabel(values.once, "once");
const befores = byLabel(values.before, "before");
const presses = byLabel(values.press, "press");
const backs = byLabel(values.back, "back");

const scenes: Scene[] = values.scene.map((flag) => {
  const { label, value } = labeled(flag, "scene");

  return {
    label,
    address: value,
    once: onces.get(label),
    before: befores.get(label),
    press: presses.get(label),
    back: backs.get(label),
  };
});

const options = {
  warm: Number(values.warm),
  steps: Number(values.steps),
  settle: Number(values.settle),
};

const names = values.names.split(",").filter((name) => name !== "");

const expectations = [
  ...(values.expect ?? []).map((flag) => expectationOf(flag, false)),
  ...(values["expect-drawn"] ?? []).map((flag) => expectationOf(flag, true)),
];

const budgets = (values.budget ?? []).map(budgetOf);

const unknownScene = [...expectations, ...budgets].find(
  (bound) => !scenes.some((scene) => scene.label === bound.scene),
);

if (unknownScene !== undefined) {
  throw new Error(`--expect or --budget names no scene: ${unknownScene.scene}`);
}

const unpressed = budgets.find((budget) => !presses.has(budget.scene));

if (unpressed !== undefined) throw new Error(`--budget needs a --press: ${unpressed.scene}`);

let boundsHeld = true;
const browser = await loadPlaywright<Playwright>().chromium.launch();

try {
  for (const scene of scenes) {
    const rounds = new Map<string, StepCost[][]>(builds.map((build) => [build.label, []]));

    for (let round = 0; round < Number(values.rounds); round += 1) {
      for (const build of builds) {
        const costs = await timeScene(browser, build, scene, options);
        rounds.get(build.label)?.push(costs);
        say(`${scene.label} · ${build.label} · round ${round + 1}: ${costs.length} steps`);
      }
    }

    printScene(scene, builds, rounds, names);

    if (Number(values.top) > 0) printTop(scene, rounds, Number(values.top));

    if (!heldExpectations(scene, builds, rounds, expectations)) boundsHeld = false;

    if (!heldBudgets(scene, builds, rounds, budgets)) boundsHeld = false;
  }

  if (!boundsHeld) process.exitCode = 1;
} finally {
  await browser.close();
}
