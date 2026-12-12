import type { ListeningPortsAnswer, PortLabel } from "@repo/features/listening-ports-wire";
import type { CommandAsk, CommandRun } from "@repo/sandbox";
import { Result, Schema } from "effect";
import { SANDBOX_BROWSER } from "../browser/sandbox-browser.js";
import { DESKTOP_BRIDGE_PORT, PORT_PROXY } from "../sandbox-port-proxy.js";
import { labelOf } from "./port-label.js";

const SOCKET_TABLES = ["/proc/net/tcp", "/proc/net/tcp6"] as const;

const TABLE_HEADER = "local_address";

const COLUMN = { LOCAL_ADDRESS: 1, STATE: 3, UID: 7, INODE: 9 } as const;

const LISTEN_STATE = "0A";

const ROOT_UID = "0";

const PUBLISHERS: ReadonlySet<string> = new Set(["docker-proxy", "rootlesskit"]);

const OWN_PORTS: ReadonlySet<number> = new Set([
  SANDBOX_BROWSER.DEVTOOLS_PORT,
  PORT_PROXY.PORT,
  DESKTOP_BRIDGE_PORT,
]);

const LISTENERS_MARK = "vespin-listeners";

const LISTENERS_SOURCE = String.raw`"use strict";
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "fish"]);
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
const parentOf = (pid) => Number(read("/proc/" + pid + "/stat").replace(/^.*\) /s, "").split(" ")[1]);
const nameOf = (pid) => read("/proc/" + pid + "/comm").trim();
const argvOf = (pid) => read("/proc/" + pid + "/cmdline").split("\0").filter(Boolean);
const wanted = new Set();
for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
  for (const line of read(table).split("\n").slice(1)) {
    const cells = line.trim().split(/\s+/);
    if (cells[3] === "0A") wanted.add(cells[9]);
  }
}
const found = new Map();
for (const pid of fs.readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
  if (found.size === wanted.size) break;
  let fds = [];
  try { fds = fs.readdirSync("/proc/" + pid + "/fd"); } catch { continue; }
  for (const fd of fds) {
    let link = "";
    try { link = fs.readlinkSync("/proc/" + pid + "/fd/" + fd); } catch { continue; }
    const inode = (/^socket:\[(\d+)\]$/.exec(link) || [])[1];
    if (inode !== undefined && wanted.has(inode) && !found.has(inode)) found.set(inode, Number(pid));
  }
}
let published;
const containerOf = (argv) => {
  const at = argv.indexOf("-host-port");
  if (at === -1) return undefined;
  if (published === undefined) {
    published = new Map();
    let rows = "";
    try { rows = execFileSync("docker", ["ps", "--format", "{{.Names}}\t{{.Ports}}"], { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] }); } catch {}
    for (const row of rows.split("\n")) {
      const [name, ports = ""] = row.split("\t");
      for (const [, first, last = first] of ports.matchAll(/:(\d+)(?:-(\d+))?->[^,]*\/tcp/g)) {
        for (let port = Number(first); port <= Number(last); port++) published.set(String(port), name);
      }
    }
  }
  return published.get(argv[at + 1]);
};
for (const [inode, listener] of found) {
  let pid = listener;
  for (let parent = parentOf(pid); parent > 1 && !SHELLS.has(nameOf(parent)); parent = parentOf(pid)) pid = parent;
  if (!SHELLS.has(nameOf(parentOf(pid)))) pid = listener;
  const container = nameOf(listener) === "docker-proxy" ? containerOf(argvOf(listener)) : undefined;
  console.log(JSON.stringify({ inode, command: argvOf(pid), listener: argvOf(listener), container }));
}
`;

const ListenerLine = Schema.fromJsonString(
  Schema.Struct({
    inode: Schema.String,
    command: Schema.Array(Schema.String),
    listener: Schema.Array(Schema.String),
    container: Schema.optional(Schema.String),
  }),
);

type Listener = typeof ListenerLine.Type;

const readListenerLine = Schema.decodeUnknownResult(ListenerLine);

interface KeptSocket {
  readonly port: number;
  readonly inode: string;
  readonly byRoot: boolean;
}

export function readSocketTables(): CommandAsk {
  const script = [
    `cat ${SOCKET_TABLES.join(" ")}`,
    `echo ${LISTENERS_MARK}`,
    `sudo -n node -e '${LISTENERS_SOURCE}' 2>/dev/null`,
    "true",
  ].join("; ");

  return { command: "sh", args: ["-c", script] };
}

function keptSocket(row: string): KeptSocket | undefined {
  const columns = row.trim().split(/\s+/);

  if (columns[COLUMN.STATE] !== LISTEN_STATE) return undefined;
  const port = Number.parseInt(columns[COLUMN.LOCAL_ADDRESS]?.split(":").at(-1) ?? "", 16);

  return OWN_PORTS.has(port)
    ? undefined
    : { port, inode: columns[COLUMN.INODE] ?? "", byRoot: columns[COLUMN.UID] === ROOT_UID };
}

function publishes(listener: Listener | undefined): boolean {
  return PUBLISHERS.has(listener?.listener[0]?.split("/").at(-1) ?? "");
}

function listenersOf(lines: readonly string[]): Map<string, Listener> {
  const listeners = new Map<string, Listener>();

  for (const line of lines) {
    const read = readListenerLine(line);

    if (Result.isSuccess(read)) listeners.set(read.success.inode, read.success);
  }

  return listeners;
}

function labelsOf(
  sockets: readonly KeptSocket[],
  listeners: ReadonlyMap<string, Listener>,
): PortLabel[] {
  const made = new Map<number, { readonly ran: string; readonly own: string | undefined }>();

  for (const { port, inode } of sockets) {
    const listener = listeners.get(inode);

    if (listener === undefined || made.has(port)) continue;
    const own = listener.container ?? labelOf(listener.listener);
    const ran = listener.container ?? labelOf(listener.command) ?? own;

    if (ran !== undefined) made.set(port, { ran, own });
  }

  const readings = [...made.values()].map(({ ran }) => ran);

  return [...made]
    .map(([port, { ran, own }]) => ({
      port,
      label: readings.indexOf(ran) !== readings.lastIndexOf(ran) && own !== undefined ? own : ran,
    }))
    .sort((a, b) => a.port - b.port);
}

export function listeningPortsOf(
  run: CommandRun,
): Omit<ListeningPortsAnswer, "running"> | undefined {
  const mark = run.stdout.indexOf(`${LISTENERS_MARK}\n`);
  const tables = mark === -1 ? run.stdout : run.stdout.slice(0, mark);
  const printed = mark === -1 ? "" : run.stdout.slice(mark + LISTENERS_MARK.length + 1);

  if (!tables.includes(TABLE_HEADER)) return undefined;
  const listeners = listenersOf(printed.split("\n"));

  const sockets = tables
    .split("\n")
    .flatMap((row) => keptSocket(row) ?? [])
    .filter(({ inode, byRoot }) => !byRoot || publishes(listeners.get(inode)));

  const ports = [...new Set(sockets.map(({ port }) => port))].sort((a, b) => a - b);

  return { ports, labels: labelsOf(sockets, listeners) };
}
