import type { CommandAsk, SandboxService } from "@repo/sandbox";
import { Effect, type Scope } from "effect";
import { runningAgentSandbox } from "../agent-sandbox-running.js";
import {
  BROWSER_UNREACHABLE,
  BrowserUnreachable,
  cdpOverBridge,
} from "../browser/agent-browser.js";
import type { CdpSession } from "../browser/browser-cdp.js";
import type { AgentImageService } from "../coder-host/agent-image.js";
import type { SandboxPtyService } from "../sandbox-pty.js";
import {
  DESKTOP_UNREACHABLE,
  SANDBOX_DESKTOP,
  type SandboxDesktopService,
} from "./sandbox-desktop.js";

export const DESKTOP_LIVE = {
  TARGET: "desktop",
  FRAMES_PER_SECOND: 8,
  JPEG_QUALITY: 7,
} as const;

const DESKTOP_BRIDGE_SOURCE = `"use strict";
const { spawn } = require("node:child_process");
const [display, width, height, fps, quality, target] = process.argv.slice(-6);
const env = { ...process.env, DISPLAY: display };
const say = (line) => process.stdout.write(JSON.stringify(line) + "\\n");
if (process.stdin.isTTY) process.stdin.setRawMode(true);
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
const start = () => {
  if (grab !== undefined) return;
  last = undefined;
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
  "Target.setDiscoverTargets": () => ({}),
  "Target.detachFromTarget": () => ({}),
  "Page.enable": () => ({}),
  "Page.startScreencast": () => (start(), {}),
  "Page.stopScreencast": () => (stop(), {}),
  "Page.screencastFrameAck": () => (acked(), {}),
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
const leave = () => {
  stop();
  process.exit(0);
};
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
`;

function desktopBridge(display: string): CommandAsk {
  return {
    command: "node",
    args: [
      "--no-warnings",
      "-e",
      DESKTOP_BRIDGE_SOURCE,
      display,
      String(SANDBOX_DESKTOP.WIDTH),
      String(SANDBOX_DESKTOP.HEIGHT),
      String(DESKTOP_LIVE.FRAMES_PER_SECOND),
      String(DESKTOP_LIVE.JPEG_QUALITY),
      DESKTOP_LIVE.TARGET,
    ],
  };
}

export function connectDesktopLive(
  api: SandboxService,
  pty: SandboxPtyService,
  image: AgentImageService,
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

    const running = Effect.mapError(
      runningAgentSandbox(api, image, sessionId),
      (failure) => new BrowserUnreachable({ reason: failure.reason }),
    );

    return yield* cdpOverBridge(api, pty, running, desktopBridge(standing.display));
  });
}
