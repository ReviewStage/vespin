import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { type PlaywrightPage, READY_TIMEOUT_MS, type Theme } from "./driver.ts";
import { REPOSITORY_ROOT } from "./see-fixture.ts";

const SHARED_WINDOW_TITLE = "Shared window";

const BRAND_TOKENS = path.join(REPOSITORY_ROOT, "packages", "ui", "src", "tokens", "brand.css");

const SHARED_FRAMES_DRAWN =
  "[...document.querySelectorAll('video')].filter((video) => video.checkVisibility({ visibilityProperty: true })).every((video) => !video.paused && video.currentTime > 0 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && getComputedStyle(video).opacity === '1')";

const SILENCE = {
  FILE: "vespin-see-silence.wav",
  RATE: 48_000,
  CHANNELS: 1,
  BITS: 16,
  HEADER_BYTES: 44,
  FORMAT_BYTES: 16,
  PCM: 1,
} as const;

const SHARED_WINDOW_STYLE = `
html { color-scheme: light dark; }
body { margin: 0; height: 100vh; display: grid; grid-template-rows: 10vh 1fr; background: var(--ui-color-ground); }
header { background: var(--ui-color-well); border-bottom: 0.5vh solid var(--ui-color-chip-edge); }
main { padding: 8vh 6vw; display: grid; gap: 4.5vh; align-content: start; }
b { height: 8vh; width: 42%; border-radius: 1.5vh; background: var(--ui-color-chip-edge-strong); }
i { height: 5vh; border-radius: 1vh; background: var(--ui-color-chip-selected); }
i:nth-of-type(2) { width: 82%; }
i:nth-of-type(3) { width: 91%; }
u { margin-top: 3vh; height: 9vh; width: 22%; border-radius: 1.5vh; background: var(--ui-color-action-fill); animation: tick 1s steps(2) infinite; }
@keyframes tick { to { width: 22.2%; } }
`;

function silentMicrophone(): string {
  const samples = SILENCE.RATE * SILENCE.CHANNELS;
  const bytesPerSample = SILENCE.BITS / 8;
  const dataBytes = samples * bytesPerSample;
  const header = Buffer.alloc(SILENCE.HEADER_BYTES);

  header.write("RIFF", 0);
  header.writeUInt32LE(SILENCE.HEADER_BYTES - 8 + dataBytes, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(SILENCE.FORMAT_BYTES, 16);
  header.writeUInt16LE(SILENCE.PCM, 20);
  header.writeUInt16LE(SILENCE.CHANNELS, 22);
  header.writeUInt32LE(SILENCE.RATE, 24);
  header.writeUInt32LE(SILENCE.RATE * SILENCE.CHANNELS * bytesPerSample, 28);
  header.writeUInt16LE(SILENCE.CHANNELS * bytesPerSample, 32);
  header.writeUInt16LE(SILENCE.BITS, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataBytes, 40);

  const file = path.join(tmpdir(), SILENCE.FILE);

  writeFileSync(file, Buffer.concat([header, Buffer.alloc(dataBytes)]));

  return file;
}

export function mediaArgs(sharesScreen: boolean): readonly string[] {
  const microphone = [
    "--use-fake-device-for-media-stream",
    `--use-file-for-fake-audio-capture=${silentMicrophone()}`,
  ];

  if (!sharesScreen) {
    return [
      ...microphone,
      "--use-fake-ui-for-media-stream",
      "--auto-select-desktop-capture-source=Entire screen",
    ];
  }

  return [
    ...microphone,
    `--auto-select-tab-capture-source-by-title=${SHARED_WINDOW_TITLE}`,
    "--hide-scrollbars",
  ];
}

export function assertDisplayForSharing(): void {
  if (process.platform !== "linux" || process.env.DISPLAY !== undefined) return;

  throw new Error(
    "The screen-share stage shares a real browser tab, which headless Chromium cannot capture. Run it under a display, such as `xvfb-run -a pnpm see …`.",
  );
}

export async function showSharedWindow(page: PlaywrightPage, theme: Theme): Promise<void> {
  const tokens = readFileSync(BRAND_TOKENS, "utf8");

  await page.setContent(
    `<!doctype html><html data-ui-profile="web" data-ui-theme="${theme}"><head><title>${SHARED_WINDOW_TITLE}</title><style>${tokens}${SHARED_WINDOW_STYLE}</style></head><body><header></header><main><b></b><i></i><i></i><i></i><u></u></main></body></html>`,
  );
}

export async function waitForSharedFrames(page: PlaywrightPage): Promise<string | undefined> {
  return page.waitForFunction(SHARED_FRAMES_DRAWN, undefined, { timeout: READY_TIMEOUT_MS }).then(
    () => undefined,
    () => "a shared-screen preview never drew a frame",
  );
}
