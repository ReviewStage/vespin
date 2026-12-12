import { RECORDING_FAILURE, type RecordingFailure } from "@repo/features/recording-wire";
import type { CommandAsk } from "@repo/sandbox";
import {
  RECORDER_ALIVE,
  RECORDING_ENCODER,
  RECORDING_START_EXIT,
  RECORDING_START_OUTPUT,
} from "../browser/sandbox-recorder.js";
import { LINK_SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";

const DESKTOP_RECORDING = {
  LOCK_WAIT_SECONDS: 10,
  READY_WAIT_TENTHS: 50,
  STOP_POLL_SECONDS: 0.2,
  PROGRESS_SECONDS: 0.2,
} as const;

const DESKTOP_RECORDER_NAME = "agent-desktop-recording";

const [FIRST_PASS, ...SMALLER_PASSES] = RECORDING_ENCODER.PASSES;

const VP9_ARGS = RECORDING_ENCODER.VP9.join(" ");

const failed = (reason: RecordingFailure) => `end '${JSON.stringify({ ok: false, reason })}'`;

const DESKTOP_MARKS_FINISH_SOURCE = [
  'const fs = require("node:fs");',
  'const path = require("node:path");',
  "const [dir, secondsArg, bytesArg] = process.argv.slice(1);",
  "const seconds = Number(secondsArg);",
  "const bytes = Number(bytesArg);",
  "const durationMs = Math.round(seconds * 1000);",
  "let started = 0;",
  'try { const ready = JSON.parse(fs.readFileSync(path.join(dir, "ready"), "utf8")); if (typeof ready.at === "number") started = ready.at; } catch {}',
  "const marks = [];",
  'const file = path.join(dir, "marks.jsonl");',
  "if (fs.existsSync(file)) {",
  '  for (const line of fs.readFileSync(file, "utf8").split("\\n")) {',
  "    if (!line.trim()) continue;",
  "    try {",
  "      const entry = JSON.parse(line);",
  '      if (!entry || typeof entry.kind !== "string" || typeof entry.text !== "string") continue;',
  '      const atMs = typeof entry.atMs === "number" ? entry.atMs : started;',
  "      const timeMs = Math.max(0, Math.min(durationMs, Math.round(atMs - started)));",
  "      marks.push(entry.note === undefined ? { kind: entry.kind, timeMs, text: entry.text } : { kind: entry.kind, timeMs, text: entry.text, note: entry.note });",
  "    } catch {}",
  "  }",
  "}",
  "console.log(JSON.stringify({ ok: true, seconds, bytes, marks }));",
].join("\n");

const RECORDER_SCRIPT = [
  "set -u",
  'dir="$1" display="$2" width="$3" height="$4" max="$5" bytes="$6" finish_marks="$7"',
  'capture="$dir/capture.webm" out="$dir/recording.webm"',
  'end() { printf "%s" "$1" >"$dir/done.tmp" && mv "$dir/done.tmp" "$dir/done.json"; exit 0; }',
  `ffmpeg -nostdin -loglevel error -f x11grab -draw_mouse 1 -framerate ${RECORDING_ENCODER.FPS} -video_size "$width"x"$height" -i ":$display" -t "$max" -an -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" ${VP9_ARGS} -crf ${FIRST_PASS.crf} -progress "$dir/progress" -stats_period ${DESKTOP_RECORDING.PROGRESS_SECONDS} -y "$capture" &`,
  "ff=$!",
  "tries=0",
  'until [ -s "$dir/progress" ] || ! kill -0 "$ff" 2>/dev/null; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${DESKTOP_RECORDING.READY_WAIT_TENTHS} ] || break`,
  "  sleep 0.1",
  "done",
  '! kill -0 "$ff" 2>/dev/null || printf \'{"at":%s}\\n\' "$(date +%s%3N)" >"$dir/ready"',
  "stopping=",
  'while kill -0 "$ff" 2>/dev/null; do',
  '  if [ -z "$stopping" ] && [ -e "$dir/stop" ]; then kill -INT "$ff"; stopping=1; fi',
  `  sleep ${DESKTOP_RECORDING.STOP_POLL_SECONDS}`,
  "done",
  'wait "$ff"',
  `[ -s "$capture" ] || ${failed(RECORDING_FAILURE.UNREACHABLE)}`,
  `seconds=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$capture" 2>/dev/null | awk '$1 > 0 { printf "%.1f", $1 }')`,
  `[ -n "$seconds" ] || ${failed(RECORDING_FAILURE.ENCODER)}`,
  'size=$(stat -c %s -- "$capture")',
  'kept() { if [ -s "$dir/marks.jsonl" ] && command -v node >/dev/null 2>&1; then marked=$(node --no-warnings -e "$finish_marks" "$dir" "$seconds" "$size" 2>/dev/null) && [ -n "$marked" ] && end "$marked"; fi; end "{\\"ok\\":true,\\"seconds\\":$seconds,\\"bytes\\":$size}"; }',
  'if [ "$size" -le "$bytes" ]; then mv "$capture" "$out"; kept; fi',
  `for pass in ${SMALLER_PASSES.map(({ crf, height }) => `"${crf} ${height}"`).join(" ")}; do`,
  '  read -r crf height <<<"$pass"',
  `  ffmpeg -nostdin -loglevel error -i "$capture" -an -vf "scale=-2:$height" ${VP9_ARGS} -crf "$crf" -y "$out" || ${failed(RECORDING_FAILURE.ENCODER)}`,
  '  size=$(stat -c %s -- "$out")',
  '  if [ "$size" -le "$bytes" ]; then rm -f "$capture"; kept; fi',
  "done",
  'rm -f "$capture" "$out"',
  `end "{\\"ok\\":false,\\"reason\\":\\"${RECORDING_FAILURE.TOO_LARGE}\\",\\"bytes\\":$size}"`,
].join("\n");

const START_SCRIPT = [
  "set -u",
  'display="$1" width="$2" height="$3" state="$HOME/$4" max="$5" bytes="$6" recorder="$7" finish_marks="$8"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'dir="$state/recording"',
  RECORDER_ALIVE,
  'mkdir -p "$state" && chmod 700 "$state"',
  'exec 8>"$state/recording.lock"',
  `flock -w ${DESKTOP_RECORDING.LOCK_WAIT_SECONDS} 8 || { echo 'another recording is starting' >&2; exit ${RECORDING_START_EXIT.NOT_STARTED}; }`,
  `if [ ! -e "$dir/done.json" ] && alive; then echo ${RECORDING_START_OUTPUT.RUNNING}; exit 0; fi`,
  `command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo 'no encoder in the image' >&2; exit ${RECORDING_START_EXIT.NO_ENCODER}; }`,
  'rm -rf "$dir" && mkdir -p "$dir" && chmod 700 "$dir"',
  `setsid bash -c "$recorder" ${DESKTOP_RECORDER_NAME} "$dir" "$display" "$width" "$height" "$max" "$bytes" "$finish_marks" >"$dir/recorder.log" 2>&1 </dev/null 8>&- &`,
  'echo "$!" >"$dir/pid"',
  "tries=0",
  'until [ -e "$dir/ready" ] || [ -e "$dir/done.json" ]; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${DESKTOP_RECORDING.READY_WAIT_TENTHS + 10} ] || { echo 'the recorder did not start' >&2; exit ${RECORDING_START_EXIT.NOT_STARTED}; }`,
  "  sleep 0.1",
  "done",
  `[ -e "$dir/ready" ] && [ ! -e "$dir/done.json" ] || { echo 'the recorder could not grab the display' >&2; tail -n 5 "$dir/recorder.log" >&2; exit ${RECORDING_START_EXIT.NOT_STARTED}; }`,
  `echo ${RECORDING_START_OUTPUT.STARTED}`,
].join("\n");

export interface RecordedDisplay {
  readonly display: number;
  readonly width: number;
  readonly height: number;
  readonly stateDirectory: string;
}

export function desktopRecordingVideo(stateDirectory: string): string {
  return `${stateDirectory}/recording/recording.webm`;
}

export function startDesktopRecording(
  shown: RecordedDisplay,
  maxSeconds: number,
  maxBytes: number,
): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      START_SCRIPT,
      DESKTOP_RECORDER_NAME,
      String(shown.display),
      String(shown.width),
      String(shown.height),
      shown.stateDirectory,
      String(maxSeconds),
      String(maxBytes),
      RECORDER_SCRIPT,
      DESKTOP_MARKS_FINISH_SOURCE,
    ],
  };
}
