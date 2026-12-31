import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { RUN_PROFILE } from "../../packages/host/src/app-state.ts";
import { LIVED_IN_SCENARIO } from "../../packages/panel/src/tasks/lived-in-variant.ts";
import {
  type Box,
  FIRST_LOAD_TIMEOUT_MS,
  type Playwright,
  type PlaywrightBrowser,
  type PlaywrightPage,
  recordAround,
  runStep,
  serveWeb,
  THEMES,
  type Theme,
  themedPageScript,
  waitForAppReady,
} from "./driver.ts";
import { loadPlaywright } from "./playwright.ts";
import { CLIENT, STEP, type Step } from "./scenes.ts";
import { profileNamed, REPOSITORY_ROOT, WEB_ROOT, webFixtureUrl } from "./see-fixture.ts";
import { parseStep } from "./see-steps.ts";
import {
  TIP_CLIP,
  TIP_CLIP_BUDGET_BYTES,
  TIP_CLIP_KIND,
  TIP_CLIPS_DIR,
  tipClipFile,
  tipClipProblems,
} from "./tip-clip-budget.ts";
import { KEYCAP_LIT_MS, keycapScript, keycapsScript } from "./tip-keycaps.ts";
import {
  MOTION_FRAME,
  type MotionTip,
  type RecordedTip,
  recipesNamed,
  TIP_RECIPES,
  type TipFocus,
  type TipRecipe,
} from "./tip-recipes.ts";
import { uploadTipClips } from "./upload-tip-clips.ts";
import { WIDE_FRAME } from "./viewport.ts";

const LEAD_MS = 900;
const TAIL_MS = 1_200;
const POSTER_HOLD_MS = 400;
const HYPERFRAMES = "hyperframes@0.10.81";
const FADE_SECONDS = 0.6;
const TYPE_DELAY_MS = 90;
const ASPECT = TIP_CLIP.WIDTH / TIP_CLIP.HEIGHT;
const CRF_STEPS = [24, 27, 30, 33, 36, 40] as const;
const WEBP_QUALITY_STEPS = [80, 70, 60, 50, 40, 30] as const;

const USAGE = `usage: pnpm tips:clips [--upload] [tip-id ...]

Records each tip's clip from the web fixture in light and dark, or renders its
motion graphic with HyperFrames, and writes
${path.relative(REPOSITORY_ROOT, TIP_CLIPS_DIR)}/<id>.<theme>.mp4 and .webp.
Pass --upload with PUBLIC_ASSETS_READ_WRITE_TOKEN set (from
\`vercel env pull --environment=development\`) to upload to vespin-public-assets
and update packages/panel/src/tips/tip-clips.ts.
Tips: ${TIP_RECIPES.map((recipe) => recipe.id).join(", ")}`;

const FFMPEG_MISSING = `ffmpeg with libx264 and libwebp is needed to cut tip clips:
  macOS: brew install ffmpeg
  Linux: sudo apt-get install -y ffmpeg`;

const BROWSER_MISSING =
  "Chromium for Playwright is missing: run `pnpm --dir apps/web exec playwright install chromium`";

interface Take {
  readonly video: string;
  readonly startSeconds: number;
  readonly posterSeconds: number;
  readonly crop: Box;
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

function ffmpeg(args: readonly string[]): void {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    encoding: "utf8",
  });

  if (run.error !== undefined) throw new Error(FFMPEG_MISSING);

  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr.trim()}`);
}

function requireFfmpeg(): void {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-encoders"], { encoding: "utf8" });

  if (run.error !== undefined || run.status !== 0) throw new Error(FFMPEG_MISSING);

  for (const encoder of ["libx264", "libwebp"]) {
    if (!new RegExp(`\\s${encoder}\\s`).test(run.stdout)) {
      throw new Error(`This ffmpeg has no ${encoder} encoder.\n${FFMPEG_MISSING}`);
    }
  }
}

function union(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));

  return { x: left, y: top, width: right - left, height: bottom - top };
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

function cropFor(
  box: Box,
  frame: { readonly width: number; readonly height: number },
  focus: TipFocus,
): Box {
  const width = even(Math.min(focus.width, frame.width));
  const height = even(width / ASPECT);
  const x = Math.min(Math.max(0, Math.round(box.x + focus.left)), frame.width - width);
  const y = Math.min(Math.max(0, Math.round(box.y + focus.top)), frame.height - height);

  return { x, y, width, height };
}

async function boxOf(page: PlaywrightPage, selector: string): Promise<Box | undefined> {
  const boxes: Box[] = [];

  for (const target of await page.locator(selector).all()) {
    const box = (await target.isVisible()) ? await target.boundingBox() : null;

    if (box !== null && box.width > 0 && box.height > 0) boxes.push(box);
  }

  return union(boxes);
}

async function launchBrowser(): Promise<PlaywrightBrowser> {
  const playwright = loadPlaywright<Playwright>();

  try {
    return await playwright.chromium.launch();
  } catch (error) {
    throw new Error(
      `${BROWSER_MISSING}\n${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function runRecordedStep(
  page: PlaywrightPage,
  step: Step,
  keycaps: readonly string[],
): Promise<string | undefined> {
  if (step.kind !== STEP.PRESS || !keycaps.includes(step.keys)) {
    return runStep(page, CLIENT.WEB, step, TYPE_DELAY_MS);
  }

  await page.evaluate(keycapScript(step.keys, true));
  const problem = await runStep(page, CLIENT.WEB, step);
  await page.waitForTimeout(KEYCAP_LIT_MS);
  await page.evaluate(keycapScript(step.keys, false));

  return problem;
}

async function record(
  browser: PlaywrightBrowser,
  base: string,
  recipe: RecordedTip,
  theme: Theme,
  videoDir: string,
): Promise<Take> {
  const profile = profileNamed(recipe.profile);
  const steps = recipe.steps.map(parseStep);
  const frame = { width: WIDE_FRAME.width, height: WIDE_FRAME.height };
  const problems: string[] = [];
  const video = path.join(videoDir, `${recipe.id}.${theme}.webm`);
  const context = await browser.newContext({ viewport: frame, colorScheme: theme });

  try {
    await context.addInitScript(themedPageScript(theme));
    const page = await context.newPage();

    const scenario = profile === RUN_PROFILE.LIVED_IN ? LIVED_IN_SCENARIO.TIP_CLIPS : undefined;

    await page.goto(webFixtureUrl(base, profile, { scenario }), {
      timeout: FIRST_LOAD_TIMEOUT_MS,
    });
    await waitForAppReady(page, problems);

    for (const step of (recipe.setup ?? []).map(parseStep)) {
      const problem = await runStep(page, CLIENT.WEB, step);

      if (problem !== undefined) throw new Error(`${recipe.id} (${theme}): ${problem}`);
    }

    const boxes: Box[] = [];
    const first = await boxOf(page, recipe.crop);

    if (first !== undefined) boxes.push(first);

    if (recipe.keycaps !== undefined) {
      if (first === undefined) {
        throw new Error(`${recipe.id} (${theme}): keycaps need "${recipe.crop}" from the start`);
      }

      await page.evaluate(keycapsScript(recipe.keycaps, cropFor(first, frame, recipe.focus)));
    }

    const opened = performance.now();
    let startSeconds = 0;
    let posterSeconds = 0;
    const since = () => (performance.now() - opened) / 1000;

    await recordAround(page, { path: video, size: frame }, async () => {
      await page.waitForTimeout(LEAD_MS);
      const stepsAt = since();
      startSeconds = stepsAt - LEAD_MS / 1000;
      posterSeconds = stepsAt;

      for (const [index, step] of steps.entries()) {
        if (index === steps.length - 1) {
          await page.waitForTimeout(POSTER_HOLD_MS);
          posterSeconds = since() - POSTER_HOLD_MS / 2000;
        }

        const problem = await runRecordedStep(page, step, recipe.keycaps ?? []);

        if (problem !== undefined) throw new Error(`${recipe.id} (${theme}): ${problem}`);
        const box = await boxOf(page, recipe.crop);

        if (box !== undefined) boxes.push(box);
      }

      const holdMs = (startSeconds + recipe.seconds - since()) * 1000 + TAIL_MS;

      if (holdMs > 0) await page.waitForTimeout(holdMs);
    });

    const box = union(boxes);

    if (box === undefined) {
      throw new Error(`${recipe.id} (${theme}): the crop "${recipe.crop}" never showed`);
    }

    for (const problem of problems) say(`note: ${recipe.id} (${theme}): ${problem}`);

    return { video, startSeconds, posterSeconds, crop: cropFor(box, frame, recipe.focus) };
  } finally {
    await context.close();
  }
}

async function appStyles(base: string): Promise<string> {
  const answer = await fetch(new URL("src/app/app.css?direct", base), {
    headers: { accept: "text/css" },
  });

  if (!answer.ok) throw new Error(`The web client's stylesheet answered ${answer.status}`);
  const styles = await answer.text();

  return styles.replace(/url\(["']?\/@fs(\/[^"')]+)["']?\)/gu, (_, file: string) => {
    const type = path.extname(file) === ".woff2" ? "font/woff2" : "image/png";

    return `url("data:${type};base64,${readFileSync(file, "base64")}")`;
  });
}

async function renderMotion(
  recipe: MotionTip,
  base: string,
  theme: Theme,
  workDir: string,
): Promise<Take> {
  const project = path.join(workDir, `${recipe.id}.${theme}`);
  const video = path.join(workDir, `${recipe.id}.${theme}.motion.mp4`);
  mkdirSync(project);

  writeFileSync(
    path.join(project, "index.html"),
    await recipe.compose(theme, recipe.seconds, await appStyles(base)),
  );

  const run = spawnSync(
    "pnpm",
    [
      "dlx",
      HYPERFRAMES,
      "render",
      project,
      "--quiet",
      "--quality",
      "high",
      "--fps",
      String(TIP_CLIP.FPS),
      "--output",
      video,
    ],
    {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        DO_NOT_TRACK: "1",
        HYPERFRAMES_BROWSER_PATH: loadPlaywright<Playwright>().chromium.executablePath(),
        HYPERFRAMES_CACHE_DIR: path.join(workDir, "hyperframes"),
      },
    },
  );

  if (run.status !== 0) {
    throw new Error(
      `${recipe.id} (${theme}): ${run.error?.message ?? `${run.stdout}${run.stderr}`.trim()}`,
    );
  }

  return {
    video,
    startSeconds: 0,
    posterSeconds: recipe.posterSeconds,
    crop: { x: 0, y: 0, width: MOTION_FRAME.WIDTH, height: MOTION_FRAME.HEIGHT },
  };
}

function cropFilter(crop: Box): string {
  return `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=${TIP_CLIP.WIDTH}:${TIP_CLIP.HEIGHT}:flags=lanczos`;
}

function loopFilter(take: Take, seconds: number): string {
  const holdFrames = Math.round(FADE_SECONDS * TIP_CLIP.FPS) - 1;

  return [
    `[0:v]trim=start=${take.startSeconds.toFixed(3)}:duration=${seconds},setpts=PTS-STARTPTS,`,
    `${cropFilter(take.crop)},fps=${TIP_CLIP.FPS},format=yuv420p,settb=1/${TIP_CLIP.FPS},split[clip][head];`,
    `[head]trim=end_frame=1,loop=loop=${holdFrames}:size=1:start=0,setpts=N/${TIP_CLIP.FPS}/TB,fps=${TIP_CLIP.FPS}[still];`,
    `[clip][still]xfade=transition=fade:duration=${FADE_SECONDS}:offset=${seconds - FADE_SECONDS},`,
    `trim=duration=${seconds}[out]`,
  ].join("");
}

function sizeOf(file: string): number {
  return statSync(file).size;
}

function encodeWithin(
  out: string,
  budget: number,
  tries: readonly number[],
  encode: (setting: number, file: string) => void,
): number {
  for (const setting of tries) {
    encode(setting, out);

    if (sizeOf(out) <= budget) return sizeOf(out);
  }

  throw new Error(`${path.basename(out)} stays over its ${budget / 1024} KB budget`);
}

function cut(take: Take, recipe: TipRecipe, theme: Theme, workDir: string): readonly string[] {
  const video = path.join(workDir, tipClipFile(recipe.id, theme, TIP_CLIP_KIND.VIDEO));
  const poster = path.join(workDir, tipClipFile(recipe.id, theme, TIP_CLIP_KIND.POSTER));

  const videoBytes = encodeWithin(
    video,
    TIP_CLIP_BUDGET_BYTES[TIP_CLIP_KIND.VIDEO],
    CRF_STEPS,
    (crf, file) =>
      ffmpeg([
        "-i",
        take.video,
        "-filter_complex",
        loopFilter(take, recipe.seconds),
        "-map",
        "[out]",
        "-an",
        "-map_metadata",
        "-1",
        "-c:v",
        "libx264",
        "-preset",
        "veryslow",
        "-tune",
        "animation",
        "-crf",
        String(crf),
        "-pix_fmt",
        "yuv420p",
        "-r",
        String(TIP_CLIP.FPS),
        "-movflags",
        "+faststart",
        file,
      ]),
  );

  const posterBytes = encodeWithin(
    poster,
    TIP_CLIP_BUDGET_BYTES[TIP_CLIP_KIND.POSTER],
    WEBP_QUALITY_STEPS,
    (quality, file) =>
      ffmpeg([
        "-i",
        take.video,
        "-ss",
        take.posterSeconds.toFixed(3),
        "-frames:v",
        "1",
        "-vf",
        cropFilter(take.crop),
        "-map_metadata",
        "-1",
        "-c:v",
        "libwebp",
        "-quality",
        String(quality),
        "-compression_level",
        "6",
        file,
      ]),
  );

  say(
    `${recipe.id} ${theme}: ${Math.ceil(videoBytes / 1024)} KB clip, ${Math.ceil(posterBytes / 1024)} KB poster`,
  );

  return [video, poster];
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean", default: false },
      upload: { type: "boolean", default: false },
    },
  });

  if (values.help) {
    say(USAGE);

    return;
  }

  const recipes = recipesNamed(positionals);
  requireFfmpeg();
  const workDir = mkdtempSync(path.join(tmpdir(), "tip-clips-"));
  let browser: PlaywrightBrowser | undefined;
  let stopWeb: (() => Promise<void>) | undefined;

  try {
    browser = await launchBrowser();
    const web = await serveWeb(WEB_ROOT);
    stopWeb = web.stop;
    const written: string[] = [];

    for (const recipe of recipes) {
      for (const theme of THEMES) {
        const take =
          "compose" in recipe
            ? await renderMotion(recipe, web.base, theme, workDir)
            : await record(browser, web.base, recipe, theme, workDir);

        written.push(...cut(take, recipe, theme, workDir));
      }
    }

    mkdirSync(TIP_CLIPS_DIR, { recursive: true });

    for (const file of written) copyFileSync(file, path.join(TIP_CLIPS_DIR, path.basename(file)));

    say(`wrote ${written.length} file(s) in ${path.relative(REPOSITORY_ROOT, TIP_CLIPS_DIR)}`);

    for (const problem of tipClipProblems(recipes, TIP_CLIPS_DIR)) say(`note: ${problem}`);

    if (values.upload) {
      await uploadTipClips(
        recipes.map((recipe) => recipe.id),
        TIP_CLIPS_DIR,
      );
    }
  } finally {
    await browser?.close();
    await stopWeb?.();
    rmSync(workDir, { recursive: true, force: true });
  }
}

await main();
