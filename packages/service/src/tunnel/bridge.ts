import { createHash } from "node:crypto";
import { TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { SANDBOX_SERVICE_PORT } from "../agents/sandbox-port-proxy.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "../agents/sandbox-state-folder.js";
import { MIRROR_SESSION_SOURCE } from "./mirror-bridge.js";

export type TunnelBridge =
  | { readonly kind: typeof TUNNEL_KIND.PORT_FORWARD; readonly port: number }
  | { readonly kind: typeof TUNNEL_KIND.MIRROR; readonly workspace: boolean };

export const TUNNEL_BRIDGE_WORD = { KEY: "bridge", READY: "ready", FAILED: "failed" } as const;

export const TUNNEL_BRIDGE = {
  PORT: SANDBOX_SERVICE_PORT.TUNNEL_BRIDGE,
  STATE_DIRECTORY: `${SANDBOX_STATE_FOLDER}/tunnel-bridge`,
  WAIT_TENTHS: 50,
  MESSAGE_BYTES: 4 * 1024 * 1024,
  PATH: { FORWARD: "/forward", MIRROR: "/mirror", WORKSPACE: "/workspace" },
  PORT_QUERY: "port",
  MARK_HEADER: "x-vespin-tunnel-bridge",
  MODE: { SERVE: "serve", MIRROR: "mirror", WORKSPACE: "workspace" },
} as const;

const TUNNEL_BRIDGE_START_EXIT = { NOT_STARTED: 6 } as const;

const FORWARD_SESSION_SOURCE = `
const forwardSession = (port, say) => {
  const channels = new Map();
  const ended = (channel, reason) => {
    if (!channels.delete(channel)) return;
    say(reason === undefined ? { type: "close", channel } : { type: "close", channel, reason });
  };
  const open = (channel) => {
    if (channels.has(channel)) return;
    const socket = net.connect(port, "127.0.0.1");
    let refused = false;
    channels.set(channel, socket);
    socket.on("data", (bytes) => say({ type: "data", channel, data: bytes.toString("base64") }));
    socket.on("error", (error) => { refused = error.code === "ECONNREFUSED"; });
    socket.on("close", () => ended(channel, refused ? "refused" : undefined));
  };
  const send = (channel, data) => channels.get(channel)?.write(Buffer.from(data, "base64"));
  const close = (channel) => {
    const socket = channels.get(channel);
    if (socket === undefined) return;
    channels.delete(channel);
    socket.end(() => socket.destroy());
  };
  const take = (line) => {
    let frame;
    try { frame = JSON.parse(line); } catch { return; }
    if (frame === null || typeof frame !== "object" || !Number.isInteger(frame.channel)) return;
    if (frame.type === "open") open(frame.channel);
    else if (frame.type === "data" && typeof frame.data === "string") send(frame.channel, frame.data);
    else if (frame.type === "close") close(frame.channel);
  };
  const end = () => {
    const standing = [...channels.values()];
    channels.clear();
    for (const socket of standing) socket.destroy();
  };
  return { take, end };
};
`;

export const TUNNEL_BRIDGE_SOURCE = `"use strict";
const http = require("node:http");
const net = require("node:net");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const [self, mode, ...given] = process.argv.slice(1).map(String);
const ACCEPT_KEY = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MESSAGE_BYTES = ${TUNNEL_BRIDGE.MESSAGE_BYTES};
const OP = { TEXT: 1, CLOSE: 8, PING: 9, PONG: 10 };
${FORWARD_SESSION_SOURCE}
${MIRROR_SESSION_SOURCE}
const frameOf = (opcode, payload) => {
  const size = payload.length;
  const head = Buffer.alloc(size < 126 ? 2 : size < 65536 ? 4 : 10);
  head[0] = 0x80 | opcode;
  if (size < 126) head[1] = size;
  else if (size < 65536) { head[1] = 126; head.writeUInt16BE(size, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(size), 2); }
  return Buffer.concat([head, payload]);
};
const peerOf = (socket, heard, ended) => {
  let held = Buffer.alloc(0);
  let parts = [];
  let size = 0;
  let open = true;
  const write = (opcode, payload) => {
    if (open && socket.writable) socket.write(frameOf(opcode, payload));
  };
  const finish = () => {
    if (!open) return;
    open = false;
    ended();
  };
  const close = () => {
    write(OP.CLOSE, Buffer.alloc(0));
    finish();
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
      heard(message);
    }
  };
  socket.on("data", (chunk) => {
    held = held.length === 0 ? chunk : Buffer.concat([held, chunk]);
    take();
  });
  // Note that a connection can end with no close frame, and an HTTP server's socket then stays half open, so the end of what the far side sends is its leaving.
  socket.on("end", close);
  socket.on("close", finish);
  socket.on("error", () => socket.destroy());
  const sayText = (text) => write(OP.TEXT, Buffer.from(text));
  return { say: (frame) => sayText(JSON.stringify(frame)), sayText, close };
};
const linesOf = (stream, heard) => {
  let held = "";
  stream.setEncoding("utf8");
  stream.on("data", (chunk) => {
    held += chunk;
    for (let at = held.indexOf("\\n"); at >= 0; at = held.indexOf("\\n")) {
      const line = held.slice(0, at);
      held = held.slice(at + 1);
      if (line !== "") heard(line);
    }
  });
};
const runMirror = (sessionOf, root) => {
  const session = sessionOf(
    root,
    (frame) => process.stdout.write(JSON.stringify(frame) + "\\n"),
    () => process.exit(1),
  );
  linesOf(process.stdin, (line) => session.take(line));
  process.stdin.on("end", () => process.exit(0));
};
const mirrorChild = (mirrored, root) => (peer) => {
  const child = spawn(process.execPath, [self, mirrored, root], { stdio: ["pipe", "pipe", "ignore"] });
  linesOf(child.stdout, (line) => peer.sayText(line));
  child.on("exit", () => peer.close());
  child.on("error", () => peer.close());
  child.stdin.on("error", () => {});
  return {
    take: (message) => child.stdin.write(message.replace(/[\\r\\n]/g, "") + "\\n"),
    end: () => child.kill(),
  };
};
const forwarding = (port) => (peer) => forwardSession(port, peer.say);
const said = (status) => "HTTP/1.1 " + status + " " + http.STATUS_CODES[status] + "\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n";
const serve = (listen, root, mark) => {
const startOf = (address) => {
  if (address.pathname === "${TUNNEL_BRIDGE.PATH.MIRROR}") return mirrorChild("${TUNNEL_BRIDGE.MODE.MIRROR}", root);
  if (address.pathname === "${TUNNEL_BRIDGE.PATH.WORKSPACE}") return mirrorChild("${TUNNEL_BRIDGE.MODE.WORKSPACE}", root);
  if (address.pathname !== "${TUNNEL_BRIDGE.PATH.FORWARD}") return undefined;
  const port = Number(address.searchParams.get("${TUNNEL_BRIDGE.PORT_QUERY}"));
  return Number.isInteger(port) && port > 0 && port < 65536 ? forwarding(port) : undefined;
};
const server = http.createServer((request, response) => void response.writeHead(426, { "${TUNNEL_BRIDGE.MARK_HEADER}": mark }).end());
server.on("upgrade", (request, socket, head) => {
  const key = request.headers["sec-websocket-key"];
  const start = startOf(new URL(request.url || "/", "http://127.0.0.1"));
  if (typeof key !== "string" || start === undefined) return void socket.end(said(400));
  const accept = crypto.createHash("sha1").update(key + ACCEPT_KEY).digest("base64");
  socket.setNoDelay(true);
  socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + accept + "\\r\\n\\r\\n");
  let session;
  const peer = peerOf(
    socket,
    (message) => {
      try { session.take(message); } catch { peer.close(); }
    },
    () => session?.end(),
  );
  session = start(peer);
  peer.say({ bridge: "ready" });
  if (head.length > 0) socket.emit("data", head);
});
server.listen(Number(listen), "127.0.0.1");
};
if (mode === "${TUNNEL_BRIDGE.MODE.MIRROR}") runMirror(mirrorSession, given[0]);
else if (mode === "${TUNNEL_BRIDGE.MODE.WORKSPACE}") runMirror(workspaceSession, given[0]);
else serve(given[0], given[1], given[2]);
`;

const SOURCE_HASH = createHash("sha256").update(TUNNEL_BRIDGE_SOURCE).digest("hex").slice(0, 12);

const START_SCRIPT = [
  "set -u",
  'source="$1" hash="$2" port="$3" dir="$HOME/$4" root="$5"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'mkdir -p "$dir" && chmod 700 "$dir"',
  'exec 9>"$dir/start.lock"',
  "flock -w 30 9 || { echo 'the tunnel bridge start lock was held' >&2; exit 1; }",
  'script="$dir/tunnel-bridge-$hash.cjs"',
  'pid=$(cat "$dir/pid" 2>/dev/null)',
  `cmdline=$(tr '\\0' '\\n' <"/proc/$pid/cmdline" 2>/dev/null)`,
  `if printf '%s\\n' "$cmdline" | grep -qxF "$script"; then exit 0; fi`,
  `if printf '%s\\n' "$cmdline" | grep -q '/tunnel-bridge-[0-9a-f]*\\.cjs$' && kill "$pid" 2>/dev/null; then`,
  "  tries=0",
  '  while kill -0 "$pid" 2>/dev/null && [ "$tries" -le 20 ]; do tries=$((tries + 1)); sleep 0.1; done',
  "fi",
  'rm -f "$dir"/tunnel-bridge-*.cjs',
  `printf '%s' "$source" >"$script"`,
  `setsid node "$script" ${TUNNEL_BRIDGE.MODE.SERVE} "$port" "$root" "$hash" >"$dir/bridge.log" 2>&1 </dev/null 9>&- &`,
  'pid="$!"',
  'echo "$pid" >"$dir/pid"',
  "tries=0",
  `until kill -0 "$pid" 2>/dev/null && curl -s -o /dev/null -D - --max-time 1 "http://127.0.0.1:$port/" | tr -d '\\r' | grep -qixF "${TUNNEL_BRIDGE.MARK_HEADER}: $hash"; do`,
  `  kill -0 "$pid" 2>/dev/null && [ "$tries" -lt ${TUNNEL_BRIDGE.WAIT_TENTHS} ] || { echo 'the tunnel bridge did not start' >&2; tail -n 20 "$dir/bridge.log" >&2; exit ${TUNNEL_BRIDGE_START_EXIT.NOT_STARTED}; }`,
  "  tries=$((tries + 1))",
  "  sleep 0.1",
  "done",
].join("\n");

export function startTunnelBridge(root: string): CommandAsk {
  return {
    command: "bash",
    args: [
      "-c",
      START_SCRIPT,
      "tunnel-bridge",
      TUNNEL_BRIDGE_SOURCE,
      SOURCE_HASH,
      String(TUNNEL_BRIDGE.PORT),
      TUNNEL_BRIDGE.STATE_DIRECTORY,
      root,
    ],
  };
}

export function tunnelBridgeStarted(run: CommandRun): boolean {
  return run.exitCode === 0;
}

export function tunnelBridgePath(bridge: TunnelBridge): string {
  switch (bridge.kind) {
    case TUNNEL_KIND.PORT_FORWARD:
      return `${TUNNEL_BRIDGE.PATH.FORWARD}?${new URLSearchParams({ [TUNNEL_BRIDGE.PORT_QUERY]: String(bridge.port) })}`;
    case TUNNEL_KIND.MIRROR:
      return bridge.workspace ? TUNNEL_BRIDGE.PATH.WORKSPACE : TUNNEL_BRIDGE.PATH.MIRROR;
  }
}
