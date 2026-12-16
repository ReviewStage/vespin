import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { RUN_PROFILE, type RunProfile } from "../../packages/host/src/app-state.ts";
import {
  FIXTURE_STAGE,
  FIXTURE_STAGES,
  type FixtureStage,
  fixtureStageApplies,
  fixtureStageNamed,
} from "../../packages/host/src/fixture-stage.ts";
import {
  FIRST_LOAD_TIMEOUT_MS,
  loadPlaywright,
  type PlaywrightBrowser,
  READY_TIMEOUT_MS,
  runStep,
  serveWeb,
  showSidebar,
  stillPageScript,
  THEMES,
  type Theme,
  waitForAppReady,
} from "./driver.ts";
import { CLIENT, type Step } from "./scenes.ts";
import { formatFeatureMap } from "./see-map.ts";
import { parseStep } from "./see-steps.ts";
import { type Frame, PHONE_FRAME, WIDE_FRAME } from "./viewport.ts";

const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WEB_ROOT = path.join(REPOSITORY_ROOT, "apps", "web");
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
  readonly steps: readonly Step[];
  readonly viewports: readonly Viewport[];
  readonly themes: readonly Theme[];
  readonly video: boolean;
  readonly sidebar: boolean;
  readonly outDir: string;
}

const USAGE = `usage: pnpm see --list
       pnpm see <profile> [--stage <name>] [--step "<dsl>"]...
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

function profileNamed(name: string): RunProfile {
  const matched = Object.values(RUN_PROFILE).find((profile) => profile === name);

  if (matched === undefined) {
    throw new Error(
      `Unknown profile "${name}". Run \`pnpm see --list\` to see available profiles.`,
    );
  }

  return matched;
}

function stageNamed(name: string | undefined, profile: RunProfile): FixtureStage | undefined {
  if (name === undefined) return undefined;
  const matched = fixtureStageNamed(name);

  if (matched === undefined) {
    throw new Error(
      `Unknown stage "${name}" (expected one of ${Object.values(FIXTURE_STAGE).join(", ")})`,
    );
  }

  if (!fixtureStageApplies(matched, profile)) {
    const supported = FIXTURE_STAGES[matched].profiles.join(", ");

    throw new Error(
      `Stage "${matched}" does not apply to profile "${profile}" (supported: ${supported})`,
    );
  }

  return matched;
}

function webFixtureUrl(base: string, profile: RunProfile, stage: FixtureStage | undefined): string {
  const params = new URLSearchParams({ fixture: profile });

  if (stage !== undefined) params.set("stage", stage);

  return new URL(`app?${params}`, base).toString();
}

async function captureShot(
  browser: PlaywrightBrowser,
  base: string,
  plan: CapturePlan,
  viewport: Viewport,
  theme: Theme,
  primary: boolean,
  videoDir: string | undefined,
  consoleEntries: ConsoleEntry[],
  problems: string[],
): Promise<string> {
  const frame = VIEWPORT_FRAME[viewport];
  const shotName = `shot-${viewport}-${theme}.png`;
  const shotPath = path.join(plan.outDir, shotName);
  const recordVideo = primary && plan.video && videoDir !== undefined;

  const context = await browser.newContext({
    viewport: { width: frame.width, height: frame.height },
    ...(frame.phone && { hasTouch: true, isMobile: true }),
    colorScheme: theme,
    reducedMotion: "reduce",
    ...(recordVideo && {
      recordVideo: { dir: videoDir, size: { width: frame.width, height: frame.height } },
    }),
  });

  let videoPath: Promise<string> | undefined;

  try {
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

    await page.goto(webFixtureUrl(base, plan.profile, plan.stage), {
      timeout: primary ? FIRST_LOAD_TIMEOUT_MS : READY_TIMEOUT_MS,
    });
    await waitForAppReady(page, problems);

    if (plan.sidebar && !frame.phone) await showSidebar(page, CLIENT.WEB, problems);

    for (const step of plan.steps) {
      const problem = await runStep(page, CLIENT.WEB, step);

      if (problem !== undefined) problems.push(`${shotName}: ${problem}`);
    }

    await page.screenshot({ path: shotPath, animations: "disabled", caret: "hide" });

    if (primary) {
      const snapshot = await page.locator("body").ariaSnapshot({ timeout: READY_TIMEOUT_MS });
      writeFileSync(path.join(plan.outDir, "a11y.yaml"), `${snapshot.trimEnd()}\n`);
    }

    if (recordVideo) {
      const recorded = page.video();

      if (recorded !== null) videoPath = recorded.path();
    }
  } finally {
    await context.close();
  }

  if (videoPath !== undefined) {
    copyFileSync(await videoPath, path.join(plan.outDir, "run.webm"));
  }

  return shotPath;
}

async function runCapture(plan: CapturePlan): Promise<void> {
  const playwright = loadPlaywright(WEB_ROOT);
  const videoDir = plan.video ? mkdtempSync(path.join(tmpdir(), "see-video-")) : undefined;
  const consoleEntries: ConsoleEntry[] = [];
  let browser: PlaywrightBrowser | undefined;
  let stopWeb: (() => Promise<void>) | undefined;
  let outDirReady = false;

  try {
    const web = await serveWeb(WEB_ROOT);
    stopWeb = web.stop;
    browser = await playwright.chromium.launch();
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
          videoDir,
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

    if (videoDir !== undefined) rmSync(videoDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      list: { type: "boolean", default: false },
      stage: { type: "string" },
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
  const steps = (values.step ?? []).map(parseStep);
  const viewports = wantedValues(values.viewport, VIEWPORTS, "viewport");
  const themes = wantedValues(values.theme, THEMES, "theme");
  const outDir = path.resolve(values.out ?? path.join(DEFAULT_OUT_ROOT, profile));

  await runCapture({
    profile,
    stage,
    steps,
    viewports,
    themes,
    video: values.video,
    sidebar: values.sidebar,
    outDir,
  });
}

await main();
