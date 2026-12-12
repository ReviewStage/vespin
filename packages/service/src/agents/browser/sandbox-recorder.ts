import { PLAYWRIGHT_PIN } from "@repo/agent-runner/pins";
import {
  RECORDING_FAILURE,
  RECORDING_LIMITS,
  type RecordingFailure,
  type RecordingMark,
  type RecordingMarkInput,
  recordingMarkSchema,
  recordingMarksReadSchema,
} from "@repo/features/recording-wire";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { Option, Schema } from "effect";
import { resolveRecordingMarks } from "../recording-marks.js";
import { RECORDING_TIMELINE_SOURCE } from "../recording-timeline.js";
import { LINK_SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";
import {
  RECORDING_ACTIVITY_BINDING,
  RECORDING_CURSOR_SOURCE,
  RECORDING_CURSOR_STOP,
} from "./recording-cursor.js";
import { SANDBOX_BROWSER } from "./sandbox-browser.js";

export const SANDBOX_RECORDING = {
  DIRECTORY: `${SANDBOX_BROWSER.STATE_DIRECTORY}/recording`,
  VIDEO: `${SANDBOX_BROWSER.STATE_DIRECTORY}/recording/recording.webm`,
  READY_WAIT_TENTHS: 50,
  DONE_WAIT_TENTHS: 800,
} as const;

export const RECORDING_ENCODER = {
  FPS: 10,
  VP9: ["-c:v", "libvpx-vp9", "-b:v", "0", "-deadline", "realtime", "-speed", "8", "-row-mt", "1"],
  PASSES: [
    { crf: 36, height: 0 },
    { crf: 44, height: 600 },
    { crf: 52, height: 400 },
  ],
} as const;

export const RECORDING_START_EXIT = {
  NO_ENCODER: 4,
  NOT_STARTED: 5,
} as const;

export const RECORDING_SCRIPT_NAME = "agent-recording";

export const RECORDING_START_OUTPUT = { STARTED: "started", RUNNING: "running" } as const;

const RECORDING_PAINTED_SOURCE =
  'performance.getEntriesByName("first-contentful-paint").length > 0';

export const RECORDER_SOURCE = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const [port, dir, maxSecondsArg, maxBytesArg, ffmpeg, widthArg, heightArg] = process.argv.slice(1);
const maxSeconds = Number(maxSecondsArg);
const maxBytes = Number(maxBytesArg);
const width = Number(widthArg);
const height = Number(heightArg);
const FPS = ${RECORDING_ENCODER.FPS};
const VP9 = ${JSON.stringify(RECORDING_ENCODER.VP9)};
const PASSES = ${JSON.stringify(RECORDING_ENCODER.PASSES)};
const TAIL_SECONDS = 0.5;
const frames = [];
const navigations = [];
const activities = [];
const MAX_RAW_NAVIGATIONS = ${RECORDING_LIMITS.MAX_MARKS * 2};
const MAX_ACTIVITIES = 4096;
const ACTIVITY_BINDING = ${JSON.stringify(RECORDING_ACTIVITY_BINDING)};
const recordActivity = (atMs) => {
  if (activities.length >= MAX_ACTIVITIES) return;
  const last = activities[activities.length - 1];
  if (last !== undefined && atMs - last < 200) return;
  activities.push(atMs);
};
${RECORDING_TIMELINE_SOURCE}
const casting = new Set();
const contexts = new Map();
const pages = new Map();
const answers = new Map();
let ended = false;
let next = 0;
const recordNav = (rawUrl) => {
  if (typeof rawUrl !== "string" || (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://"))) return;
  if (navigations.length >= MAX_RAW_NAVIGATIONS) return;
  let url;
  try {
    const parsed = new URL(rawUrl);
    url = parsed.origin + parsed.pathname;
  } catch {
    return;
  }
  const last = navigations[navigations.length - 1];
  if (last && last.url === url) return;
  navigations.push({ atMs: Date.now(), url });
};
const readMarks = (firstWallMs, durationMs) => {
  const file = path.join(dir, "marks.jsonl");
  if (!fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, "utf8").split("\\n")) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (!entry || typeof entry.kind !== "string" || typeof entry.text !== "string") continue;
      const atMs = typeof entry.atMs === "number" ? entry.atMs : firstWallMs;
      const timeMs = Math.max(0, Math.min(durationMs, Math.round(atMs - firstWallMs)));
      out.push(entry.note === undefined ? { kind: entry.kind, timeMs, text: entry.text } : { kind: entry.kind, timeMs, text: entry.text, note: entry.note });
    } catch {}
  }
  return out;
};
const CURSOR_SOURCE = ${JSON.stringify(RECORDING_CURSOR_SOURCE)};
const CURSOR_STOP = ${JSON.stringify(RECORDING_CURSOR_STOP)};
const PAINTED_SOURCE = ${JSON.stringify(RECORDING_PAINTED_SOURCE)};
const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
const end = (word) => {
  fs.rmSync(path.join(dir, "frames"), { recursive: true, force: true });
  write("done.json", word);
  process.exit(0);
};
const encode = (out, crf, scale, timeline) =>
  new Promise((resolve) => {
    const args = ["-loglevel", "error", "-f", "image2pipe", "-avioflags", "direct", "-fpsprobesize", "0", "-probesize", "32", "-analyzeduration", "0", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "pipe:0", "-an"];
    args.push("-vf", scale ? "scale=-2:" + scale : "scale=trunc(iw/2)*2:trunc(ih/2)*2");
    args.push(...VP9, "-crf", String(crf), "-y", out);
    const child = spawn(ffmpeg, args, { stdio: ["pipe", "ignore", "inherit"] });
    child.on("error", () => resolve(false));
    child.on("close", (code) => resolve(code === 0));
    const first = frames[0].at;
    const totalCompressedSeconds = timeline.compressedDurationMs / 1000;
    let index = 0;
    const feed = async () => {
      for (let tick = 0; tick / FPS <= totalCompressedSeconds; tick += 1) {
        const sourceMs = mapCompressedMs(timeline, (tick * 1000) / FPS);
        const at = first + sourceMs / 1000;
        while (index + 1 < frames.length && frames[index + 1].at <= at) index += 1;
        if (!child.stdin.write(fs.readFileSync(frames[index].file))) await new Promise((r) => child.stdin.once("drain", r));
      }
      child.stdin.end();
    };
    child.stdin.on("error", () => undefined);
    feed().catch(() => child.stdin.destroy());
  });
const finish = async (socket, send) => {
  if (ended) return;
  ended = true;
  for (const sessionId of casting) send("Page.stopScreencast", {}, sessionId);
  // Every frame the pointer was drawn into is cleaned, not the main frame alone.
  for (const [sessionId, ids] of contexts) {
    for (const contextId of ids) send("Runtime.evaluate", { expression: CURSOR_STOP, contextId }, sessionId);
  }
  await new Promise((resolve) => setTimeout(resolve, 200));
  try { socket.close(); } catch {}
  if (frames.length === 0) return end({ ok: false, reason: "empty" });
  // A frame a page drew before it had content is left out, unless no frame had any.
  const drawn = frames.filter((frame) => frame.painted);
  if (drawn.length > 0) frames.splice(0, frames.length, ...drawn);
  const rawDurationMs = Math.max(0, Math.round((frames[frames.length - 1].at - frames[0].at + TAIL_SECONDS) * 1000));
  const firstWallMs = frames[0].wallMs;
  const rawMarks = readMarks(firstWallMs, rawDurationMs);
  const rawNavs = navigations.map((nav) => ({ timeMs: Math.max(0, Math.min(rawDurationMs, Math.round(nav.atMs - firstWallMs))), url: nav.url }));
  const activityTimesMs = [
    ...rawMarks.map((mark) => mark.timeMs),
    ...rawNavs.map((nav) => nav.timeMs),
    ...activities.map((atMs) => Math.max(0, Math.min(rawDurationMs, Math.round(atMs - firstWallMs)))),
  ];
  const timeline = buildTimeline(rawDurationMs, activityTimesMs);
  const compressedDurationMs = Math.max(0, Math.round(timeline.compressedDurationMs));
  const seconds = Math.round((compressedDurationMs / 1000) * 10) / 10;
  const remap = (timeMs) => Math.max(0, Math.min(compressedDurationMs, Math.round(mapSourceMs(timeline, timeMs))));
  const marks = rawMarks.map((mark) => ({ ...mark, timeMs: remap(mark.timeMs) }));
  const navs = rawNavs.map((nav) => ({ ...nav, timeMs: remap(nav.timeMs) }));
  const out = path.join(dir, "recording.webm");
  for (const { crf, height } of PASSES) {
    if (!(await encode(out, crf, height, timeline))) return end({ ok: false, reason: "encoder" });
    const bytes = fs.statSync(out).size;
    if (bytes <= maxBytes) return end({ ok: true, seconds, bytes, marks, navigations: navs });
  }
  return end({ ok: false, reason: "too-large", seconds, bytes: fs.statSync(out).size });
};
fetch("http://127.0.0.1:" + port + "/json/version").then((answer) => answer.json()).then((version) => {
  const socket = new WebSocket(version.webSocketDebuggerUrl);
  const send = (method, params, sessionId, answered) => {
    next += 1;
    const message = { id: next, method, params };
    if (sessionId !== undefined) message.sessionId = sessionId;
    if (answered) answers.set(next, answered);
    try { socket.send(JSON.stringify(message)); } catch {}
  };
  // Asks the page, every tenth of a second until it says yes, whether it has drawn content since it last navigated.
  // Note that a yes marks the page's latest frame rather than the one asked about, because a page records its first paint only after the frame that shows it.
  const askPainted = (sessionId, page) => {
    if (page.asking || page.painted || pages.get(sessionId) !== page) return;
    page.asking = true;
    const navigation = page.navigation;
    send("Runtime.evaluate", { expression: PAINTED_SOURCE, returnByValue: true }, sessionId, (answer) => {
      page.asking = false;
      if (page.navigation === navigation && answer.result?.result?.value === true) {
        page.painted = true;
        if (page.latest) page.latest.painted = true;
        return;
      }
      setTimeout(() => askPainted(sessionId, page), page.navigation === navigation ? 100 : 0);
    });
  };
  const markPainted = (frame, sessionId) => {
    const page = pages.get(sessionId);
    if (!page) {
      frame.painted = true;
      return;
    }
    page.latest = frame;
    frame.painted = page.painted;
    askPainted(sessionId, page);
  };
  const started = Date.now();
  socket.onopen = () => {
    send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    fs.mkdirSync(path.join(dir, "frames"), { recursive: true });
    write("ready", { at: started });
    setInterval(() => {
      if (fs.existsSync(path.join(dir, "stop")) || Date.now() - started > maxSeconds * 1000) finish(socket, send);
    }, 200);
  };
  socket.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id !== undefined) {
      const answered = answers.get(message.id);
      answers.delete(message.id);
      if (answered) answered(message);
    } else if (message.method === "Target.attachedToTarget" && message.params.targetInfo.type === "page") {
      const sessionId = message.params.sessionId;
      casting.add(sessionId);
      pages.set(sessionId, { painted: false, navigation: 0, asking: false, latest: undefined, mainFrameId: undefined });
      recordNav(message.params.targetInfo.url);
      recordActivity(Date.now());
      send("Page.enable", {}, sessionId);
      contexts.set(sessionId, new Set());
      send("Runtime.enable", {}, sessionId);
      send("Runtime.addBinding", { name: ACTIVITY_BINDING }, sessionId);
      send("Page.addScriptToEvaluateOnNewDocument", { source: CURSOR_SOURCE, runImmediately: true }, sessionId);
      send("Page.startScreencast", { format: "jpeg", quality: 70, maxWidth: width, maxHeight: height }, sessionId);
    } else if (message.method === "Runtime.bindingCalled" && message.params.name === ACTIVITY_BINDING) {
      recordActivity(Date.now());
    } else if (message.method === "Runtime.executionContextCreated") {
      const context = message.params.context;
      if (context.auxData && context.auxData.isDefault) contexts.get(message.sessionId)?.add(context.id);
    } else if (message.method === "Runtime.executionContextDestroyed") {
      contexts.get(message.sessionId)?.delete(message.params.executionContextId);
    } else if (message.method === "Runtime.executionContextsCleared") {
      contexts.get(message.sessionId)?.clear();
    } else if (message.method === "Page.frameNavigated" && !message.params.frame.parentId) {
      const page = pages.get(message.sessionId);
      if (page) {
        page.painted = false;
        page.latest = undefined;
        page.navigation += 1;
        page.mainFrameId = message.params.frame.id;
      }
      recordNav(message.params.frame.url);
      recordActivity(Date.now());
    } else if (message.method === "Page.navigatedWithinDocument") {
      const page = pages.get(message.sessionId);
      if (!page || !page.mainFrameId || page.mainFrameId === message.params.frameId) {
        recordNav(message.params.url);
        recordActivity(Date.now());
      }
    } else if (message.method === "Target.detachedFromTarget") {
      casting.delete(message.params.sessionId);
      contexts.delete(message.params.sessionId);
      pages.delete(message.params.sessionId);
    } else if (message.method === "Page.screencastFrame") {
      send("Page.screencastFrameAck", { sessionId: message.params.sessionId }, message.sessionId);
      if (ended) return;
      const at = message.params.metadata.timestamp;
      const wallMs = Date.now();
      const tick = Math.floor(at * FPS);
      const last = frames[frames.length - 1];
      // Only the latest frame of each tick of the output's rate is kept, so a page that redraws fast costs no more disk than the video's own rate.
      const held = last !== undefined && last.tick === tick ? last : undefined;
      const file = held ? held.file : path.join(dir, "frames", String(frames.length).padStart(6, "0") + ".jpg");
      fs.writeFileSync(file, Buffer.from(message.params.data, "base64"));
      const frame = held ?? { at, wallMs, tick, file };
      if (held) { held.at = at; held.wallMs = wallMs; }
      else frames.push(frame);
      markPainted(frame, message.sessionId);
    }
  };
  socket.onclose = () => finish(socket, send);
  socket.onerror = () => undefined;
}, () => end({ ok: false, reason: "unreachable" }));
`;

export const RECORDER_ALIVE =
  'alive() { pid=$(cat "$dir/pid" 2>/dev/null); [ -n "$pid" ] && grep -qaF -- "$dir" "/proc/$pid/cmdline" 2>/dev/null; }';

const START_SCRIPT = [
  "set -u",
  'port="$1" state="$HOME/$2" max="$3" bytes="$4" width="$5" height="$6" source="$7"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'dir="$state/recording"',
  RECORDER_ALIVE,
  'mkdir -p "$state" && chmod 700 "$state"',
  `if [ ! -e "$dir/done.json" ] && alive; then echo ${RECORDING_START_OUTPUT.RUNNING}; exit 0; fi`,
  `encoder=$(ls ${PLAYWRIGHT_PIN.BROWSERS}/ffmpeg-*/ffmpeg-linux 2>/dev/null | sort -V | tail -n 1)`,
  `[ -n "$encoder" ] || encoder=$(ls "$HOME"/.cache/ms-playwright/ffmpeg-*/ffmpeg-linux 2>/dev/null | sort -V | tail -n 1)`,
  `[ -x "$encoder" ] || { echo 'no encoder in the image' >&2; exit ${RECORDING_START_EXIT.NO_ENCODER}; }`,
  'rm -rf "$dir" && mkdir -p "$dir" && chmod 700 "$dir"',
  'setsid node --no-warnings -e "$source" "$port" "$dir" "$max" "$bytes" "$encoder" "$width" "$height" >"$dir/recorder.log" 2>&1 </dev/null &',
  'echo "$!" >"$dir/pid"',
  "tries=0",
  'until [ -e "$dir/ready" ] || [ -e "$dir/done.json" ]; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${SANDBOX_RECORDING.READY_WAIT_TENTHS} ] || { echo 'the recorder did not start' >&2; exit ${RECORDING_START_EXIT.NOT_STARTED}; }`,
  "  sleep 0.1",
  "done",
  `[ -e "$dir/ready" ] && [ ! -e "$dir/done.json" ] || { echo 'the recorder could not reach the browser' >&2; exit ${RECORDING_START_EXIT.NOT_STARTED}; }`,
  `echo ${RECORDING_START_OUTPUT.STARTED}`,
].join("\n");

const STOP_SCRIPT = [
  "set -u",
  'dir="$HOME/$1/recording" tenths="$2"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  RECORDER_ALIVE,
  'if [ ! -e "$dir/done.json" ]; then',
  `  alive || { echo '{"ok":false,"reason":"${RECORDING_FAILURE.NONE}"}'; exit 0; }`,
  '  touch "$dir/stop"',
  "  tries=0",
  '  until [ -e "$dir/done.json" ]; do',
  `    tries=$((tries + 1)); [ "$tries" -le "$tenths" ] || { echo '{"ok":false,"reason":"${RECORDING_FAILURE.SLOW}"}'; exit 0; }`,
  "    sleep 0.1",
  "  done",
  "fi",
  'cat "$dir/done.json"',
].join("\n");

export function startRecording(maxSeconds: number, maxBytes: number): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      START_SCRIPT,
      RECORDING_SCRIPT_NAME,
      String(SANDBOX_BROWSER.DEVTOOLS_PORT),
      SANDBOX_BROWSER.STATE_DIRECTORY,
      String(maxSeconds),
      String(maxBytes),
      String(SANDBOX_BROWSER.WIDTH),
      String(SANDBOX_BROWSER.HEIGHT),
      RECORDER_SOURCE,
    ],
  };
}

export function stopRecording(stateDirectory: string): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      STOP_SCRIPT,
      RECORDING_SCRIPT_NAME,
      stateDirectory,
      String(SANDBOX_RECORDING.DONE_WAIT_TENTHS),
    ],
  };
}

export const RECORDING_READ_EXIT = { NO_VIDEO: 3 } as const;

export function locateRecording(video: string): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      `f="$HOME/$1"; [ -f "$f" ] || exit ${RECORDING_READ_EXIT.NO_VIDEO}; printf '%s\\n' "$f"; stat -c %s -- "$f"`,
      RECORDING_SCRIPT_NAME,
      video,
    ],
  };
}

export interface RecordingFile {
  readonly path: string;
  readonly size: number;
}

export function recordingFileOf(run: CommandRun, maxBytes: number): RecordingFile | undefined {
  if (run.exitCode !== 0) return undefined;
  const [path, sized] = run.stdout.trim().split("\n");
  const size = Number(sized);

  if (path === undefined || !path.startsWith("/") || !Number.isSafeInteger(size)) {
    return undefined;
  }

  return size === 0 || size > maxBytes ? undefined : { path, size };
}

export type RecordingStart =
  | { readonly ok: true; readonly running: boolean }
  | { readonly ok: false; readonly exitCode: number };

export function recordingStartOf(run: CommandRun): RecordingStart {
  if (run.exitCode !== 0) return { ok: false, exitCode: run.exitCode };

  return { ok: true, running: run.stdout.trim() === RECORDING_START_OUTPUT.RUNNING };
}

const MARK_NODE_SOURCE = [
  'const fs = require("node:fs");',
  'const path = require("node:path");',
  "const [dir, raw] = process.argv.slice(1);",
  "const mark = JSON.parse(raw);",
  "const now = Date.now();",
  "let started = now;",
  'try { const ready = JSON.parse(fs.readFileSync(path.join(dir, "ready"), "utf8")); if (typeof ready.at === "number") started = ready.at; } catch {}',
  'fs.appendFileSync(path.join(dir, "marks.jsonl"), JSON.stringify({ ...mark, atMs: now }) + "\\n");',
  "const timeMs = Math.max(0, Math.round(now - started));",
  "console.log(JSON.stringify({ ok: true, mark: { ...mark, timeMs } }));",
].join("\n");

const MARK_SCRIPT = [
  "set -u",
  'dir="$HOME/$1/recording" payload="$2" source="$3"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  RECORDER_ALIVE,
  `if [ -e "$dir/done.json" ] || ! alive; then echo '{"ok":false,"reason":"${RECORDING_FAILURE.NONE}"}'; exit 0; fi`,
  'node --no-warnings -e "$source" "$dir" "$payload"',
].join("\n");

export function markRecording(stateDirectory: string, mark: RecordingMarkInput): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      MARK_SCRIPT,
      RECORDING_SCRIPT_NAME,
      stateDirectory,
      JSON.stringify(mark),
      MARK_NODE_SOURCE,
    ],
  };
}

export type RecordingMarkResult =
  | { readonly ok: true; readonly mark: RecordingMark }
  | { readonly ok: false; readonly reason: typeof RECORDING_FAILURE.NONE };

const decodeRecordingMark = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ ok: Schema.Literal(true), mark: recordingMarkSchema }),
      Schema.Struct({ ok: Schema.Literal(false), reason: Schema.Literal(RECORDING_FAILURE.NONE) }),
    ]),
  ),
);

export function recordingMarkOf(run: CommandRun): RecordingMarkResult {
  const none: RecordingMarkResult = { ok: false, reason: RECORDING_FAILURE.NONE };

  if (run.exitCode !== 0) return none;

  return Option.getOrElse(decodeRecordingMark(run.stdout.trim()), () => none);
}

export type RecordingStop =
  | {
      readonly ok: true;
      readonly seconds: number;
      readonly bytes: number;
      readonly marks: readonly RecordingMark[];
    }
  | { readonly ok: false; readonly reason: RecordingFailure; readonly bytes?: number };

const recordingNavigationSchema = Schema.Struct({
  timeMs: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  url: Schema.String,
});

const decodeRecordingStop = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({
        ok: Schema.Literal(true),
        seconds: Schema.Number,
        bytes: Schema.Number,
        marks: Schema.optionalKey(recordingMarksReadSchema),
        navigations: Schema.optionalKey(Schema.Array(recordingNavigationSchema)),
      }),
      Schema.Struct({
        ok: Schema.Literal(false),
        reason: Schema.Literals(Object.values(RECORDING_FAILURE)),
        bytes: Schema.optionalKey(Schema.Number),
      }),
    ]),
  ),
);

export function recordingStopOf(run: CommandRun): RecordingStop {
  const failedRun: RecordingStop = { ok: false, reason: RECORDING_FAILURE.ENCODER };

  if (run.exitCode !== 0) return failedRun;
  const decoded = decodeRecordingStop(run.stdout.trim());

  if (Option.isNone(decoded)) return failedRun;

  if (!decoded.value.ok) return decoded.value;
  const { seconds, bytes, marks = [], navigations = [] } = decoded.value;

  return {
    ok: true,
    seconds,
    bytes,
    marks: resolveRecordingMarks(marks, navigations, Math.round(seconds * 1000)),
  };
}
