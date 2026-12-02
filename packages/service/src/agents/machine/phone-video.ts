import { mp4IsSoundOnly, PHONE_VIDEO_BOUNDS, streamableMp4 } from "@repo/features/video-signature";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import {
  type SandboxUpload,
  UPLOAD_FUNCTION,
  UPLOAD_URL_VARIABLE,
  uploadCommandParts,
} from "./sandbox-upload.js";

const PHONE_VIDEO_EXIT = {
  NO_FILE: 3,
  NO_ENCODER: 4,
  ENCODER: 5,
  TOO_LARGE: 6,
} as const;

const AUDIO_BITRATE = "64k";

const PHONE_VIDEO_SCRIPT_NAME = "phone-video";

const PHONE_AUDIO_SCRIPT_NAME = "phone-audio";

const AUDIO_ENCODINGS = ["128k", "64k", "32k"] as const;

const ENCODE_SECONDS = 60;

const ENCODINGS = [
  { crf: 28, scale: "trunc(iw/2)*2:trunc(ih/2)*2" },
  { crf: 34, scale: "-2:'min(720,trunc(ih/2)*2)'" },
  { crf: 40, scale: "-2:'min(480,trunc(ih/2)*2)'" },
] as const;

const COPY_PREAMBLE = [
  "set -u -o pipefail",
  'src="$1" max="$2"; shift 2',
  'headers=(); for h in "$@"; do headers+=(-H "$h"); done',
  UPLOAD_FUNCTION,
  `deliver() { if [ -n "\${${UPLOAD_URL_VARIABLE}:-}" ]; then upload "$1" && stat -c %s -- "$1"; else base64 -w 0 <"$1"; fi; }`,
];

const PHONE_VIDEO_SCRIPT = [
  ...COPY_PREAMBLE,
  `[ -f "$src" ] && [ -r "$src" ] || exit ${PHONE_VIDEO_EXIT.NO_FILE}`,
  `command -v ffmpeg >/dev/null 2>&1 || exit ${PHONE_VIDEO_EXIT.NO_ENCODER}`,
  "out=$(mktemp -d) || exit 1",
  "trap 'rm -rf \"$out\"' EXIT",
  ...ENCODINGS.flatMap(({ crf, scale }) => [
    `timeout ${ENCODE_SECONDS} ffmpeg -nostdin -loglevel error -protocol_whitelist file -f matroska -i "file:$src" -map 0:v:0 -map "0:a:0?" -c:v libx264 -preset veryfast -crf ${crf} -pix_fmt yuv420p -vf "scale=${scale}" -c:a aac -b:a ${AUDIO_BITRATE} -movflags +faststart -f mp4 -y "$out/copy.mp4" || exit ${PHONE_VIDEO_EXIT.ENCODER}`,
    '[ "$(stat -c %s "$out/copy.mp4")" -le "$max" ] && { deliver "$out/copy.mp4"; exit $?; }',
  ]),
  `exit ${PHONE_VIDEO_EXIT.TOO_LARGE}`,
].join("\n");

const PHONE_AUDIO_SCRIPT = [
  ...COPY_PREAMBLE,
  `[ -f "$src" ] && [ -r "$src" ] || exit ${PHONE_VIDEO_EXIT.NO_FILE}`,
  `command -v ffmpeg >/dev/null 2>&1 || exit ${PHONE_VIDEO_EXIT.NO_ENCODER}`,
  "out=$(mktemp -d) || exit 1",
  "trap 'rm -rf \"$out\"' EXIT",
  ...AUDIO_ENCODINGS.flatMap((bitrate) => [
    `timeout ${ENCODE_SECONDS} ffmpeg -nostdin -loglevel error -protocol_whitelist file -f ogg -i "file:$src" -map 0:a:0 -vn -c:a aac -b:a ${bitrate} -movflags +faststart -f mp4 -y "$out/copy.m4a" || exit ${PHONE_VIDEO_EXIT.ENCODER}`,
    '[ "$(stat -c %s "$out/copy.m4a")" -le "$max" ] && { deliver "$out/copy.m4a"; exit $?; }',
  ]),
  `exit ${PHONE_VIDEO_EXIT.TOO_LARGE}`,
].join("\n");

export function phoneVideoAsk(path: string): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      PHONE_VIDEO_SCRIPT,
      PHONE_VIDEO_SCRIPT_NAME,
      path,
      String(PHONE_VIDEO_BOUNDS.MAX_BYTES),
    ],
  };
}

export function phoneVideoOf(run: Pick<CommandRun, "exitCode" | "stdout">): Uint8Array | undefined {
  if (run.exitCode !== 0) return undefined;
  const bytes = new Uint8Array(Buffer.from(run.stdout.trim(), "base64"));

  if (bytes.byteLength > PHONE_VIDEO_BOUNDS.MAX_BYTES || !streamableMp4(bytes)) return undefined;

  return bytes;
}

export function phoneAudioAsk(path: string): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      PHONE_AUDIO_SCRIPT,
      PHONE_AUDIO_SCRIPT_NAME,
      path,
      String(PHONE_VIDEO_BOUNDS.MAX_BYTES),
    ],
  };
}

export function phoneAudioOf(run: Pick<CommandRun, "exitCode" | "stdout">): Uint8Array | undefined {
  if (run.exitCode !== 0) return undefined;
  const bytes = new Uint8Array(Buffer.from(run.stdout.trim(), "base64"));

  if (bytes.byteLength > PHONE_VIDEO_BOUNDS.MAX_BYTES || !mp4IsSoundOnly(bytes)) return undefined;

  return bytes;
}

export function phoneVideoUploadAsk(path: string, upload: SandboxUpload): CommandAsk {
  const parts = uploadCommandParts(upload);

  return {
    command: "bash",
    args: [
      "-c",
      PHONE_VIDEO_SCRIPT,
      PHONE_VIDEO_SCRIPT_NAME,
      path,
      String(PHONE_VIDEO_BOUNDS.MAX_BYTES),
      ...parts.headers,
    ],
    env: parts.env,
  };
}

export function phoneAudioUploadAsk(path: string, upload: SandboxUpload): CommandAsk {
  const parts = uploadCommandParts(upload);

  return {
    command: "bash",
    args: [
      "-c",
      PHONE_AUDIO_SCRIPT,
      PHONE_AUDIO_SCRIPT_NAME,
      path,
      String(PHONE_VIDEO_BOUNDS.MAX_BYTES),
      ...parts.headers,
    ],
    env: parts.env,
  };
}

export function copyUploaded(run: Pick<CommandRun, "exitCode">): boolean {
  return run.exitCode === 0;
}
