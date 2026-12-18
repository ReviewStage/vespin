import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { RunProfile } from "../../packages/host/src/app-state.ts";
import { FIXTURE_STAGE, type FixtureStage } from "../../packages/host/src/fixture-stage.ts";
import type { LivedInScenarioName } from "../../packages/panel/src/tasks/lived-in-variant.ts";
import {
  FIRST_LOAD_TIMEOUT_MS,
  loadPlaywright,
  type PlaywrightBrowser,
  READY_TIMEOUT_MS,
  recordAround,
  runStep,
  serveWeb,
  showSidebar,
  stillPageScript,
  THEMES,
  type Theme,
  waitForAppReady,
} from "./driver.ts";
import { CLIENT, type Step } from "./scenes.ts";
import {
  profileNamed,
  REPOSITORY_ROOT,
  scenarioNamed,
  stageNamed,
  variantNamed,
  WEB_ROOT,
  webFixtureUrl,
} from "./see-fixture.ts";
import { formatFeatureMap } from "./see-map.ts";
import { parseStep } from "./see-steps.ts";
import {
  assertDisplayForSharing,
  mediaArgs,
  showSharedWindow,
  waitForSharedFrames,
} from "./shared-screen.ts";
import { type Frame, PHONE_FRAME, WIDE_FRAME } from "./viewport.ts";

const DEFAULT_OUT_ROOT = path.join(REPOSITORY_ROOT, "artifacts", "see");

const VIEWPORT = { DESKTOP: "desktop", PHONE: "phone" } as const;

type Viewport = (typeof VIEWPORT)[keyof typeof VIEWPORT];

const VIEWPORTS: readonly Viewport[] = Object.values(VIEWPORT);

const VIEWPORT_FRAME: Readonly<Record<Viewport, Frame>> = {
  [VIEWPORT.DESKTOP]: WIDE_FRAME,
  [VIEWPORT.PHONE]: PHONE_FRAME,
};

const CONSOLE_ENTRY_KIND = {
  CONSOLE_ERROR: "console-error",
  PAGE_ERROR: "page-error",
} as const;

type ConsoleEntryKind = (typeof CONSOLE_ENTRY_KIND)[keyof typeof CONSOLE_ENTRY_KIND];

interface ConsoleEntry {
  readonly shot: string;
  readonly kind: ConsoleEntryKind;
  readonly text: string;
  readonly location?: {
    readonly url?: string;
    readonly lineNumber?: number;
    readonly columnNumber?: number;
  };
}

interface CapturePlan {
  readonly profile: RunProfile;
  readonly stage: FixtureStage | undefined;
  readonly variant: number | undefined;
  readonly scenario: LivedInScenarioName | undefined;
  readonly steps: readonly Step[];
  readonly viewports: readonly Viewport[];
  readonly themes: readonly Theme[];
  readonly video: boolean;
  readonly sidebar: boolean;
  readonly outDir: string;
}

const USAGE = `usage: pnpm see --list
       pnpm see <profile> [--stage <name>] [--variant <n>] [--scenario <name>]
                [--step "<dsl>"]...
                [--viewport desktop|phone]... [--theme light|dark]...
                [--video] [--sidebar] [--out <dir>]

steps:
  click <role>:<name>[ within <role>[:<name>]]
  right-click <role>:<name>[ within <role>[:<name>]]
  hover <role>:<name>[ within <role>[:<name>]]
  press <keys>
  type <text>
  wait-for-text <text>
  scroll <role> <pixels>`;

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function wantedValues<Value extends string>(
  named: readonly string[] | undefined,
  allowed: readonly Value[],
  label: string,
): readonly Value[] {
  if (named === undefined || named.length === 0) return allowed;
  const unknown = named.filter((name) => !allowed.some((value) => value === name));

  if (unknown.length > 0) {
    throw new Error(`Unknown ${label}: ${unknown.join(", ")} (expected ${allowed.join(", ")})`);
  }

  return allowed.filter((value) => named.includes(value));
}

function sharesScreenIn(plan: CapturePlan): boolean {
  return plan.stage === FIXTURE_STAGE.SCREEN_SHARE;
}

async function captureShot(
  browser: PlaywrightBrowser,
  base: string,
  plan: CapturePlan,
  viewport: Viewport,
  theme: Theme,
  primary: boolean,
  consoleEntries: ConsoleEntry[],
  problems: string[],
): Promise<string> {
  const frame = VIEWPORT_FRAME[viewport];
  const shotName = `shot-${viewport}-${theme}.png`;
  const shotPath = path.join(plan.outDir, shotName);
  const recorded = primary && plan.video;
  const sharesScreen = sharesScreenIn(plan);

  const context = await browser.newContext({
    viewport: { width: frame.width, height: frame.height },
    ...(frame.phone && { hasTouch: true, isMobile: true }),
    ...(sharesScreen && { permissions: ["microphone"] }),
    colorScheme: theme,
    reducedMotion: "reduce",
  });

  try {
    if (sharesScreen) await showSharedWindow(await context.newPage(), theme);
    await context.addInitScript(stillPageScript(theme));
    const page = await context.newPage();

    page.on("pageerror", (error) => {
      consoleEntries.push({
        shot: shotName,
        kind: CONSOLE_ENTRY_KIND.PAGE_ERROR,
        text: error.message,
      });
    });

    page.on("console", (message) => {
      if (message.type() !== "error") return;
      consoleEntries.push({
        shot: shotName,
        kind: CONSOLE_ENTRY_KIND.CONSOLE_ERROR,
        text: message.text(),
        location: message.location(),
      });
    });

    const choices = { stage: plan.stage, variant: plan.variant, scenario: plan.scenario };

    await page.goto(webFixtureUrl(base, plan.profile, choices), {
      timeout: primary ? FIRST_LOAD_TIMEOUT_MS : READY_TIMEOUT_MS,
    });
    await waitForAppReady(page, problems);

    if (plan.sidebar && !frame.phone) await showSidebar(page, CLIENT.WEB, problems);

    const act = async () => {
      for (const step of plan.steps) {
        const problem = await runStep(page, CLIENT.WEB, step);

        if (problem !== undefined) problems.push(`${shotName}: ${problem}`);
      }
    };

    if (recorded) {
      const size = { width: frame.width, height: frame.height };

      await recordAround(page, { path: path.join(plan.outDir, "run.webm"), size }, act);
    } else {
      await act();
    }

    if (sharesScreen) {
      const problem = await waitForSharedFrames(page);

      if (problem !== undefined) problems.push(`${shotName}: ${problem}`);
    }

    await page.screenshot({ path: shotPath, animations: "disabled", caret: "hide" });

    if (primary) {
      const snapshot = await page.locator("body").ariaSnapshot({ timeout: READY_TIMEOUT_MS });
      writeFileSync(path.join(plan.outDir, "a11y.yaml"), `${snapshot.trimEnd()}\n`);
    }
  } finally {
    await context.close();
  }

  return shotPath;
}

async function runCapture(plan: CapturePlan): Promise<void> {
  const playwright = loadPlaywright(WEB_ROOT);
  const consoleEntries: ConsoleEntry[] = [];
  let browser: PlaywrightBrowser | undefined;
  let stopWeb: (() => Promise<void>) | undefined;
  let outDirReady = false;

  try {
    const sharesScreen = sharesScreenIn(plan);

    if (sharesScreen) assertDisplayForSharing();
    const web = await serveWeb(WEB_ROOT);
    stopWeb = web.stop;
    browser = await playwright.chromium.launch({
      args: mediaArgs(sharesScreen),
      headless: !sharesScreen,
    });
    rmSync(plan.outDir, { recursive: true, force: true });
    mkdirSync(plan.outDir, { recursive: true });
    outDirReady = true;

    const problems: string[] = [];
    const written: string[] = [];
    let primary = true;

    for (const viewport of plan.viewports) {
      for (const theme of plan.themes) {
        const shot = await captureShot(
          browser,
          web.base,
          plan,
          viewport,
          theme,
          primary,
          consoleEntries,
          problems,
        );

        written.push(shot);
        primary = false;
      }
    }

    const relativeDir = path.relative(REPOSITORY_ROOT, plan.outDir) || plan.outDir;

    say(
      `wrote ${written.length} shot(s), a11y.yaml, console.json${plan.video ? ", run.webm" : ""} in ${relativeDir}`,
    );

    if (consoleEntries.length > 0) {
      say(
        `${consoleEntries.length} console error(s) recorded in ${path.join(relativeDir, "console.json")}`,
      );
    }

    for (const problem of problems) say(`note: ${problem}`);
  } finally {
    if (outDirReady) {
      writeFileSync(
        path.join(plan.outDir, "console.json"),
        `${JSON.stringify(consoleEntries, null, 2)}\n`,
      );
    }

    await browser?.close();
    await stopWeb?.();
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: "boolean", default: false },
      stage: { type: "string" },
      variant: { type: "string" },
      scenario: { type: "string" },
      step: { type: "string", multiple: true },
      viewport: { type: "string", multiple: true },
      theme: { type: "string", multiple: true },
      video: { type: "boolean", default: false },
      sidebar: { type: "boolean", default: false },
      out: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help) {
    say(USAGE);

    return;
  }

  if (values.list) {
    say(formatFeatureMap());

    return;
  }

  const profileArg = positionals[0];

  if (profileArg === undefined) {
    say(USAGE);
    process.exitCode = 1;

    return;
  }

  const profile = profileNamed(profileArg);
  const stage = stageNamed(values.stage, profile);
  const variant = variantNamed(values.variant);
  const scenario = scenarioNamed(values.scenario, profile);
  const steps = (values.step ?? []).map(parseStep);
  const viewports = wantedValues(values.viewport, VIEWPORTS, "viewport");
  const themes = wantedValues(values.theme, THEMES, "theme");

  const outName = [
    profile,
    ...(scenario === undefined ? [] : [scenario]),
    ...(variant === undefined ? [] : [`variant-${variant}`]),
  ].join("-");

  const outDir = path.resolve(values.out ?? path.join(DEFAULT_OUT_ROOT, outName));

  await runCapture({
    profile,
    stage,
    variant,
    scenario,
    steps,
    viewports,
    themes,
    video: values.video,
    sidebar: values.sidebar,
    outDir,
  });
}

await main();
