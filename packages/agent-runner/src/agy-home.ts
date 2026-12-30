import {
  copyFileSync,
  cpSync,
  type Dirent,
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { AGY_MCP_CONFIG } from "./agy-mcp.js";
import { AGY_FOLDER, AGY_PIN } from "./pins.js";

const LINKED_FOLDERS = [
  AGY_FOLDER.GEMINI,
  AGY_FOLDER.IN_HOME,
  dirname(join(AGY_FOLDER.IN_HOME, AGY_PIN.LOGIN_FILES.AUTH_STATE)),
  AGY_FOLDER.CONFIG,
] as const;

const FILLED_BY_AGY = [
  ...AGY_FOLDER.SESSIONS.map((name) => join(AGY_FOLDER.IN_HOME, name)),
  ...["annotations", "builtin", "crashes", "implicit", "media_cas"].map((name) =>
    join(AGY_FOLDER.IN_HOME, name),
  ),
  join(AGY_FOLDER.CONFIG, "projects"),
] as const;

const SIGN_IN = [
  join(AGY_FOLDER.IN_HOME, AGY_PIN.LOGIN_FILES.TOKEN),
  join(AGY_FOLDER.IN_HOME, AGY_PIN.LOGIN_FILES.AUTH_STATE),
] as const;

const MCP_SIGN_INS = join(AGY_FOLDER.IN_HOME, AGY_PIN.MCP_SIGN_INS);

const HELD_IN_MEMORY: readonly string[] = [
  ...LINKED_FOLDERS,
  ...SIGN_IN,
  MCP_SIGN_INS,
  AGY_MCP_CONFIG,
];

const KEPT_OPEN_BY_AGY = join(AGY_FOLDER.IN_HOME, "conversation_summaries.db");

const UNFINISHED = /\.tmp$|-(?:wal|shm|journal)$/u;

function staysInMemory(path: string): boolean {
  return HELD_IN_MEMORY.some((held) => path === held || path.startsWith(`${held}.`));
}

function stands(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

function linkPluginSignIns(diskHome: string, memoryHome: string): void {
  const onDisk = join(diskHome, AGY_PIN.PLUGIN_SIGN_INS.FOLDER);
  const inMemory = join(memoryHome, AGY_PIN.PLUGIN_SIGN_INS.FOLDER);
  mkdirSync(inMemory, { recursive: true, mode: 0o700 });

  if (lstatSync(onDisk, { throwIfNoEntry: false })?.isDirectory() === true) {
    cpSync(onDisk, inMemory, { recursive: true });
  }

  rmSync(onDisk, { recursive: true, force: true });
  mkdirSync(dirname(onDisk), { recursive: true });
  symlinkSync(inMemory, onDisk);
}

export function linkAgyHome(diskHome: string, memoryHome: string): void {
  for (const path of FILLED_BY_AGY) {
    const folder = join(diskHome, path);

    if (!stands(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 });
  }

  for (const file of SIGN_IN) rmSync(join(diskHome, file), { force: true });

  for (const folder of LINKED_FOLDERS) {
    mkdirSync(join(diskHome, folder), { recursive: true, mode: 0o700 });
    mkdirSync(join(memoryHome, folder), { recursive: true, mode: 0o700 });

    for (const name of readdirSync(join(diskHome, folder))) {
      const path = join(folder, name);

      if (staysInMemory(path)) continue;
      rmSync(join(memoryHome, path), { recursive: true, force: true });
      symlinkSync(join(diskHome, path), join(memoryHome, path));
    }
  }

  if (!stands(join(memoryHome, KEPT_OPEN_BY_AGY))) {
    symlinkSync(join(diskHome, KEPT_OPEN_BY_AGY), join(memoryHome, KEPT_OPEN_BY_AGY));
  }

  if (stands(join(diskHome, MCP_SIGN_INS))) {
    copyFileSync(join(diskHome, MCP_SIGN_INS), join(memoryHome, MCP_SIGN_INS));
    rmSync(join(diskHome, MCP_SIGN_INS));
  }

  linkPluginSignIns(diskHome, memoryHome);
  rmSync(join(memoryHome, AGY_MCP_CONFIG), { force: true });

  if (stands(join(diskHome, AGY_MCP_CONFIG))) {
    copyFileSync(join(diskHome, AGY_MCP_CONFIG), join(memoryHome, AGY_MCP_CONFIG));
  }
}

function madeByAgy(folder: string, entry: Dirent): boolean {
  return (
    (entry.isFile() || entry.isDirectory()) &&
    !UNFINISHED.test(entry.name) &&
    !staysInMemory(join(folder, entry.name))
  );
}

export function keepAgyChanges(diskHome: string, memoryHome: string): void {
  for (const folder of LINKED_FOLDERS) {
    const made = readdirSync(join(memoryHome, folder), { withFileTypes: true });

    for (const entry of made.filter((each) => madeByAgy(folder, each))) {
      const from = join(memoryHome, folder, entry.name);
      const to = join(diskHome, folder, entry.name);

      if (entry.isDirectory()) {
        cpSync(from, to, { recursive: true });
        rmSync(from, { recursive: true });
        symlinkSync(to, from);
      } else {
        copyFileSync(from, `${to}.vespin`);
        renameSync(`${to}.vespin`, to);
        rmSync(`${from}.tmp`, { force: true });
        symlinkSync(to, `${from}.tmp`);
        renameSync(`${from}.tmp`, from);
      }
    }
  }
}
