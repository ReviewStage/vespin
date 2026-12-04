import { createHash } from "node:crypto";
import { TUNNEL_KIND } from "@repo/features/sandbox-tunnel-wire";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { CODER } from "../agents/coder-host/bounds.js";
import { LINK_SANDBOX_STATE_FOLDER, SANDBOX_STATE_FOLDER } from "../agents/sandbox-state-folder.js";
import { MIRROR_SESSION_SOURCE } from "./mirror-bridge.js";

export type TunnelBridge =
  | { readonly kind: typeof TUNNEL_KIND.PORT_FORWARD; readonly port: number }
  | { readonly kind: typeof TUNNEL_KIND.MIRROR };

export const TUNNEL_BRIDGE_WORD = { KEY: "bridge", READY: "ready", FAILED: "failed" } as const;

export const TUNNEL_BRIDGE = {
  PORT: 9401,
  STATE_DIRECTORY: `${SANDBOX_STATE_FOLDER}/tunnel-bridge`,
  WAIT_TENTHS: 50,
  MESSAGE_BYTES: 4 * 1024 * 1024,
  PATH: { FORWARD: "/forward", MIRROR: "/mirror" },
  PORT_QUERY: "port",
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
const [listen, root] = process.argv.slice(-2).map(String);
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
  socket.on("close", finish);
  socket.on("error", () => socket.destroy());
  return { say: (frame) => write(OP.TEXT, Buffer.from(JSON.stringify(frame))), close };
};
const said = (status) => "HTTP/1.1 " + status + " " + http.STATUS_CODES[status] + "\\r\\nConnection: close\\r\\nContent-Length: 0\\r\\n\\r\\n";
const startOf = (address) => {
  if (address.pathname === "${TUNNEL_BRIDGE.PATH.MIRROR}") return (say, stop) => mirrorSession(root, say, stop);
  if (address.pathname !== "${TUNNEL_BRIDGE.PATH.FORWARD}") return undefined;
  const port = Number(address.searchParams.get("${TUNNEL_BRIDGE.PORT_QUERY}"));
  return Number.isInteger(port) && port > 0 && port < 65536 ? (say) => forwardSession(port, say) : undefined;
};
const server = http.createServer((request, response) => void response.writeHead(426).end());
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
  session = start(peer.say, peer.close);
  peer.say({ bridge: "ready" });
  if (head.length > 0) socket.emit("data", head);
});
server.listen(Number(listen), "127.0.0.1");
`;

const SOURCE_HASH = createHash("sha256").update(TUNNEL_BRIDGE_SOURCE).digest("hex").slice(0, 12);

const START_SCRIPT = [
  "set -u",
  'source="$1" hash="$2" port="$3" dir="$HOME/$4" root="$5"',
  `(cd "$HOME" && ${LINK_SANDBOX_STATE_FOLDER})`,
  'mkdir -p "$dir" && chmod 700 "$dir"',
  'exec 9>"$dir/start.lock"',
  "flock -w 30 9",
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
  'setsid node "$script" "$port" "$root" >"$dir/bridge.log" 2>&1 </dev/null 9>&- &',
  'echo "$!" >"$dir/pid"',
  "tries=0",
  'until curl -s -o /dev/null --max-time 1 "http://127.0.0.1:$port/"; do',
  `  tries=$((tries + 1)); [ "$tries" -le ${TUNNEL_BRIDGE.WAIT_TENTHS} ] || { echo 'the tunnel bridge did not start' >&2; tail -n 20 "$dir/bridge.log" >&2; exit ${TUNNEL_BRIDGE_START_EXIT.NOT_STARTED}; }`,
  "  sleep 0.1",
  "done",
].join("\n");

export function startTunnelBridge(): CommandAsk {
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
      CODER.CHECKOUT_PATH,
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
      return TUNNEL_BRIDGE.PATH.MIRROR;
  }
}
