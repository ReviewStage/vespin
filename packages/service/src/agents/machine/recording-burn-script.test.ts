import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import type { CommandAsk } from "@repo/sandbox";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, it, type TestContext } from "vitest";
import { burnComparisonAsk, burnRecordingGifAsk } from "./recording-burn-script.js";

const run = promisify(execFile);

const FFMPEG_SHIM = [
  "#!/bin/sh",
  'for out in "$@"; do :; done',
  'case "$5" in *.svg) cp -- "$5" "$FRAMES/" ;; esac',
  'printf encoded >"$out"',
].join("\n");

const FFPROBE_SHIM = ["#!/bin/sh", 'printf %s "$PROBED"'].join("\n");

async function burnBox(t: TestContext, video: { readonly width: number; readonly height: number }) {
  const root = await temporaryDirectory(t, "recording-burn-");
  const bin = join(root, "bin");
  const frames = join(root, "frames");
  await mkdir(bin);
  await mkdir(frames);

  for (const [name, shim] of [
    ["ffmpeg", FFMPEG_SHIM],
    ["ffprobe", FFPROBE_SHIM],
  ] as const) {
    await writeFile(join(bin, name), shim);
    await chmod(join(bin, name), 0o755);
  }

  const source = join(root, "recording.webm");
  await writeFile(source, "recorded");

  const env = {
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    FRAMES: frames,
    PROBED: JSON.stringify({ streams: [video], format: { duration: "30" } }),
  };

  return {
    root,
    source,
    drawn: async (ask: CommandAsk, frame: string) => {
      await run(ask.command, [...ask.args], { env });

      return readFile(join(frames, frame), "utf8");
    },
  };
}

function textsOf(svg: string): readonly string[] {
  return [...svg.matchAll(/>([^<>]+)<\/text>/gu)].map((match) => match[1] ?? "");
}

function videoCornersOf(
  svg: string,
  video: { readonly width: number; readonly height: number },
): readonly (readonly number[])[] {
  return [...svg.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/gu)].flatMap(
    (match) => {
      const [x = 0, y = 0, width, height] = match.slice(1).map(Number);

      return width === video.width && height === video.height ? [[x, y]] : [];
    },
  );
}

const chapter = (timeMs: number, text: string): RecordingMark => ({
  kind: RECORDING_MARK_KIND.CHAPTER,
  timeMs,
  text,
});

const step = (timeMs: number, text: string, note?: string): RecordingMark => ({
  kind: RECORDING_MARK_KIND.STEP,
  timeMs,
  text,
  ...(note === undefined ? undefined : { note }),
});

it("draws only the playing chapter's steps once a recording has too many to show", async (t) => {
  const box = await burnBox(t, { width: 1280, height: 720 });

  const marks = [1, 2, 3].flatMap((each) => [
    chapter((each - 1) * 10_000, `Chapter ${each}`),
    ...[1, 2, 3, 4, 5, 6].map((nth) =>
      step((each - 1) * 10_000 + (nth - 1) * 1_000, `Step ${each}.${nth}`),
    ),
  ]);

  const texts = textsOf(await box.drawn(burnRecordingGifAsk(box.source, marks), "state-8.svg"));

  expect(texts).toEqual(expect.arrayContaining(["Chapter 1", "Chapter 2", "Chapter 3"]));
  expect(texts.filter((text) => text.startsWith("Step"))).toEqual(
    [1, 2, 3, 4, 5, 6].map((nth) => `Step 2.${nth}`),
  );
});

it("keeps the playing step in view when noted steps overflow the rail, and escapes its text", async (t) => {
  const box = await burnBox(t, { width: 1280, height: 720 });

  const marks = [
    chapter(0, "Auth & <Setup>"),
    ...Array.from({ length: 14 }, (_, index) =>
      step(index * 1_000, `Click "${index + 1}"`, `Detail ${index + 1}`),
    ),
  ];

  const texts = textsOf(await box.drawn(burnRecordingGifAsk(box.source, marks), "state-13.svg"));

  expect(texts).toContain("Auth &amp; &lt;Setup&gt;");
  expect(texts).toContain("Click &quot;14&quot;");
  expect(texts).not.toContain("Click &quot;1&quot;");
});

for (const [name, video, canvasWidth, corners] of [
  [
    "stacks landscape",
    { width: 1280, height: 720 },
    1280,
    [
      [0, 30],
      [0, 780],
    ],
  ],
  [
    "sets side by side portrait",
    { width: 1206, height: 2622 },
    2412,
    [
      [0, 30],
      [1206, 30],
    ],
  ],
] as const) {
  it(`${name} comparison recordings at their own resolution over both sides' notes`, async (t) => {
    const box = await burnBox(t, video);

    const svg = await box.drawn(
      burnComparisonAsk(
        box.source,
        box.source,
        {
          beforeMarks: [step(0, "Accept invite", "Invite expired")],
          afterMarks: [step(0, "Accept invite", "Joined Acme")],
          beforeLabel: "main",
          afterLabel: "this PR",
        },
        join(box.root, "comparison.mp4"),
        "",
      ),
      "cmp-0.svg",
    );

    expect(svg).toContain(`viewBox="0 0 ${canvasWidth} `);
    expect(videoCornersOf(svg, video)).toEqual(corners);
    expect(textsOf(svg)).toEqual(
      expect.arrayContaining([
        "Before · main",
        "After · this PR",
        "Accept invite",
        "Invite expired",
        "Joined Acme",
      ]),
    );
  });
}
