import { readFileSync } from "node:fs";
import path, { matchesGlob } from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const SCREEN_FRAME_GUARD_RULE = "vespin/no-screen-frame-read";

export const SCREEN_SHARE_FILE = "packages/panel/src/call/screen-share.ts";

export const SCREEN_FRAME_SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/u;

const FRAME_READ_NAMES = [
  "MediaRecorder",
  "ImageCapture",
  "MediaStreamTrackProcessor",
  "VideoFrame",
  "captureStream",
  "RTCRtpScriptTransform",
  "createEncodedStreams",
] as const;

export const FRAME_READS: ReadonlySet<string> = new Set(FRAME_READ_NAMES);

export const DISPLAY_MEDIA = "getDisplayMedia";

export const DESKTOP_DISPLAY_MEDIA_FILE = "apps/desktop/src/main/screen-share/display-media.ts";

export const DESKTOP_CAPTURER = "desktopCapturer";

export const CALL_CANVAS_READS: ReadonlySet<string> = new Set([
  "drawImage",
  "toDataURL",
  "toBlob",
  "convertToBlob",
  "getImageData",
  "createImageBitmap",
]);

const CALL_SOURCES = [
  "packages/panel/src/call/**",
  "packages/ui/src/components/call/**",
  "apps/desktop/src/**/call*",
  "apps/desktop/src/**/call*/**",
];

const WATCHED_ROOTS = ["packages/", "apps/"];

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const ScreenFrameReadsFileSchema = Schema.Record(
  NonEmpty,
  Schema.Struct({ names: Schema.Array(Schema.Literals(FRAME_READ_NAMES)), reason: NonEmpty }),
);

const SCREEN_FRAME_READS_FILE = Schema.decodeUnknownSync(
  Schema.fromJsonString(ScreenFrameReadsFileSchema),
  { onExcessProperty: "error" },
)(readFileSync(path.join(PLUGIN_DIRECTORY, "screen-frame-reads.json"), "utf8"));

const NO_NAMES: ReadonlySet<string> = new Set();

export function allowedFrameReads(file: string): ReadonlySet<string> {
  const entry = SCREEN_FRAME_READS_FILE[file];
  return entry === undefined ? NO_NAMES : new Set(entry.names);
}

export function isScreenFrameWatched(file: string): boolean {
  return SCREEN_FRAME_SOURCE.test(file) && WATCHED_ROOTS.some((root) => file.startsWith(root));
}

export function isCallSource(file: string): boolean {
  return CALL_SOURCES.some((glob) => matchesGlob(file, glob));
}

const NAMES_FRAME_READ = new RegExp(
  `\\b(?:${[...FRAME_READS, DISPLAY_MEDIA, DESKTOP_CAPTURER, ...CALL_CANVAS_READS].join("|")})\\b`,
  "u",
);

export function namesScreenFrameRead(text: string): boolean {
  return NAMES_FRAME_READ.test(text);
}
