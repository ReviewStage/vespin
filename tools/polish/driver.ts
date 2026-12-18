import { type ChildProcess, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { READY_SCRIPT } from "./ready.ts";
import { type Client, pressedOn, STEP, type Step } from "./scenes.ts";
import { scrollScript } from "./scroll.ts";

export const THEME = { LIGHT: "light", DARK: "dark" } as const;

export type Theme = (typeof THEME)[keyof typeof THEME];

export const THEMES: readonly Theme[] = Object.values(THEME);

export const STAGE_SELECTOR = ".app-stage";
export const FIRST_LOAD_TIMEOUT_MS = 180_000;
export const READY_TIMEOUT_MS = 30_000;
export const READING_TIMEOUT_MS = 10_000;
const LOAD_SETTLE_MS = 1_200;
const STEP_TIMEOUT_MS = 5_000;
export const STEP_SETTLE_MS = 400;

const RECORDING_CUT = {
  LEAD_IN_MS: 500,
  TAIL_MS: 500,
} as const;

const STILL_MOTION_CSS = `
:root, body {
  --ui-duration-shape: 0s !important;
  --ui-duration-exit: 0s !important;
  --ui-duration-quick: 0s !important;
  --ui-duration-fast: 0s !important;
  --ui-duration-hover: 0s !important;
  --ui-duration-pane: 0s !important;
  --ui-late-delay: 0s !important;
  --ui-hint-delay: 0s !important;
  --ui-settle-delay: 0s !important;
  --ui-loop-motion: paused !important;
  --ui-scroll-glide: auto !important;
}`;

export function stillPageScript(theme: Theme): string {
  return themedPageScript(theme, STILL_MOTION_CSS);
}

export function themedPageScript(theme: Theme, css = ""): string {
  return `
(() => {
  const style = document.createElement("style");
  style.textContent = ${JSON.stringify(css)};
  const hold = (root) => {
    if (root.getAttribute("data-ui-theme") !== ${JSON.stringify(theme)}) root.setAttribute("data-ui-theme", ${JSON.stringify(theme)});
    if (!style.isConnected) root.append(style);
  };
  const lay = (root) => {
    hold(root);
    new MutationObserver(() => hold(root)).observe(root, { attributes: true, attributeFilter: ["data-ui-theme"] });
  };
  if (document.documentElement) lay(document.documentElement);
  else new MutationObserver((_, observer) => { if (document.documentElement) { observer.disconnect(); lay(document.documentElement); } }).observe(document, { childList: true });
})();`;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface RoleOptions {
  readonly name?: string;
  readonly exact?: boolean;
}

interface TimeoutOptions {
  readonly timeout: number;
}

interface ClickOptions extends TimeoutOptions {
  readonly button?: "right";
}

interface ScreenshotOptions {
  readonly path: string;
  readonly animations: "disabled";
  readonly caret: "hide";
}

interface MediaOptions {
  readonly colorScheme: Theme;
  readonly reducedMotion: "reduce";
}

interface FrameSize {
  readonly width: number;
  readonly height: number;
}

interface ScreencastOptions {
  readonly path: string;
  readonly size: FrameSize;
}

interface PlaywrightScreencast {
  start(options: ScreencastOptions): Promise<object>;
  stop(): Promise<void>;
}

interface ContextOptions extends Partial<MediaOptions> {
  readonly viewport: { readonly width: number; readonly height: number };
  readonly hasTouch?: boolean;
  readonly isMobile?: boolean;
  readonly permissions?: readonly string[];
}

interface ElectronLaunchOptions extends TimeoutOptions {
  readonly executablePath: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
}

interface PlaywrightConsoleLocation {
  readonly url?: string;
  readonly lineNumber?: number;
  readonly columnNumber?: number;
}

interface PlaywrightConsoleMessage {
  type(): string;
  text(): string;
  location(): PlaywrightConsoleLocation;
}

interface PlaywrightLocator {
  first(): PlaywrightLocator;
  all(): Promise<PlaywrightLocator[]>;
  getByRole(role: string, options: RoleOptions): PlaywrightLocator;
  click(options: ClickOptions): Promise<void>;
  hover(options: TimeoutOptions): Promise<void>;
  waitFor(options: TimeoutOptions): Promise<void>;
  isVisible(): Promise<boolean>;
  boundingBox(): Promise<Box | null>;
  screenshot(options: ScreenshotOptions): Promise<Buffer>;
  ariaSnapshot(options?: TimeoutOptions): Promise<string>;
}

export interface PlaywrightPage {
  url(): string;
  goto(url: string, options?: TimeoutOptions): Promise<void>;
  setContent(html: string): Promise<void>;
  waitForSelector(selector: string, options?: TimeoutOptions): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  waitForFunction(script: string, arg: undefined, options?: { timeout: number }): Promise<void>;
  evaluate<Result>(script: string): Promise<Result>;
  emulateMedia(options: MediaOptions): Promise<void>;
  screenshot(options: ScreenshotOptions): Promise<Buffer>;
  screencast: PlaywrightScreencast;
  on(event: "pageerror", listener: (error: Error) => void): void;
  on(event: "console", listener: (message: PlaywrightConsoleMessage) => void): void;
  on(event: "crash", listener: () => void): void;
  getByRole(role: string, options: RoleOptions): PlaywrightLocator;
  getByText(text: string): PlaywrightLocator;
  locator(selector: string): PlaywrightLocator;
  keyboard: {
    press(keys: string): Promise<void>;
    type(text: string, options?: { readonly delay: number }): Promise<void>;
  };
}

interface PlaywrightContext {
  addInitScript(script: string): Promise<void>;
  newPage(): Promise<PlaywrightPage>;
  close(): Promise<void>;
}

export interface PlaywrightBrowser {
  newContext(options: ContextOptions): Promise<PlaywrightContext>;
  close(): Promise<void>;
}

export interface PlaywrightHandle {
  evaluate<Arg, Result>(
    script: (value: never, arg: Arg) => Result,
    arg: Arg,
  ): Promise<Awaited<Result>>;
}

export interface ElectronApplication {
  windows(): PlaywrightPage[];
  browserWindow(page: PlaywrightPage): Promise<PlaywrightHandle>;
  waitForEvent(event: "window", options: TimeoutOptions): Promise<PlaywrightPage>;
  evaluate<Arg, Result>(
    script: (electron: never, arg: Arg) => Result,
    arg: Arg,
  ): Promise<Awaited<Result>>;
  process(): ChildProcess;
}

interface BrowserLaunchOptions {
  readonly args?: readonly string[];
  readonly headless?: boolean;
}

export interface Playwright {
  chromium: { launch(options?: BrowserLaunchOptions): Promise<PlaywrightBrowser> };
  _electron: { launch(options: ElectronLaunchOptions): Promise<ElectronApplication> };
}

export interface Served {
  readonly base: string;
  readonly stop: () => Promise<void>;
}

function resolvePlaywrightPath(webRoot?: string): string {
  const candidates: Array<() => string> = [
    () => createRequire(import.meta.url).resolve("playwright"),
  ];

  if (webRoot !== undefined) {
    candidates.push(() => createRequire(path.join(webRoot, "package.json")).resolve("playwright"));
  }

  candidates.push(() => {
    const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();

    return createRequire(import.meta.url).resolve(path.join(root, "playwright"));
  });

  for (const resolve of candidates) {
    try {
      return resolve();
    } catch {}
  }

  throw new Error(
    "Playwright is not installed: run `./scripts/bootstrap.sh` or `npm install -g playwright && playwright install chromium`",
  );
}

export function loadPlaywright(webRoot?: string): Playwright {
  const resolved = resolvePlaywrightPath(webRoot);

  if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined) {
    const localBrowsers = path.join(
      path.dirname(resolved),
      "node_modules",
      "playwright-core",
      ".local-browsers",
    );

    if (existsSync(localBrowsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
  }

  // SAFETY: the resolved playwright package's main export is the module `Playwright` names.
  return createRequire(import.meta.url)(resolved) as Playwright;
}

export async function viteOf(appRoot: string): Promise<typeof import("vite")> {
  const require = createRequire(path.join(appRoot, "package.json"));

  // SAFETY: the module resolved is the app's own Vite, which `typeof import("vite")` describes.
  return (await import(require.resolve("vite"))) as typeof import("vite");
}

export async function serveWeb(webRoot: string): Promise<Served> {
  const { createServer } = await viteOf(webRoot);

  const server = await createServer({
    root: webRoot,
    logLevel: "warn",
    server: { port: 0, host: "127.0.0.1", strictPort: false, open: false },
  });

  await server.listen();
  const base = server.resolvedUrls?.local[0];

  if (base === undefined)
    throw new Error("The web client's development server did not say its address");

  return { base, stop: () => server.close() };
}

function targetOf(
  page: PlaywrightPage,
  target: {
    readonly role: string;
    readonly name: string;
    readonly exact?: boolean;
    readonly within?: { readonly role: string; readonly name?: string };
  },
): PlaywrightLocator {
  const scope =
    target.within === undefined
      ? page
      : page.getByRole(target.within.role, { name: target.within.name }).first();

  return scope.getByRole(target.role, { name: target.name, exact: target.exact === true }).first();
}

export async function runStep(
  page: PlaywrightPage,
  client: Client,
  step: Step,
  typeDelayMs = 0,
): Promise<string | undefined> {
  const options = { timeout: STEP_TIMEOUT_MS };

  try {
    switch (step.kind) {
      case STEP.PRESS:
        await page.keyboard.press(pressedOn(step.keys, client));
        break;
      case STEP.CLICK:
        await targetOf(page, step).click(options);
        break;
      case STEP.RIGHT_CLICK:
        await targetOf(page, step).click({ ...options, button: "right" });
        break;
      case STEP.HOVER:
        await targetOf(page, step).hover(options);
        break;
      case STEP.TYPE:
        await page.keyboard.type(step.text, { delay: typeDelayMs });
        break;
      case STEP.WAIT_FOR_TEXT:
        await page.getByText(step.text).first().waitFor(options);
        break;
      case STEP.SCROLL:
        if (!(await page.evaluate<boolean>(scrollScript(step.role, step.by)))) {
          throw new Error(`No ${step.role} to scroll`);
        }

        break;
    }

    await page.waitForTimeout(STEP_SETTLE_MS);

    return undefined;
  } catch {
    return `step ${step.kind} ${JSON.stringify(step)} found nothing`;
  }
}

export async function showSidebar(
  page: PlaywrightPage,
  client: Client,
  problems: string[],
): Promise<void> {
  const toggle = page.getByRole("button", { name: "Show sidebar", exact: true }).first();

  if (!(await toggle.isVisible())) return;

  const problem = await runStep(page, client, {
    kind: STEP.CLICK,
    role: "button",
    name: "Show sidebar",
  });

  if (problem !== undefined) problems.push(problem);
}

export async function waitForAppReady(page: PlaywrightPage, problems: string[]): Promise<void> {
  await page.waitForSelector(STAGE_SELECTOR, { timeout: READY_TIMEOUT_MS });
  await page.evaluate("document.fonts.ready.then(() => true)");
  await page.waitForTimeout(LOAD_SETTLE_MS);

  try {
    await page.waitForFunction(READY_SCRIPT, undefined, { timeout: READING_TIMEOUT_MS });
  } catch {
    problems.push("still reading when shot");
  }
}

export type RecordedPage = Pick<PlaywrightPage, "screencast" | "waitForTimeout">;

export async function recordAround(
  page: RecordedPage,
  video: ScreencastOptions,
  act: () => Promise<void>,
): Promise<void> {
  await page.screencast.start(video);

  try {
    await page.waitForTimeout(RECORDING_CUT.LEAD_IN_MS);
    await act();
    await page.waitForTimeout(RECORDING_CUT.TAIL_MS);
  } finally {
    await page.screencast.stop();
  }
}
