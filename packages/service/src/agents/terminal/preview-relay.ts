import type { CommandAsk, DetachedCommandAsk } from "@repo/sandbox";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { SANDBOX_SERVICE_PORT } from "../sandbox-port-proxy.js";
import { SANDBOX_STATE_FOLDER } from "../sandbox-state-folder.js";
import { RUN_ACTION_PROCESS_NAME } from "./run-action-log.js";

const RELAY_MARKER = "vespin-preview-relay";

export const PREVIEW_RELAY_PORT = SANDBOX_SERVICE_PORT.PREVIEW_RELAY;

const LISTEN_TRIES = 30;

const RECORD_PATH = `${REPOSITORY_SANDBOX_CONTRACT.PATH.WORKSPACE}/${SANDBOX_STATE_FOLDER}/preview.json`;

const RELAY_MODE = { RECORD: "record", RESTORE: "restore" } as const;

type RelayMode = (typeof RELAY_MODE)[keyof typeof RELAY_MODE];

export const STARTING_HEADER = "x-vespin-preview-starting";

export const NOT_RUNNING_HEADER = "x-vespin-preview-not-running";

export const PREVIEW_ORIGIN_HEADER = "x-vespin-preview-origin";

export const PREVIEW_ORIGIN_VARIABLE = "VESPIN_PREVIEW_ORIGIN";

export const RELAYED_HEADER = "x-vespin-preview-relayed";

const RELAY_SOURCE = `"use strict";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { pipeline } = require("node:stream");
const { spawn } = require("node:child_process");
const [, mode, recordPath, asked] = process.argv.slice(1);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "fish"]);
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
const parentOf = (pid) => Number(read("/proc/" + pid + "/stat").replace(/^.*\\) /s, "").split(" ")[1]);
const nameOf = (pid) => read("/proc/" + pid + "/comm").trim();
const idOf = (pid, field) => Number((read("/proc/" + pid + "/status").match(new RegExp("^" + field + ":\\\\s+(\\\\d+)", "m")) || [])[1]);
const listenerOf = (port) => {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const inodes = new Set();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    for (const line of read(table).split("\\n").slice(1)) {
      const cells = line.trim().split(/\\s+/);
      if (cells[1] && cells[1].endsWith(":" + hex) && cells[3] === "0A") inodes.add("socket:[" + cells[9] + "]");
    }
  }
  for (const pid of fs.readdirSync("/proc").filter((name) => /^\\d+$/.test(name))) {
    let fds = [];
    try { fds = fs.readdirSync("/proc/" + pid + "/fd"); } catch { continue; }
    for (const fd of fds) {
      try { if (inodes.has(fs.readlinkSync("/proc/" + pid + "/fd/" + fd))) return Number(pid); } catch {}
    }
  }
  return undefined;
};
const startedByRunAction = (pid) => {
  for (let at = pid; at > 1; at = parentOf(at)) {
    if (read("/proc/" + at + "/cmdline").split("\\0").includes("${RUN_ACTION_PROCESS_NAME}")) return true;
  }
  return false;
};
const keptOf = (port, listener) => {
  let pid = listener;
  for (let parent = parentOf(pid); parent > 1 && !SHELLS.has(nameOf(parent)); parent = parentOf(pid)) pid = parent;
  // With no shell above it, the walk reached whatever started the sandbox's processes, so the listener alone is kept.
  if (!SHELLS.has(nameOf(parentOf(pid)))) pid = listener;
  const environ = Object.fromEntries(read("/proc/" + pid + "/environ").split("\\0").filter(Boolean).map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
  return {
    port,
    runAction: startedByRunAction(listener),
    argv: read("/proc/" + pid + "/cmdline").split("\\0").filter(Boolean),
    cwd: fs.readlinkSync("/proc/" + pid + "/cwd"),
    uid: idOf(pid, "Uid"),
    gid: idOf(pid, "Gid"),
    env: { PATH: environ.PATH || process.env.PATH, HOME: environ.HOME || "/", ...(environ.${PREVIEW_ORIGIN_VARIABLE} ? { ${PREVIEW_ORIGIN_VARIABLE}: environ.${PREVIEW_ORIGIN_VARIABLE} } : {}) },
  };
};
const record = (port) => {
  const listener = listenerOf(port);
  const kept = listener === undefined ? { port } : keptOf(port, listener);
  // A state folder the relay makes is handed to the workspace's owner, who writes the checkout's record in it.
  const made = fs.mkdirSync(path.dirname(recordPath), { recursive: true });
  if (made !== undefined) { const owner = fs.statSync(path.dirname(made)); fs.chownSync(made, owner.uid, owner.gid); }
  fs.writeFileSync(recordPath, JSON.stringify(kept));
};
const restartable = (kept) => !kept.runAction && Array.isArray(kept.argv) && kept.argv.length > 0;
const restore = (kept) => {
  if (!restartable(kept)) return;
  const probe = net.connect(kept.port, "127.0.0.1");
  probe.on("connect", () => probe.destroy());
  probe.on("error", () => {
    const child = spawn(kept.argv[0], kept.argv.slice(1), { cwd: kept.cwd, uid: kept.uid, gid: kept.gid, env: kept.env, detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  });
};
let port = Number(asked);
let restarting = false;
if (mode === "${RELAY_MODE.RECORD}") record(port);
else {
  const kept = JSON.parse(read(recordPath) || "{}");
  port = kept.port;
  restarting = restartable(kept);
  restore(kept);
}
const host = "localhost:" + port;
const NAMING_ORIGIN = new Set(["origin", "referer"]);
const localOf = (value, origin) => {
  let url;
  try { url = new URL(value); } catch { return value; }
  if (url.origin !== origin.origin) return value;
  url.protocol = "http:";
  url.host = host;
  return value === origin.origin ? url.origin : url.href;
};
const headersOf = (raw) => {
  const named = raw.findIndex((name, at) => at % 2 === 0 && name.toLowerCase() === "${PREVIEW_ORIGIN_HEADER}");
  let origin;
  try { origin = named < 0 ? undefined : new URL(raw[named + 1]); } catch {}
  const replaced = new Set(["host", "${PREVIEW_ORIGIN_HEADER}", ...(origin ? ["x-forwarded-host", "x-forwarded-proto"] : [])]);
  const kept = [];
  for (let at = 0; at < raw.length; at += 2) {
    const name = raw[at].toLowerCase();
    if (replaced.has(name)) continue;
    kept.push(raw[at], origin && NAMING_ORIGIN.has(name) ? localOf(raw[at + 1], origin) : raw[at + 1]);
  }
  kept.push("Host", host);
  return kept;
};
const server = http.createServer((req, res) => {
  const upstream = http.request(
    { host: "127.0.0.1", port, method: req.method, path: req.url, headers: headersOf(req.rawHeaders) },
    (answer) => { res.writeHead(answer.statusCode, [...answer.rawHeaders, "${RELAYED_HEADER}", "1"]); pipeline(answer, res, () => {}); },
  );
  upstream.on("error", (error) => {
    if (res.destroyed) return;
    // Note that only a server this relay started again is coming up; one that stopped under a running share is not.
    const down = error.code === "ECONNREFUSED";
    const said = down ? { [restarting ? "${STARTING_HEADER}" : "${NOT_RUNNING_HEADER}"]: "1" } : {};
    if (!res.headersSent) res.writeHead(down && restarting ? 503 : 502, { ...said, "${RELAYED_HEADER}": "1" });
    res.end();
  });
  res.on("close", () => {
    if (!res.writableFinished) upstream.destroy();
  });
  const leftMidBody = () => upstream.destroy();
  req.socket.once("close", leftMidBody);
  req.once("end", () => req.socket.off("close", leftMidBody));
  req.pipe(upstream);
});
server.on("upgrade", (req, socket, head) => {
  const upstream = net.connect(port, "127.0.0.1", () => {
    const lines = [req.method + " " + req.url + " HTTP/1.1"];
    const headers = headersOf(req.rawHeaders);
    for (let at = 0; at < headers.length; at += 2) lines.push(headers[at] + ": " + headers[at + 1]);
    upstream.write(lines.join("\\r\\n") + "\\r\\n\\r\\n");
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const drop = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.on("error", drop);
  socket.on("error", drop);
  upstream.on("close", drop);
  socket.on("close", drop);
});
let tries = 0;
server.on("error", (error) => {
  tries += 1;
  if (error.code !== "EADDRINUSE" || tries > ${LISTEN_TRIES}) process.exit(1);
  setTimeout(() => server.listen(${PREVIEW_RELAY_PORT}, "127.0.0.1"), 100);
});
server.listen(${PREVIEW_RELAY_PORT}, "127.0.0.1");
`;

function asRoot(command: string, args: readonly string[]): CommandAsk {
  return { command: "sudo", args: ["-n", command, ...args] };
}

function relay(mode: RelayMode, port?: number): DetachedCommandAsk {
  const args = ["-e", RELAY_SOURCE, RELAY_MARKER, mode, RECORD_PATH];

  return { command: "node", args: port === undefined ? args : [...args, String(port)], sudo: true };
}

export const STOP_RELAY = asRoot("pkill", ["-f", `[${RELAY_MARKER[0]}]${RELAY_MARKER.slice(1)}`]);

export const FORGET_RECORD = asRoot("rm", ["-f", RECORD_PATH]);

export const READ_RECORD = asRoot("cat", [RECORD_PATH]);

export const recordingRelay = (port: number) => relay(RELAY_MODE.RECORD, port);

export const restoringRelay = () => relay(RELAY_MODE.RESTORE);
