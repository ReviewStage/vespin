import {
  MIRROR_BOUNDS,
  MIRROR_FILE_MODE,
  MIRROR_FRAME,
  MIRROR_HASH,
} from "@repo/features/sandbox-mirror-wire";

export const MIRROR_BRIDGE_STEP = { LIST: "list", BASE: "base", WATCH: "watch" } as const;

export type MirrorBridgeStep = (typeof MIRROR_BRIDGE_STEP)[keyof typeof MIRROR_BRIDGE_STEP];

const SETTLE = { QUIET_MS: 200, LONGEST_MS: 1000 } as const;

export const MIRROR_SESSION_SOURCE = `
const { execFileSync } = require("node:child_process");
const gitIn = (root, args) => execFileSync("git", args, {
  cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"],
});
const mirrorBase = (root) => {
  const cloned = gitIn(root, ["config", "--get", "remote.origin.fetch"]).trim().split(":")[1];
  // Note that a plain clone fetches every branch, so its default branch stands for the one it was cloned at.
  const from = cloned.includes("*") ? "refs/remotes/origin/HEAD" : cloned;
  return gitIn(root, ["merge-base", "HEAD", from]).trim();
};
const mirrorSession = (root, say, stop, repository) => {
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const STOPPED = Symbol("stopped");
let channel;
let ended = false;
let listing = new Map();
let quiet;
let longest;
const watched = new Map();
const fail = (step) => {
  say({ bridge: "failed", step });
  throw STOPPED;
};
const safe = (act) => (...args) => {
  if (ended) return undefined;
  try { return act(...args); } catch { return stop(); }
};
const attempt = (step, act) => {
  try { return act(); } catch { return fail(step); }
};
const tell = (message) => {
  if (channel === undefined) return;
  const named = repository === undefined ? message : { ...message, repository };
  say({ type: "data", channel, data: Buffer.from(JSON.stringify(named)).toString("base64") });
};
const list = () => {
  const found = new Map();
  for (const name of gitIn(root, ["ls-files", "-co", "--exclude-standard", "-z"]).split("\\0")) {
    if (name === "") continue;
    let stat;
    try { stat = fs.lstatSync(path.join(root, name)); } catch { continue; }
    if (stat.isFile()) found.set(name, stat);
  }
  return found;
};
const hashOf = (name) => createHash("${MIRROR_HASH.ALGORITHM}").update(fs.readFileSync(path.join(root, name))).digest("${MIRROR_HASH.ENCODING}");
const manifest = () => {
  const files = [];
  for (const [name, stat] of listing) {
    // Note that a file the manifest cannot read leaves the listing too, because the Mac is told it is gone and the next listing must find it new.
    try { files.push({ path: name, size: stat.size, hash: hashOf(name) }); } catch { listing.delete(name); }
  }
  return { type: "${MIRROR_FRAME.MANIFEST}", files };
};
const fileOf = (name, stat) => {
  if (stat.size > ${MIRROR_BOUNDS.FILE_BYTES}) return { type: "${MIRROR_FRAME.SKIPPED}", path: name, size: stat.size };
  let bytes;
  try { bytes = fs.readFileSync(path.join(root, name)); } catch { return undefined; }
  const mode = (stat.mode & 0o111) === 0 ? "${MIRROR_FILE_MODE.REGULAR}" : "${MIRROR_FILE_MODE.EXECUTABLE}";
  return { type: "${MIRROR_FRAME.FILE}", path: name, mode, bytes: bytes.toString("base64") };
};
const send = (name, stat) => {
  const message = fileOf(name, stat);
  if (message !== undefined) tell(message);
  return message !== undefined;
};
const watchFolders = () => {
  const folders = new Set([""]);
  for (const name of listing.keys()) {
    for (let folder = path.posix.dirname(name); folder !== "." && !folders.has(folder); folder = path.posix.dirname(folder)) {
      folders.add(folder);
    }
  }
  for (const [folder, watcher] of watched) {
    if (!folders.has(folder)) { watcher.close(); watched.delete(folder); }
  }
  for (const folder of folders) {
    if (watched.has(folder)) continue;
    // Note that a folder gone since the listing is skipped rather than failed, and listed again, because the changes of that listing are still to be told and the folder may be back before its parent's watch.
    let watcher;
    try { watcher = fs.watch(path.join(root, folder), stir); } catch (error) {
      if (error.code === "ENOENT") { stir(); continue; }
      throw error;
    }
    watcher.on("error", safe(() => fail("${MIRROR_BRIDGE_STEP.WATCH}")));
    watched.set(folder, watcher);
  }
};
const open = (opened) => {
  channel = opened;
  listing = attempt("${MIRROR_BRIDGE_STEP.LIST}", list);
  attempt("${MIRROR_BRIDGE_STEP.WATCH}", watchFolders);
  tell({ type: "${MIRROR_FRAME.HEADER}", base: attempt("${MIRROR_BRIDGE_STEP.BASE}", () => mirrorBase(root)) });
  tell(manifest());
};
const settle = safe(() => {
  clearTimeout(quiet);
  clearTimeout(longest);
  quiet = undefined;
  longest = undefined;
  if (channel === undefined) return;
  const was = listing;
  listing = attempt("${MIRROR_BRIDGE_STEP.LIST}", list);
  // Note that we watch the new listing's folders before telling any change, because the Mac may answer one with the next at once, in a folder new since.
  attempt("${MIRROR_BRIDGE_STEP.WATCH}", watchFolders);
  for (const [name, stat] of listing) {
    const before = was.get(name);
    const moved = before === undefined || before.size !== stat.size || before.mtimeMs !== stat.mtimeMs;
    // Note that a file it cannot read leaves the listing, as the manifest's does, because only a listing that finds it new sends it once it can be read.
    if ((moved || (before.mode & 0o111) !== (stat.mode & 0o111)) && !send(name, stat)) listing.delete(name);
  }
  for (const name of was.keys()) {
    if (!listing.has(name)) tell({ type: "${MIRROR_FRAME.DELETE}", path: name });
  }
});
const stir = safe(() => {
  clearTimeout(quiet);
  quiet = setTimeout(settle, ${SETTLE.QUIET_MS});
  if (longest === undefined) longest = setTimeout(settle, ${SETTLE.LONGEST_MS});
});
const answer = (paths) => {
  for (const name of paths) {
    const stat = listing.get(name);
    if (stat !== undefined) send(name, stat);
    else tell({ type: "${MIRROR_FRAME.DELETE}", path: name });
  }
};
const asked = (data) => {
  const message = JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  if (Array.isArray(message.paths)) answer(message.paths);
};
const take = safe((line) => {
  let frame;
  try { frame = JSON.parse(line); } catch { return; }
  if (frame === null || typeof frame !== "object" || !Number.isInteger(frame.channel)) return;
  if (frame.type === "open") open(frame.channel);
  else if (frame.channel !== channel) return;
  else if (frame.type === "data" && typeof frame.data === "string") asked(frame.data);
  else if (frame.type === "close") channel = undefined;
});
const end = () => {
  ended = true;
  channel = undefined;
  clearTimeout(quiet);
  clearTimeout(longest);
  for (const watcher of watched.values()) watcher.close();
  watched.clear();
};
return { take, end };
};
const workspaceSession = (root, say, stop) => {
  const fs = require("node:fs");
  const path = require("node:path");
  const sessions = new Map();
  const watched = new Set();
  let opening;
  let quiet;
  const foldersIn = (folder) => fs.readdirSync(path.join(root, folder), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const watch = (folder) => {
    if (watched.has(folder)) return;
    fs.watch(path.join(root, folder), stir).on("error", stop);
    watched.add(folder);
  };
  const look = () => {
    watch("");
    for (const owner of foldersIn("").filter((name) => !name.startsWith("."))) {
      watch(owner);
      for (const name of foldersIn(owner)) {
        const repository = owner + "/" + name;
        const folder = path.join(root, repository);
        if (sessions.has(repository) || name.endsWith(".copying") || !fs.existsSync(path.join(folder, ".git"))) continue;
        // Note that a repository with no commit from GitHub waits on its git folder, because it may still be cloning and the Mac has nothing to make its worktree from.
        try { mirrorBase(folder); } catch { watch(path.join(repository, ".git")); continue; }
        // Note that a repository git can no longer read has been removed, so it alone leaves, because any other failure is the whole mirror's.
        const removed = () => {
          try { mirrorBase(folder); return false; } catch { return true; }
        };
        const session = mirrorSession(folder, (frame) => {
          if (frame.bridge === undefined || !removed()) say(frame);
        }, () => {
          if (!removed()) return stop();
          session.end();
          if (sessions.get(repository) !== session) return;
          sessions.delete(repository);
          watched.delete(path.join(repository, ".git"));
          stir();
        }, repository);
        sessions.set(repository, session);
        session.take(opening);
      }
    }
  };
  const safe = (act) => (...args) => {
    try { return act(...args); } catch { return stop(); }
  };
  const stir = () => {
    clearTimeout(quiet);
    quiet = setTimeout(safe(look), ${SETTLE.QUIET_MS});
  };
  const take = safe((line) => {
    const frame = JSON.parse(line);
    if (frame.type === "open") {
      opening = line;
      look();
      const data = Buffer.from(JSON.stringify({ type: "${MIRROR_FRAME.WORKSPACE}" })).toString("base64");
      say({ type: "data", channel: frame.channel, data });
    } else if (frame.type === "data") {
      sessions.get(JSON.parse(Buffer.from(frame.data, "base64").toString("utf8")).repository)?.take(line);
    }
  });
  return { take };
};
`;
