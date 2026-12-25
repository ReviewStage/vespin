import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Predicate } from "effect";
import * as pins from "../src/pins.ts";

const MIN_AGE_HOURS = 24;

const REGISTRY = "https://registry.npmjs.org";
const SDK = "@anthropic-ai/claude-agent-sdk";
const CODEX = "@openai/codex";
const CURSOR_SDK = "@cursor/sdk";

const packageRoot = path.resolve(import.meta.dirname, "..");
const repositoryRoot = path.resolve(packageRoot, "..", "..");
const PINS_FILE = path.join(packageRoot, "src", "pins.ts");
const PACKAGE_FILE = path.join(packageRoot, "package.json");

const PROVISION_COMMON = path.join(
  repositoryRoot,
  "apps",
  "web",
  "agent-image",
  "provision-common.sh",
);

const MACH_O = {
  MAGIC_64: 0xfeedfacf,
  FAT_MAGIC: 0xcafebabe,
  CPU_TYPE_ARM64: 0x0100000c,
  LC_CODE_SIGNATURE: 0x1d,
  EMBEDDED_SIGNATURE: 0xfade0cc0,
  CODE_DIRECTORY: 0xfade0c02,
  SUPPORTS_TEAM_ID: 0x20200,
};

const TOOLS = {
  claude: {
    title: "Claude Agent SDK",
    package: SDK,
    current: () => pins.CLAUDE_CODE_PIN.SDK_VERSION,
    hostPins: [
      ["CLAUDE_CODE_MAC_PIN", pins.CLAUDE_CODE_MAC_PIN, `${SDK}-darwin-arm64`, ""],
      ["CLAUDE_CODE_LINUX_PINS.x64", pins.CLAUDE_CODE_LINUX_PINS.x64, `${SDK}-linux-x64`, ""],
      ["CLAUDE_CODE_LINUX_PINS.arm64", pins.CLAUDE_CODE_LINUX_PINS.arm64, `${SDK}-linux-arm64`, ""],
    ],
  },
  codex: {
    title: "Codex",
    package: CODEX,
    current: () => pins.CODEX_PIN.VERSION,
    hostPins: [
      ["CODEX_MAC_PIN", pins.CODEX_MAC_PIN, CODEX, "-darwin-arm64"],
      ["CODEX_LINUX_PINS.x64", pins.CODEX_LINUX_PINS.x64, CODEX, "-linux-x64"],
      ["CODEX_LINUX_PINS.arm64", pins.CODEX_LINUX_PINS.arm64, CODEX, "-linux-arm64"],
    ],
  },
  cursor: {
    title: "Cursor SDK",
    package: CURSOR_SDK,
    current: () => pins.CURSOR_SDK_PIN.VERSION,
    hostPins: [["CURSOR_SDK_MAC_PIN", pins.CURSOR_SDK_MAC_PIN, CURSOR_SDK, ""]],
  },
};

const AGY = "agy";

const GROK = "grok";

const GROK_PACKAGE = "@xai-official/grok";

const GROK_BUILDS = [
  [`${GROK_PACKAGE}-linux-x64`, pins.GROK_PIN.BUILDS.x64],
  [`${GROK_PACKAGE}-linux-arm64`, pins.GROK_PIN.BUILDS.arm64],
  [`${GROK_PACKAGE}-darwin-arm64`, pins.GROK_PIN.MAC_BUILDS.arm64],
  [`${GROK_PACKAGE}-darwin-x64`, pins.GROK_PIN.MAC_BUILDS.x64],
];

const AGY_PLATFORMS = {
  x64: { manifest: "linux_amd64", folder: "linux-x64" },
  arm64: { manifest: "linux_arm64", folder: "linux-arm" },
};

const AGY_BUCKET = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";

const AGY_LOGIN_CHECK = {
  TOKEN: {
    token: {
      access_token: "bump-check-access",
      token_type: "Bearer",
      refresh_token: "bump-check-refresh",
      expiry: "2099-01-01T00:00:00Z",
    },
    auth_method: "consumer",
  },
  LOADED: "keyringAuth: loaded token",
  API_KEY_METHOD: "gemini-api-key",
  WAIT_MS: 90_000,
};

const SDK_DEPENDENCY = { claude: SDK, cursor: CURSOR_SDK };

function say(line) {
  process.stderr.write(`${line}\n`);
}

function run(command, args, cwd = repositoryRoot) {
  execFileSync(command, args, { cwd, stdio: ["ignore", process.stderr, process.stderr] });
}

async function registryJson(name) {
  const answer = await fetch(`${REGISTRY}/${name}`);

  if (!answer.ok) throw new Error(`${REGISTRY}/${name} answered ${answer.status}`);

  return answer.json();
}

function stable(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/u.exec(version);

  return match ? match.slice(1).map(Number) : undefined;
}

function newer(left, right) {
  const [a, b] = [stable(left), stable(right)];
  const index = a.findIndex((part, at) => part !== b[at]);

  return index !== -1 && a[index] > b[index];
}

async function chooseRelease(name) {
  const packument = await registryJson(name);
  const latest = packument["dist-tags"].latest;
  const before = Date.now() - MIN_AGE_HOURS * 3_600_000;

  const settled = Object.keys(packument.versions).filter(
    (version) =>
      stable(version) &&
      !newer(version, latest) &&
      Date.parse(packument.time[version]) <= before &&
      !packument.versions[version].deprecated,
  );

  if (settled.length === 0) throw new Error(`${name} has no stable release ${MIN_AGE_HOURS}h old`);

  return settled.reduce((best, version) => (newer(version, best) ? version : best));
}

function pinnedExecutables(root, members, files) {
  const folders = new Set(files.map((file) => path.dirname(file)));
  const found = [];

  for (const member of members) {
    const at = path.join(root, member);

    const entries = statSync(at).isDirectory()
      ? readdirSync(at, { recursive: true, withFileTypes: true }).map((entry) =>
          path.join(entry.parentPath, entry.name),
        )
      : [at];

    for (const file of entries) {
      const info = statSync(file, { throwIfNoEntry: false });
      const relative = path.relative(root, file);
      const executable = info?.isFile() && (info.mode & 0o111) !== 0;

      if (executable && folders.has(path.dirname(relative))) found.push(relative);
    }
  }

  return found.sort();
}

function codeDirectoryTeam(bytes, directory) {
  if (bytes.readUInt32BE(directory) !== MACH_O.CODE_DIRECTORY) throw new Error("no CodeDirectory");

  if (bytes.readUInt32BE(directory + 8) < MACH_O.SUPPORTS_TEAM_ID) return undefined;
  const offset = bytes.readUInt32BE(directory + 48);

  if (offset === 0) return undefined;
  const start = directory + offset;

  return bytes.toString("latin1", start, bytes.indexOf(0, start));
}

function signatureTeam(bytes, blob) {
  if (bytes.readUInt32BE(blob) !== MACH_O.EMBEDDED_SIGNATURE) throw new Error("no signature");
  const count = bytes.readUInt32BE(blob + 8);

  for (let index = 0; index < count; index += 1) {
    const entry = blob + 12 + index * 8;

    if (bytes.readUInt32BE(entry) === 0) {
      return codeDirectoryTeam(bytes, blob + bytes.readUInt32BE(entry + 4));
    }
  }

  throw new Error("a signature with no CodeDirectory");
}

function arm64Slice(bytes) {
  if (bytes.readUInt32BE(0) !== MACH_O.FAT_MAGIC) return 0;
  const count = bytes.readUInt32BE(4);

  for (let index = 0; index < count; index += 1) {
    const arch = 8 + index * 20;

    if (bytes.readUInt32BE(arch) === MACH_O.CPU_TYPE_ARM64) return bytes.readUInt32BE(arch + 8);
  }

  throw new Error("a universal binary with no arm64 slice");
}

function machOTeam(file) {
  const bytes = readFileSync(file);
  const base = arm64Slice(bytes);

  if (bytes.readUInt32LE(base) !== MACH_O.MAGIC_64) throw new Error(`${file} is no 64-bit Mach-O`);
  const commands = bytes.readUInt32LE(base + 16);
  let at = base + 32;

  for (let index = 0; index < commands; index += 1) {
    if (bytes.readUInt32LE(at) === MACH_O.LC_CODE_SIGNATURE) {
      return signatureTeam(bytes, base + bytes.readUInt32LE(at + 8));
    }

    at += bytes.readUInt32LE(at + 4);
  }

  throw new Error(`${file} is not signed`);
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function fetchArchive(name, version, archive) {
  const manifest = await registryJson(`${name}/${version}`);

  if (manifest.dist.tarball !== archive) {
    throw new Error(`the pin's address ${archive} is not npm's ${manifest.dist.tarball}`);
  }

  const answer = await fetch(archive);

  if (!answer.ok) throw new Error(`${archive} answered ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  const [algorithm, digest] = manifest.dist.integrity.split("-");

  if (createHash(algorithm).update(bytes).digest("base64") !== digest) {
    throw new Error(`${archive} does not match npm's integrity`);
  }

  return bytes;
}

function partOf(archive) {
  const match = /^https:\/\/registry\.npmjs\.org\/(.+)\/-\/([^/]+)$/u.exec(archive);

  if (!match) throw new Error(`${archive} is no npm tarball address`);

  return { name: match[1], file: match[2] };
}

function meets(version, range) {
  return range.split("||").some((each) => {
    const want = each.trim();

    if (stable(want)) return want === version;

    if (!want.startsWith("^") || !stable(want.slice(1))) return false;
    const [have, floor] = [stable(version), stable(want.slice(1))];
    const held = floor.findIndex((part) => part !== 0);
    const fixed = held === -1 ? 3 : held + 1;

    return (
      have.slice(0, fixed).join() === floor.slice(0, fixed).join() && !newer(want.slice(1), version)
    );
  });
}

function requiredOf(manifest) {
  const optional = manifest.peerDependenciesMeta ?? {};

  const peers = Object.entries(manifest.peerDependencies ?? {}).filter(
    ([name]) => optional[name]?.optional !== true,
  );

  return [...Object.entries(manifest.dependencies ?? {}), ...peers];
}

function partRelease(label, each, name, to, manifests) {
  if (each.name === `${name}-darwin-arm64`) return { ...each, version: to, withRelease: true };
  const named = manifests.flatMap(requiredOf).find(([dependency]) => dependency === each.name);

  if (named === undefined) return undefined;
  const [, range] = named;
  const current = each.file.slice(each.file.lastIndexOf("-") + 1, -".tgz".length);
  const version = stable(range) ? range : meets(current, range) ? current : undefined;

  if (version === undefined) {
    throw new Error(`${label}: ${each.name}@${current} no longer meets ${range}`);
  }

  return { ...each, version, withRelease: false };
}

async function partReleases(label, pin, name, to) {
  const manifests = [await registryJson(`${name}/${to}`)];
  const parts = pin.PARTS.map((part) => ({ part, ...partOf(part.ARCHIVE) }));
  const chosen = new Map();

  for (let found = true; found; ) {
    found = false;

    for (const each of parts.filter((part) => !chosen.has(part.name))) {
      const release = partRelease(label, each, name, to, manifests);

      if (release === undefined) continue;
      chosen.set(each.name, release);
      found = true;

      if (!release.withRelease)
        manifests.push(await registryJson(`${each.name}/${release.version}`));
    }
  }

  for (const [dependency, range] of manifests.flatMap(requiredOf)) {
    const version = chosen.get(dependency)?.version;

    if (version === undefined) throw new Error(`${label}: nothing pins ${dependency}@${range}`);

    if (!meets(version, range)) {
      throw new Error(`${label}: ${dependency}@${version} does not meet ${range}`);
    }
  }

  return parts.map((each) => chosen.get(each.name) ?? { ...each, dropped: true });
}

async function readParts(label, pin, name, to, root, scratch) {
  if (pin.PARTS === undefined) return [];
  const reads = [];

  for (const [index, each] of (await partReleases(label, pin, name, to)).entries()) {
    if (each.dropped) {
      say(`  ${label}.PARTS: drops ${each.name}, which the release no longer names`);
      reads.push({ part: each.part, name: each.name, from: each.file, dropped: true });
      continue;
    }

    const file = each.file.replace(/-\d+\.\d+\.\d+\.tgz$/u, `-${each.version}.tgz`);
    const archive = `${REGISTRY}/${each.name}/-/${file}`;
    say(`  ${label}.PARTS: ${archive}`);
    const bytes = await fetchArchive(each.name, each.version, archive);
    const unpacked = path.join(scratch, `part-${index}`);
    mkdirSync(unpacked);
    writeFileSync(path.join(unpacked, "archive.tgz"), bytes);
    run("tar", ["-xzf", "archive.tgz"], unpacked);
    mkdirSync(path.dirname(path.join(root, each.part.INTO)), { recursive: true });
    renameSync(path.join(unpacked, each.part.ROOT), path.join(root, each.part.INTO));
    reads.push({
      part: each.part,
      name: each.name,
      from: each.file,
      file: each.withRelease ? each.file : file,
      sha256: sha256(bytes),
      bytes: bytes.length,
    });
  }

  return reads;
}

async function readHostPin([label, pin, name, suffix], from, to) {
  const archive = pin.ARCHIVE.replaceAll(from, to);
  say(`  ${label}: ${archive}`);
  const bytes = await fetchArchive(name, `${to}${suffix}`, archive);
  const scratch = mkdtempSync(path.join(tmpdir(), "agent-pin-"));

  try {
    writeFileSync(path.join(scratch, "archive.tgz"), bytes);
    run("tar", ["-xzf", "archive.tgz"], scratch);
    const root = path.join(scratch, pin.ROOT);
    const parts = await readParts(label, pin, name, to, root, scratch);
    const pinned = Object.keys(pin.FILES ?? {}).sort();

    const members = [
      ...pin.MEMBERS,
      ...parts.filter((read) => !read.dropped).map((read) => read.part.INTO),
    ];

    const kept = pinnedExecutables(root, members, pinned);

    const unpinned = kept.filter((file) => !pinned.includes(file));

    const absent = pinned.filter(
      (file) => !statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile(),
    );

    if (unpinned.length > 0 || absent.length > 0) {
      throw new Error(`${label} keeps executables ${kept.join(", ")}, not ${pinned.join(", ")}`);
    }

    for (const signed of pin.TEAM === undefined ? [] : (pin.SIGNED ?? [pin.BINARY])) {
      const team = machOTeam(path.join(root, signed));

      if (team !== pin.TEAM)
        throw new Error(`${label}'s ${signed} is signed by ${team}, not ${pin.TEAM}`);
    }

    const files = Object.fromEntries(
      pinned.map((file) => [file, sha256(readFileSync(path.join(root, file)))]),
    );

    return { label, pin, sha256: sha256(bytes), bytes: bytes.length, files, parts };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function sizeLiteral(bytes) {
  return String(bytes).replace(/\B(?=(\d{3})+(?!\d))/gu, "_");
}

function replaceOnce(text, from, to, where) {
  const count = text.split(from).length - 1;

  if (count !== 1)
    throw new Error(`${where} names ${JSON.stringify(from)} ${count} times, not once`);

  return text.replace(from, () => to);
}

function dropPart(text, archive) {
  const escaped = archive.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const object = new RegExp(`\\n[ \\t]*\\{\\s*ARCHIVE: ${escaped},[^{}]*\\},`, "gu");
  const count = text.match(object)?.length ?? 0;

  if (count !== 1) throw new Error(`pins.ts holds ${archive}'s part ${count} times, not once`);

  return text.replace(object, "");
}

function writePart(text, read) {
  const archive = `npmArchive("${read.name}", "${read.from}")`;

  if (read.dropped) return dropPart(text, archive);

  const named =
    read.file === read.from
      ? text
      : replaceOnce(text, archive, `npmArchive("${read.name}", "${read.file}")`, "pins.ts");

  return replaceOnce(
    replaceOnce(named, `"${read.part.SHA256}"`, `"${read.sha256}"`, "pins.ts"),
    `BYTES: ${sizeLiteral(read.part.BYTES)},`,
    `BYTES: ${sizeLiteral(read.bytes)},`,
    "pins.ts",
  );
}

function writeHostPin(text, read) {
  let next = replaceOnce(text, `"${read.pin.SHA256}"`, `"${read.sha256}"`, "pins.ts");
  next = replaceOnce(
    next,
    `BYTES: ${sizeLiteral(read.pin.BYTES)},`,
    `BYTES: ${sizeLiteral(read.bytes)},`,
    "pins.ts",
  );

  for (const [file, digest] of Object.entries(read.files)) {
    next = replaceOnce(next, `"${read.pin.FILES[file]}"`, `"${digest}"`, "pins.ts");
  }

  return read.parts.reduce(writePart, next);
}

function rewrite(file, edit) {
  writeFileSync(file, edit(readFileSync(file, "utf8")));
}

function versionEdits(tool, from, to, claude) {
  if (tool === "claude") {
    return {
      pins: [
        [`SDK_VERSION: "${from}"`, `SDK_VERSION: "${to}"`],
        [`  VERSION: "${pins.CLAUDE_CODE_PIN.VERSION}",`, `  VERSION: "${claude}",`],
        [`CLAUDE_CODE: "${from}"`, `CLAUDE_CODE: "${to}"`],
      ],
      image: [
        [
          `readonly CLAUDE_AGENT_SDK_VERSION=${from}\n`,
          `readonly CLAUDE_AGENT_SDK_VERSION=${to}\n`,
        ],
        [
          `readonly CLAUDE_CODE_VERSION=${pins.CLAUDE_CODE_PIN.VERSION}\n`,
          `readonly CLAUDE_CODE_VERSION=${claude}\n`,
        ],
      ],
    };
  }

  if (tool === "cursor") {
    return {
      pins: [
        [
          `export const CURSOR_SDK_PIN = {\n  VERSION: "${from}",`,
          `export const CURSOR_SDK_PIN = {\n  VERSION: "${to}",`,
        ],
        [`CURSOR_SDK: "${from}"`, `CURSOR_SDK: "${to}"`],
      ],
      image: [[`readonly CURSOR_SDK_VERSION=${from}\n`, `readonly CURSOR_SDK_VERSION=${to}\n`]],
    };
  }

  return {
    pins: [
      [`  VERSION: "${from}",`, `  VERSION: "${to}",`],
      [`CODEX: "${from}"`, `CODEX: "${to}"`],
    ],
    image: [[`readonly CODEX_VERSION=${from}\n`, `readonly CODEX_VERSION=${to}\n`]],
  };
}

async function claudeCodeVersion(version) {
  const manifest = await registryJson(`${SDK}/${version}`);

  if (!Predicate.isString(manifest.claudeCodeVersion)) {
    throw new Error(`${SDK}@${version} names no claudeCodeVersion`);
  }

  return manifest.claudeCodeVersion;
}

async function bump(tool, to) {
  const spec = TOOLS[tool];
  const from = spec.current();
  const claude = tool === "claude" ? await claudeCodeVersion(to) : undefined;
  say(`${spec.title}: ${from} -> ${to}${claude ? ` (claude ${claude})` : ""}`);
  const reads = [];

  for (const hostPin of spec.hostPins) reads.push(await readHostPin(hostPin, from, to));
  const edits = versionEdits(tool, from, to, claude);
  rewrite(PINS_FILE, (text) =>
    reads.reduce(
      writeHostPin,
      edits.pins.reduce((next, [old, now]) => replaceOnce(next, old, now, "pins.ts"), text),
    ),
  );

  rewrite(PROVISION_COMMON, (text) =>
    edits.image.reduce(
      (next, [old, now]) => replaceOnce(next, old, now, "provision-common.sh"),
      text,
    ),
  );

  run("pnpm", ["exec", "biome", "format", "--write", PINS_FILE]);

  const dependency = SDK_DEPENDENCY[tool];

  if (dependency !== undefined) {
    rewrite(PACKAGE_FILE, (text) =>
      replaceOnce(text, `"${dependency}": "${from}"`, `"${dependency}": "${to}"`, "package.json"),
    );
    run("pnpm", ["install", "--lockfile-only"]);
    run(path.join(repositoryRoot, "scripts", "bootstrap.sh"), []);
  } else {
    run("node", [path.join(packageRoot, "scripts", "generate-codex-protocol.mjs")]);
  }

  return { tool, from, to, ...(claude && { claude }) };
}

async function readAgyBuild(arch, { manifest: platform, folder }) {
  const answer = await fetch(`${pins.AGY_PIN.MANIFEST}/${platform}.json`);

  if (!answer.ok) throw new Error(`agy's ${platform} manifest answered ${answer.status}`);
  const { version, url, sha512 } = await answer.json();

  const named = url.startsWith(AGY_BUCKET)
    ? /^([^/]+)-(\d+)\/([^/]+)\/[^/]+\.tar\.gz$/u.exec(url.slice(AGY_BUCKET.length))
    : null;

  if (!stable(version) || named === null || named[1] !== version || named[3] !== folder) {
    throw new Error(
      `agy's ${platform} manifest names ${version} at ${url}, not a stable ${folder} build on Google's bucket`,
    );
  }

  const tarball = await fetch(url);

  if (!tarball.ok) throw new Error(`${url} answered ${tarball.status}`);
  const bytes = Buffer.from(await tarball.arrayBuffer());

  if (createHash("sha512").update(bytes).digest("hex") !== sha512) {
    throw new Error(`${url} is not the SHA-512 its manifest names`);
  }

  return { arch, version, build: named[2], url, sha512, size: bytes.length, bytes };
}

function agyAnswers(binary, home, env, requests) {
  return new Promise((resolve, reject) => {
    const agy = spawn(binary, ["acp", "--disable-telemetry"], {
      cwd: home,
      env: { PATH: process.env.PATH, HOME: home, AGY_CLI_DISABLE_AUTO_UPDATE: "1", ...env },
      stdio: ["pipe", "pipe", "ignore"],
    });

    const answers = [];
    let pending = "";
    const timer = setTimeout(() => agy.kill(), AGY_LOGIN_CHECK.WAIT_MS);

    const ask = () => {
      const next = requests[answers.length];

      if (next === undefined) return agy.kill();
      agy.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: answers.length + 1, ...next })}\n`);
    };

    agy.stdout.on("data", (chunk) => {
      pending += chunk;
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";

      for (const line of lines) {
        const message = JSON.parse(line);

        if (message.id === answers.length + 1 && message.method === undefined) {
          answers.push(message);
          ask();
        }
      }
    });
    agy.stdin.on("error", () => agy.kill());
    agy.on("error", reject);
    agy.on("exit", () => {
      clearTimeout(timer);
      resolve(answers);
    });
    ask();
  });
}

async function checkAgyLoginFiles(read) {
  const scratch = mkdtempSync(path.join(tmpdir(), "agy-login-check-"));

  try {
    const archive = path.join(scratch, "agy.tar.gz");
    const unpacked = path.join(scratch, "build");
    const home = path.join(scratch, "home");
    const state = path.join(home, pins.AGY_FOLDER.IN_HOME);
    const token = path.join(state, pins.AGY_PIN.LOGIN_FILES.TOKEN);
    const authState = path.join(state, pins.AGY_PIN.LOGIN_FILES.AUTH_STATE);
    const binary = path.join(unpacked, pins.AGY_PIN.MEMBER);

    const initialize = {
      method: "initialize",
      params: { protocolVersion: 1, clientCapabilities: {} },
    };

    writeFileSync(archive, read.bytes);
    mkdirSync(unpacked);
    mkdirSync(path.dirname(token), { recursive: true });
    run("tar", ["-xzf", archive, "-C", unpacked]);
    writeFileSync(token, JSON.stringify(AGY_LOGIN_CHECK.TOKEN));

    await agyAnswers(binary, home, { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" }, [
      initialize,
      { method: "session/new", params: { cwd: home, mcpServers: [] } },
    ]);
    const logs = path.join(state, "log");
    const logged = readdirSync(logs).map((name) => readFileSync(path.join(logs, name), "utf8"));

    if (!logged.some((text) => text.includes(AGY_LOGIN_CHECK.LOADED))) {
      throw new Error(
        `agy ${read.version}-${read.build} read no sign-in from ${pins.AGY_FOLDER.IN_HOME}/${pins.AGY_PIN.LOGIN_FILES.TOKEN}: find the file it reads and move AGY_PIN.LOGIN_FILES with this bump`,
      );
    }

    rmSync(authState, { force: true });
    await agyAnswers(binary, home, { GEMINI_API_KEY: "bump-check-key" }, [
      initialize,
      { method: "authenticate", params: { methodId: AGY_LOGIN_CHECK.API_KEY_METHOD } },
    ]);

    if (!existsSync(authState)) {
      throw new Error(
        `agy ${read.version}-${read.build} wrote no auth state at ${pins.AGY_FOLDER.IN_HOME}/${pins.AGY_PIN.LOGIN_FILES.AUTH_STATE}: find the file it writes and move AGY_PIN.LOGIN_FILES with this bump`,
      );
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function bumpAgy() {
  const from = pins.AGY_PIN.VERSION;
  const reads = [];

  for (const [arch, platform] of Object.entries(AGY_PLATFORMS)) {
    reads.push(await readAgyBuild(arch, platform));
  }

  const [{ version: to, build }] = reads;

  if (reads.some((read) => read.version !== to || read.build !== build)) {
    throw new Error(
      `agy's manifests name different releases: ${reads.map((read) => `${read.version}-${read.build}`).join(", ")}`,
    );
  }

  if (!newer(to, from) && !(to === from && build !== pins.AGY_PIN.BUILD)) {
    say(`agy: ${from} is current (${to} is the newest release)`);

    return undefined;
  }

  const runnable = reads.find((read) => process.platform === "linux" && read.arch === process.arch);

  if (runnable === undefined) {
    throw new Error(`run the agy bump on Linux, where its new build runs to check its login files`);
  }

  await checkAgyLoginFiles(runnable);
  say(`agy: ${from}-${pins.AGY_PIN.BUILD} -> ${to}-${build}`);
  rewrite(PINS_FILE, (text) =>
    reads.reduce(
      (next, read) => {
        const pinned = pins.AGY_PIN.BUILDS[read.arch];

        return [
          [pinned.ARCHIVE, read.url],
          [`BYTES: ${sizeLiteral(pinned.BYTES)},`, `BYTES: ${sizeLiteral(read.size)},`],
          [pinned.SHA512, read.sha512],
        ].reduce((edited, [old, now]) => replaceOnce(edited, old, now, "pins.ts"), next);
      },
      replaceOnce(
        replaceOnce(
          text,
          `VERSION: "${from}",\n  BUILD:`,
          `VERSION: "${to}",\n  BUILD:`,
          "pins.ts",
        ),
        `BUILD: "${pins.AGY_PIN.BUILD}"`,
        `BUILD: "${build}"`,
        "pins.ts",
      ),
    ),
  );
  run("pnpm", ["exec", "biome", "format", "--write", PINS_FILE]);

  return { tool: AGY, from, to };
}

async function bumpGrok() {
  const from = pins.GROK_PIN.VERSION;
  const to = await chooseRelease(GROK_PACKAGE);

  if (!newer(to, from)) {
    say(`grok: ${from} is current (${to} is the newest settled release)`);

    return undefined;
  }

  say(`grok: ${from} -> ${to}`);

  const reads = await Promise.all(
    GROK_BUILDS.map(async ([name, pinned]) => {
      const archive = pinned.ARCHIVE.replaceAll(from, to);
      const bytes = await fetchArchive(name, to, archive);

      return {
        pinned,
        archive,
        size: bytes.length,
        sha512: createHash("sha512").update(bytes).digest("hex"),
      };
    }),
  );

  rewrite(PINS_FILE, (text) =>
    reads.reduce(
      (next, { pinned, archive, size, sha512 }) =>
        [
          [pinned.ARCHIVE, archive],
          [`BYTES: ${sizeLiteral(pinned.BYTES)},`, `BYTES: ${sizeLiteral(size)},`],
          [pinned.SHA512, sha512],
        ].reduce((edited, [old, now]) => replaceOnce(edited, old, now, "pins.ts"), next),
      replaceOnce(
        text,
        `export const GROK_PIN = {\n  VERSION: "${from}",`,
        `export const GROK_PIN = {\n  VERSION: "${to}",`,
        "pins.ts",
      ),
    ),
  );
  run("pnpm", ["exec", "biome", "format", "--write", PINS_FILE]);

  return { tool: GROK, from, to };
}

const OWN_BUMPS = { [AGY]: bumpAgy, [GROK]: bumpGrok };

function requested(args) {
  const asked = args.length > 0 ? args : Object.keys(TOOLS);

  return asked.map((arg) => {
    const [tool, version] = arg.split("@");

    if (!(tool in TOOLS)) throw new Error(`no tool ${tool}: name ${Object.keys(TOOLS).join(", ")}`);

    if (version !== undefined && !stable(version))
      throw new Error(`${arg} names no stable release`);

    return { tool, version };
  });
}

async function main(args) {
  const others = args.filter((arg) => !(arg in OWN_BUMPS));
  const asked = args.length > 0 && others.length === 0 ? [] : requested(others);

  for (const [tool, bumpOwn] of Object.entries(OWN_BUMPS)) {
    if (!args.includes(tool)) continue;
    const bumped = await bumpOwn();

    if (bumped !== undefined) process.stdout.write(`${JSON.stringify(bumped)}\n`);
  }

  for (const { tool, version } of asked) {
    const spec = TOOLS[tool];
    const to = version ?? (await chooseRelease(spec.package));

    if (version === undefined && !newer(to, spec.current())) {
      say(`${spec.title}: ${spec.current()} is current (${to} is the newest settled release)`);
      continue;
    }

    process.stdout.write(`${JSON.stringify(await bump(tool, to))}\n`);
  }
}

await main(process.argv.slice(2));
