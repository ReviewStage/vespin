import { createHash } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import type {
  CommandAsk,
  CommandRun,
  SandboxRegistry,
  SandboxRunning,
  SandboxService,
} from "@repo/sandbox";
import { type Context, Effect, type Scope } from "effect";
import { runningAgentSandbox } from "../agent-sandbox-running.js";
import {
  BROWSER_UNREACHABLE,
  BrowserUnreachable,
  CdpUndialed,
  cdpLinkOver,
  cdpOverProxy,
} from "../browser/agent-browser.js";
import type { CdpSession } from "../browser/browser-cdp.js";
import type { AgentImageService } from "../coder-host/agent-image.js";
import { sessionRouteLock } from "../held-port-proxy.js";
import { sessionPlacedSandbox } from "../sandbox-placement.js";
import { type PortProxy, proxySocket, SANDBOX_SERVICE_PORT } from "../sandbox-port-proxy.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";
import {
  DESKTOP_TASKBAR_CLASS,
  DESKTOP_UNREACHABLE,
  SANDBOX_DESKTOP,
  type SandboxDesktopService,
} from "./sandbox-desktop.js";

export const DESKTOP_LIVE = {
  TARGET: "desktop",
  FRAMES_PER_SECOND: 8,
  JPEG_QUALITY: 7,
  WHEEL_NOTCH: 50,
  MAX_WHEEL_CLICKS: 20,
  LET_GO: "Input.letGo",
  WINDOWS_CHANGED: "Desktop.windowsChanged",
  WINDOWS_EVERY_MS: 1000,
  TYPE_CHUNK: 16,
  INPUT_DEADLINE_MS: 10_000,
} as const;

const DESKTOP_BRIDGE = {
  PORT: SANDBOX_SERVICE_PORT.DESKTOP_BRIDGE,
  PATH: "/desktop",
  DISPLAY_QUERY: "display",
  MARK_HEADER: "x-vespin-desktop-bridge",
  STATE_DIRECTORY: `${SANDBOX_STATE_FOLDER}/desktop-bridge`,
  WAIT_TENTHS: 50,
  MESSAGE_BYTES: 1024 * 1024,
} as const;

const DESKTOP_BRIDGE_START_EXIT = { NOT_STARTED: 6 } as const;

export const DESKTOP_BRIDGE_SOURCE = `"use strict";
const { spawn, execFile } = require("node:child_process");
const [display, width, height, fps, quality, target, notch, most, typeDelay, inputDeadline] = process.argv.slice(-10);
const env = { ...process.env, DISPLAY: display };
const input = { env, timeout: Number(inputDeadline) };
process.stdout.on("error", () => {});
const say = (line) => process.stdout.write(JSON.stringify(line) + "\\n");
if (process.stdin.isTTY) process.stdin.setRawMode(true);
const NAMED = {
  Enter: "Return", Backspace: "BackSpace", Tab: "Tab", Escape: "Escape", " ": "space",
  ArrowLeft: "Left", ArrowRight: "Right", ArrowUp: "Up", ArrowDown: "Down",
  Home: "Home", End: "End", PageUp: "Prior", PageDown: "Next", Delete: "Delete", Insert: "Insert",
  Shift: "Shift_L", Control: "Control_L", Alt: "Alt_L", Meta: "Control_R", CapsLock: "Caps_Lock",
  ContextMenu: "Menu",
};
const BUTTONS = { left: "1", middle: "2", right: "3" };
const keysHeld = new Map();
const pressed = new Map();
const buttonsHeld = new Set();
let chain = Promise.resolve();
let turn = 0;
const xdo = (args, after = () => {}) => {
  const queuedIn = turn;
  chain = chain.then(() => new Promise((done) => {
    if (queuedIn !== turn) return done();
    try {
      execFile("xdotool", args, input, (error) => {
        after(error);
        done();
      });
    } catch { done(); }
  }));
};
const releaseHeld = () => new Promise((done) => {
  const args = [
    ...[...keysHeld.values()].flatMap((keysym) => ["keyup", keysym]),
    ...[...buttonsHeld].flatMap((button) => ["mouseup", button]),
  ];
  if (args.length === 0) return done();
  try {
    execFile("xdotool", args, input, (error) => {
      if (!error) {
        keysHeld.clear();
        buttonsHeld.clear();
      }
      done();
    });
  } catch { done(); }
});
let wheel = { x: 0, y: 0 };
const letGo = () => {
  turn += 1;
  wheel = { x: 0, y: 0 };
  pressed.clear();
  chain = chain.then(releaseHeld);
};
const keysymOf = (key) => {
  if (NAMED[key] !== undefined) return NAMED[key];
  if (/^F[0-9]{1,2}$/.test(key)) return key;
  return [...key].length === 1 ? "U" + key.codePointAt(0).toString(16) : undefined;
};
const point = (params) => [String(Math.round(params.x)), String(Math.round(params.y))];
const clicksOf = (ticks, back, forth) =>
  ticks === 0 ? [] : ["click", "--repeat", String(Math.min(Math.abs(ticks), Number(most))), ticks > 0 ? forth : back];
const mouse = (params) => {
  const move = ["mousemove", ...point(params)];
  const button = BUTTONS[params.button];
  if (params.type === "mouseMoved") return xdo(move);
  if (params.type === "mousePressed" && button !== undefined) {
    return xdo([...move, "mousedown", button], () => buttonsHeld.add(button));
  }
  if (params.type === "mouseReleased" && button !== undefined) {
    return xdo([...move, "mouseup", button], (error) => error || buttonsHeld.delete(button));
  }
  if (params.type !== "mouseWheel") return;
  wheel = { x: wheel.x + (params.deltaX || 0), y: wheel.y + (params.deltaY || 0) };
  const across = Math.trunc(wheel.x / Number(notch));
  const down = Math.trunc(wheel.y / Number(notch));
  wheel = { x: wheel.x - across * Number(notch), y: wheel.y - down * Number(notch) };
  const clicks = [...clicksOf(down, "4", "5"), ...clicksOf(across, "6", "7")];
  if (clicks.length > 0) xdo([...move, ...clicks]);
};
const typeText = (text) => {
  const points = [...String(text).replaceAll("\\0", "")];
  for (let at = 0; at < points.length; at += ${DESKTOP_LIVE.TYPE_CHUNK}) {
    xdo(["type", "--delay", typeDelay, "--", points.slice(at, at + ${DESKTOP_LIVE.TYPE_CHUNK}).join("")]);
  }
};
const key = (params) => {
  const physical = params.code || params.key;
  if (params.type === "keyUp") {
    const keysym = pressed.get(physical) ?? keysymOf(params.key);
    pressed.delete(physical);
    if (keysym === undefined) return;
    return xdo(["keyup", keysym], (error) => error || keysHeld.delete(physical));
  }
  const keysym = keysymOf(params.key);
  if (keysym === undefined) return;
  pressed.set(physical, keysym);
  xdo(["keydown", keysym], () => keysHeld.set(physical, keysym));
};
const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);
const SAME_FRAME_EVERY_MS = 1000;
let grab;
let waiting = false;
let next;
let last;
let sentAt = 0;
let frame = 0;
const send = (data) => {
  waiting = true;
  last = data;
  sentAt = Date.now();
  frame += 1;
  const metadata = { deviceWidth: Number(width), deviceHeight: Number(height) };
  say({ method: "Page.screencastFrame", sessionId: target, params: { data, sessionId: frame, metadata } });
};
const offer = (jpeg) => {
  const data = jpeg.toString("base64");
  if (data === last && Date.now() - sentAt < SAME_FRAME_EVERY_MS) return;
  if (waiting) next = data;
  else send(data);
};
let windowsTimer;
let looking = false;
let empty;
const lookAtWindows = () => {
  if (looking) return;
  looking = true;
  execFile("wmctrl", ["-lx"], { env, timeout: ${DESKTOP_LIVE.WINDOWS_EVERY_MS} }, (error, stdout) => {
    looking = false;
    if (error || windowsTimer === undefined) return;
    const classes = String(stdout).split("\\n").flatMap((line) => line.trim().split(/\\s+/).slice(2, 3));
    const now = classes.includes("${DESKTOP_TASKBAR_CLASS}") && classes.every((wmClass) => wmClass === "${DESKTOP_TASKBAR_CLASS}");
    if (now === empty) return;
    empty = now;
    say({ method: "${DESKTOP_LIVE.WINDOWS_CHANGED}", sessionId: target, params: { empty } });
  });
};
const start = () => {
  if (grab !== undefined) return;
  last = undefined;
  empty = undefined;
  windowsTimer = setInterval(lookAtWindows, ${DESKTOP_LIVE.WINDOWS_EVERY_MS});
  lookAtWindows();
  const args = ["-nostdin", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "1", "-framerate", fps,
    "-video_size", width + "x" + height, "-i", display, "-f", "mjpeg", "-q:v", quality, "pipe:1"];
  const own = spawn("ffmpeg", args, { env, stdio: ["ignore", "pipe", "ignore"] });
  grab = own;
  let held = Buffer.alloc(0);
  own.stdout.on("data", (chunk) => {
    held = Buffer.concat([held, chunk]);
    for (let end = held.indexOf(EOI); end >= 0; end = held.indexOf(EOI)) {
      const from = held.indexOf(SOI);
      if (from >= 0 && from < end) offer(Buffer.from(held.subarray(from, end + 2)));
      held = held.subarray(end + 2);
    }
  });
  const lost = () => {
    if (grab === own) process.exit(1);
  };
  own.on("error", lost);
  own.on("exit", lost);
};
const stop = () => {
  clearInterval(windowsTimer);
  windowsTimer = undefined;
  grab?.kill("SIGTERM");
  grab = undefined;
  waiting = false;
  next = undefined;
};
const acked = () => {
  waiting = false;
  if (next === undefined) return;
  const data = next;
  next = undefined;
  send(data);
};
const answers = {
  "Target.getTargets": () => ({ targetInfos: [{ targetId: target, type: "page", url: "", title: "" }] }),
  "Target.attachToTarget": () => ({ sessionId: target }),
  "Target.activateTarget": () => ({}),
  "Target.setDiscoverTargets": () => ({}),
  "Target.detachFromTarget": () => ({}),
  "Page.enable": () => ({}),
  "Page.startScreencast": () => (start(), {}),
  "Page.stopScreencast": () => (stop(), {}),
  "Page.screencastFrameAck": () => (acked(), {}),
  "Input.dispatchMouseEvent": (params) => (mouse(params), {}),
  "Input.dispatchKeyEvent": (params) => (key(params), {}),
  "Input.insertText": (params) => (typeText(params.text), {}),
  "${DESKTOP_LIVE.LET_GO}": () => (letGo(), {}),
};
const heard = (line) => {
  let command;
  try { command = JSON.parse(line); } catch { return; }
  const answer = answers[command.method];
  if (answer === undefined) {
    return say({ id: command.id, error: { code: -32601, message: "not on the desktop" } });
  }
  say({ id: command.id, result: answer(command.params || {}) });
};
let leaving = false;
const leave = () => {
  if (leaving) return;
  leaving = true;
  stop();
  letGo();
  chain.then(() => process.exit(0));
};
process.on("SIGHUP", leave);
process.on("SIGTERM", leave);
say({ bridge: "ready" });
let pending = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  pending += chunk;
  for (let at = pending.indexOf("\\n"); at >= 0; at = pending.indexOf("\\n")) {
    const line = pending.slice(0, at).replace(/\\r$/, "");
    pending = pending.slice(at + 1);
    if (line !== "") heard(line);
  }
});
process.stdin.on("end", leave);
process.stdin.on("close", leave);
`;

export const DESKTOP_SERVER_SOURCE = `"use strict";
const http = require("node:http");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const [listen, session, mark, ...fixed] = process.argv.slice(2).map(String);
const ACCEPT_KEY = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MESSAGE_BYTES = ${DESKTOP_BRIDGE.MESSAGE_BYTES};
const OP = { TEXT: 1, CLOSE: 8, PING: 9, PONG: 10 };
const DISPLAY = /^:[0-9]+$/;
const said = (status) => "HTTP/1.1 " + status + " " + http.STATUS_CODES[status] + "\\r\\n${DESKTOP_BRIDGE.MARK_HEADER}: " + mark + "\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n";
const frameOf = (opcode, payload) => {
  const size = payload.length;
  const head = Buffer.alloc(size < 126 ? 2 : size < 65536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (size < 126) head[1] = size;
  else if (size < 65536) { head[1] = 126; head.writeUInt16BE(size, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(size), 2); }
  return Buffer.concat([head, payload]);
};
const bridged = (socket, display) => {
  const child = spawn(process.execPath, ["--no-warnings", session, display, ...fixed], { stdio: ["pipe", "pipe", "ignore"] });
  let open = true;
  let held = Buffer.alloc(0);
  let parts = [];
  let size = 0;
  let lines = "";
  const write = (opcode, payload) => {
    if (open && socket.writable) socket.write(frameOf(opcode, payload));
  };
  const close = () => {
    if (!open) return;
    write(OP.CLOSE, Buffer.alloc(0));
    open = false;
    child.stdin.end();
    socket.end();
  };
  const take = () => {
    while (open && held.length >= 2) {
      const fin = (held[0] & 0x80) !== 0;
      const opcode = held[0] & 0x0f;
      const masked = (held[1] & 0x80) !== 0;
      let length = held[1] & 0x7f;
      let at = 2;
      if (length === 126) { if (held.length < 4) return; length = held.readUInt16BE(2); at = 4; }
      else if (length === 127) { if (held.length < 10) return; length = Number(held.readBigUInt64BE(2)); at = 10; }
      if (length > MESSAGE_BYTES) return close();
      const mask = at;
      if (masked) at += 4;
      if (held.length < at + length) return;
      const payload = Buffer.from(held.subarray(at, at + length));
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] ^= held[mask + (i % 4)];
      held = held.subarray(at + length);
      if (opcode === OP.CLOSE) return close();
      if (opcode === OP.PING) { write(OP.PONG, payload); continue; }
      if (opcode === OP.PONG) continue;
      parts.push(payload);
      size += length;
      if (size > MESSAGE_BYTES) return close();
      if (!fin) continue;
      const message = Buffer.concat(parts).toString("utf8");
      parts = [];
      size = 0;
      if (child.stdin.writable) child.stdin.write(message + "\\n");
    }
  };
  child.stdin.on("error", () => {});
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    lines += chunk;
    for (let at = lines.indexOf("\\n"); at >= 0; at = lines.indexOf("\\n")) {
      const line = lines.slice(0, at);
      lines = lines.slice(at + 1);
      if (line !== "") write(OP.TEXT, Buffer.from(line));
    }
  });
  child.on("exit", close);
  child.on("error", close);
  socket.on("data", (chunk) => {
    held = held.length === 0 ? chunk : Buffer.concat([held, chunk]);
    take();
  });
  socket.on("close", close);
  socket.on("error", () => socket.destroy());
};
const server = http.createServer((_request, response) => {
  response.writeHead(404, { "${DESKTOP_BRIDGE.MARK_HEADER}": mark }).end();
});
server.on("clientError", (_failure, socket) => socket.destroy());
server.on("upgrade", (request, socket) => {
  socket.on("error", () => socket.destroy());
  if (request.headers.origin !== undefined) return void socket.end(said(403));
  const address = new URL(request.url || "/", "http://127.0.0.1");
  const display = address.searchParams.get("${DESKTOP_BRIDGE.DISPLAY_QUERY}") || "";
  const key = request.headers["sec-websocket-key"];
  if (address.pathname !== "${DESKTOP_BRIDGE.PATH}" || !DISPLAY.test(display) || typeof key !== "string") {
    return void socket.end(said(400));
  }
  const accept = crypto.createHash("sha1").update(key + ACCEPT_KEY).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " +
      accept + "\\r\\n${DESKTOP_BRIDGE.MARK_HEADER}: " + mark + "\\r\\n\\r\\n",
  );
  bridged(socket, display);
});
server.on("error", () => process.exit(1));
server.listen(Number(listen), "127.0.0.1");
`;

const SOURCE_HASH = createHash("sha256")
  .update(DESKTOP_SERVER_SOURCE)
  .update(DESKTOP_BRIDGE_SOURCE)
  .digest("hex")
  .slice(0, 12);

const START_SCRIPT = [
  "set -u",
  'server="$1" session="$2" hash="$3" port="$4" dir="$HOME/$5"',
  "shift 5",
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'mkdir -p "$dir" && chmod 700 "$dir"',
  'exec 9>"$dir/start.lock"',
  "flock -w 30 9 || exit",
  'script="$dir/desktop-bridge-$hash.cjs"',
  'pid=$(cat "$dir/pid" 2>/dev/null)',
  `cmdline=$(tr '\\0' '\\n' <"/proc/$pid/cmdline" 2>/dev/null)`,
  `if ! printf '%s\\n' "$cmdline" | grep -qxF "$script"; then`,
  `  if printf '%s\\n' "$cmdline" | grep -q '/desktop-bridge-[0-9a-f]*\\.cjs$' && kill "$pid" 2>/dev/null; then`,
  "    tries=0",
  '    while kill -0 "$pid" 2>/dev/null && [ "$tries" -le 20 ]; do tries=$((tries + 1)); sleep 0.1; done',
  "  fi",
  '  rm -f "$dir"/desktop-bridge-*.cjs "$dir"/desktop-session-*.cjs',
  `  printf '%s' "$session" >"$dir/desktop-session-$hash.cjs"`,
  `  printf '%s' "$server" >"$script"`,
  '  setsid node "$script" "$port" "$dir/desktop-session-$hash.cjs" "$hash" "$@" >"$dir/bridge.log" 2>&1 </dev/null 9>&- &',
  '  pid="$!"',
  '  echo "$pid" >"$dir/pid"',
  "  tries=0",
  `  until kill -0 "$pid" 2>/dev/null && curl -s -o /dev/null -D - --max-time 1 "http://127.0.0.1:$port/" | tr -d '\\r' | grep -qixF "${DESKTOP_BRIDGE.MARK_HEADER}: $hash"; do`,
  `    tries=$((tries + 1)); [ "$tries" -le ${DESKTOP_BRIDGE.WAIT_TENTHS} ] || { echo 'the desktop bridge did not start' >&2; tail -n 20 "$dir/bridge.log" >&2; exit ${DESKTOP_BRIDGE_START_EXIT.NOT_STARTED}; }`,
  "    sleep 0.1",
  "  done",
  "fi",
].join("\n");

function startDesktopBridge(): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      START_SCRIPT,
      "desktop-bridge",
      DESKTOP_SERVER_SOURCE,
      DESKTOP_BRIDGE_SOURCE,
      SOURCE_HASH,
      String(DESKTOP_BRIDGE.PORT),
      DESKTOP_BRIDGE.STATE_DIRECTORY,
      String(SANDBOX_DESKTOP.WIDTH),
      String(SANDBOX_DESKTOP.HEIGHT),
      String(DESKTOP_LIVE.FRAMES_PER_SECOND),
      String(DESKTOP_LIVE.JPEG_QUALITY),
      DESKTOP_LIVE.TARGET,
      String(DESKTOP_LIVE.WHEEL_NOTCH),
      String(DESKTOP_LIVE.MAX_WHEEL_CLICKS),
      String(SANDBOX_DESKTOP.TYPE_DELAY_MS),
      String(DESKTOP_LIVE.INPUT_DEADLINE_MS),
    ],
  };
}

function desktopBridgeStarted(run: CommandRun): boolean {
  return run.exitCode === 0;
}

function desktopBridgePath(display: string): string {
  return `${DESKTOP_BRIDGE.PATH}?${new URLSearchParams({ [DESKTOP_BRIDGE.DISPLAY_QUERY]: display })}`;
}

function dialDesktop(api: SandboxService, display: string) {
  return (proxy: PortProxy, target: SandboxRunning) =>
    Effect.gen(function* () {
      const run = yield* api
        .run(target, startDesktopBridge())
        .pipe(Effect.mapError((failure) => new CdpUndialed({ detail: failure.message })));

      if (!desktopBridgeStarted(run)) {
        return yield* new CdpUndialed({ detail: "the desktop bridge did not start" });
      }

      const socket = yield* proxySocket(
        proxy,
        DESKTOP_BRIDGE.PORT,
        desktopBridgePath(display),
      ).pipe(Effect.mapError((failure) => new CdpUndialed({ detail: failure.message })));

      return yield* cdpLinkOver(socket);
    });
}

export function connectDesktopLive(
  image: AgentImageService,
  context: Context.Context<DatabaseServices | SandboxRegistry>,
  desktop: SandboxDesktopService,
  sessionId: string,
): Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope> {
  return Effect.gen(function* () {
    const standing = yield* Effect.mapError(
      desktop.ensure(sessionId),
      (failure) =>
        new BrowserUnreachable({
          reason:
            failure.reason === DESKTOP_UNREACHABLE.NOT_OPENED
              ? BROWSER_UNREACHABLE.NOT_OPENED
              : BROWSER_UNREACHABLE.NOT_STARTED,
        }),
    );

    const api = yield* Effect.mapError(
      Effect.provideContext(sessionPlacedSandbox(sessionId), context),
      () => new BrowserUnreachable({ reason: BROWSER_UNREACHABLE.SANDBOX_UNAVAILABLE }),
    );

    const running = Effect.mapError(
      runningAgentSandbox(api, image, sessionId, context),
      (failure) => new BrowserUnreachable({ reason: failure.reason }),
    );

    return yield* cdpOverProxy(
      api,
      running,
      sessionRouteLock(sessionId, context),
      dialDesktop(api, standing.display),
    );
  });
}
