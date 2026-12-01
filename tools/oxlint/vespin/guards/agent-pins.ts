import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { loadModule, type RepositoryGuard, readJson, record, text } from "./guard.ts";

/**
 * agent-pins.ts -- the agents' images install what the code was written against.
 *
 * The runner bundles the Agent SDK `CLAUDE_CODE_PIN` names, and the image
 * checks for the `claude` that SDK carries; the Codex protocol types were
 * generated from the Codex `CODEX_PIN` installs; every host fetches its own
 * Claude Code and Codex of the same releases, each pin's address, size, and
 * digests read off its release, so one left behind by a bump is refused on
 * every host as it fetches; and the agents' image
 * (`apps/web/agent-image/Dockerfile`) installs the Agent SDK, Claude Code,
 * Codex, Cursor's SDK, and Playwright the pins name, its `ARG`s written out
 * beside them; and the Cursor SDK the runner types itself against, and the
 * one every Mac fetches, is the one `CURSOR_SDK_PIN` has the image install;
 * and each build of `agy` a sandbox fetches (`AGY_PIN`) is on Google's own
 * bucket, under the release and build pinned, since its size and digest
 * are read off that address and the install fetches it as it stands.
 * A pin moved on one side alone builds, typechecks, and fails only in a
 * hosted sandbox.
 */

const SDK = "@anthropic-ai/claude-agent-sdk";
const CURSOR_SDK = "@cursor/sdk";
const RUNNER = "packages/agent-runner";
const DOCKERFILE = "apps/web/agent-image/Dockerfile";

/** Where every `agy` build Google publishes stands, under its release and build id: the one place a pinned build may be fetched from. */
const AGY_BUCKET = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";

/** The archive Google publishes for each `agy` build `AGY_PIN.BUILDS` names, under its release and build id. */
const AGY_ARCHIVES: ReadonlyMap<string, string> = new Map([
  ["AGY_PIN.BUILDS.x64", "linux-x64/cli_linux_x64.tar.gz"],
  ["AGY_PIN.BUILDS.arm64", "linux-arm/cli_linux_arm64.tar.gz"],
]);

/** Each of the Dockerfile's `ARG`s that installs a pinned release, and the pin it is held to. */
const IMAGE_ARGS = {
  CLAUDE_AGENT_SDK_VERSION: "CLAUDE_CODE_PIN.SDK_VERSION",
  CLAUDE_CODE_VERSION: "CLAUDE_CODE_PIN.VERSION",
  CODEX_VERSION: "CODEX_PIN.VERSION",
  CURSOR_SDK_VERSION: "CURSOR_SDK_PIN.VERSION",
  PLAYWRIGHT_VERSION: "PLAYWRIGHT_PIN.VERSION",
} as const;

/** A host's own build of an agent CLI as the guard reads its pin: its name in `pins.ts`, its release, and its address. */
interface HostCliPin {
  readonly name: string;
  readonly version: string;
  readonly archive: string;
}

/** The versions each side states, as the guard reads them. */
export interface AgentPins {
  readonly runnerSdkDependency: string | undefined;
  readonly pinnedSdk: string;
  readonly pinnedClaude: string;
  readonly installedSdk: string;
  readonly installedSdkClaude: string;
  readonly codexProtocol: string;
  readonly pinnedCodex: string;
  readonly hostClaudePins: readonly HostCliPin[];
  readonly hostCodexPins: readonly HostCliPin[];
  /** The Cursor SDK a Mac fetches, and its platform package, each as the guard reads a host's pin. */
  readonly hostCursorPins: readonly HostCliPin[];
  /** The Cursor SDK the runner's `package.json` names, which it is typed against. */
  readonly runnerCursorSdkDependency: string | undefined;
  readonly pinnedCursorSdk: string;
  readonly pinnedPlaywright: string;
  /** The `agy` builds a sandbox fetches, each read as a host's pin, its version the release and build `AGY_PIN` names (`1.5.21-6662629461196800`). */
  readonly agyBuilds: readonly HostCliPin[];
  /** The Dockerfile's `ARG`s by name, as their defaults read. */
  readonly imageArgs: Readonly<Record<string, string>>;
}

/** Where the pins disagree, each as a line naming both sides. */
export function pinProblems(pins: AgentPins): readonly string[] {
  const problems: string[] = [];
  const differ = (what: string, left: string | undefined, right: string): void => {
    if (left !== right) problems.push(`${what}: ${left ?? "nothing"} against ${right}`);
  };
  differ(
    `${RUNNER}/package.json's ${SDK} against CLAUDE_CODE_PIN.SDK_VERSION`,
    pins.runnerSdkDependency,
    pins.pinnedSdk,
  );
  differ(
    `the installed ${SDK} against CLAUDE_CODE_PIN.SDK_VERSION`,
    pins.installedSdk,
    pins.pinnedSdk,
  );
  differ(
    `the installed ${SDK}'s claudeCodeVersion against CLAUDE_CODE_PIN.VERSION`,
    pins.installedSdkClaude,
    pins.pinnedClaude,
  );
  differ("CODEX_PROTOCOL_VERSION against CODEX_PIN.VERSION", pins.codexProtocol, pins.pinnedCodex);
  differ(
    `${RUNNER}/package.json's ${CURSOR_SDK} against CURSOR_SDK_PIN.VERSION`,
    pins.runnerCursorSdkDependency,
    pins.pinnedCursorSdk,
  );
  const hostPins = [
    { pins: pins.hostClaudePins, against: "CLAUDE_CODE_PIN.SDK_VERSION", pinned: pins.pinnedSdk },
    { pins: pins.hostCodexPins, against: "CODEX_PIN.VERSION", pinned: pins.pinnedCodex },
    { pins: pins.hostCursorPins, against: "CURSOR_SDK_PIN.VERSION", pinned: pins.pinnedCursorSdk },
  ];
  for (const { pins: each, against, pinned } of hostPins) {
    for (const pin of each) {
      differ(`${pin.name}.VERSION against ${against}`, pin.version, pinned);
      // Note that a pin's address is checked to name its release too, since its size and digests are read off that address.
      if (!pin.archive.includes(pin.version)) {
        problems.push(`${pin.name}.ARCHIVE names no ${pin.version}: ${pin.archive}`);
      }
    }
  }
  for (const build of pins.agyBuilds) {
    const file = AGY_ARCHIVES.get(build.name);

    // Note that each build is held to its own architecture's archive, since the install picks a build by the machine's.
    if (file === undefined || build.archive !== `${AGY_BUCKET}${build.version}/${file}`) {
      problems.push(
        `${build.name}.ARCHIVE is not Google's build of ${build.version}: ${build.archive}`,
      );
    }
  }
  const pinned: Record<keyof typeof IMAGE_ARGS, string> = {
    CLAUDE_AGENT_SDK_VERSION: pins.pinnedSdk,
    CLAUDE_CODE_VERSION: pins.pinnedClaude,
    CODEX_VERSION: pins.pinnedCodex,
    CURSOR_SDK_VERSION: pins.pinnedCursorSdk,
    PLAYWRIGHT_VERSION: pins.pinnedPlaywright,
  };
  for (const [arg, pin] of Object.entries(IMAGE_ARGS) as [keyof typeof IMAGE_ARGS, string][]) {
    differ(`${DOCKERFILE}'s ${arg} against ${pin}`, pins.imageArgs[arg], pinned[arg]);
  }
  return problems;
}

/** The Dockerfile's `ARG`s that carry a default, by name. */
function dockerfileArgs(root: string): Record<string, string> {
  const args: Record<string, string> = {};
  for (const [, name = "", value = ""] of readFileSync(
    path.join(root, DOCKERFILE),
    "utf8",
  ).matchAll(/^ARG ([A-Z_]+)=(\S+)$/gmu)) {
    args[name] = value;
  }
  return args;
}

/** A package's manifest as `workspace` resolves it. */
function installedManifest(root: string, workspace: string, name: string): Record<string, unknown> {
  const resolve = createRequire(path.join(root, workspace, "package.json")).resolve;
  // Note that the SDK exports no `package.json`, so its manifest is found beside its entry.
  const entry = resolve(name);
  const manifest = path.join(path.dirname(entry), "package.json");
  return record(JSON.parse(readFileSync(manifest, "utf8")), manifest);
}

/** The host builds a pin of `pins.ts` names, one for a Mac's pin and one per architecture for a Linux host's. */
function hostCliPins(pins: Record<string, unknown>, mac: string, linux: string): HostCliPin[] {
  const read = (name: string, value: unknown): HostCliPin => {
    const pin = record(value, name);
    return {
      name,
      version: text(pin.VERSION, `${name}.VERSION`),
      archive: text(pin.ARCHIVE, `${name}.ARCHIVE`),
    };
  };
  const builds = record(pins[linux], linux);
  return [
    read(mac, pins[mac]),
    ...Object.entries(builds).map(([arch, pin]) => read(`${linux}.${arch}`, pin)),
  ];
}

/** The Cursor SDK a Mac fetches, read as a host's pin: the SDK's own archive, and its platform package's, which npm keeps at the same release. */
function hostCursorPins(pins: Record<string, unknown>): HostCliPin[] {
  const name = "CURSOR_SDK_MAC_PIN";
  const pin = record(pins[name], name);
  const version = text(pin.VERSION, `${name}.VERSION`);
  const parts = Array.isArray(pin.PARTS) ? pin.PARTS : [];

  const platform = parts
    .map((part: unknown, index) => record(part, `${name}.PARTS[${index}]`))
    .filter((part) => text(part.INTO, `${name}.PARTS's INTO`).includes("@cursor/sdk-"));

  return [
    { name, version, archive: text(pin.ARCHIVE, `${name}.ARCHIVE`) },
    ...platform.map((part) => ({
      name: `${name}.PARTS's ${text(part.INTO, `${name}.PARTS's INTO`)}`,
      version,
      archive: text(part.ARCHIVE, `${name}.PARTS's ARCHIVE`),
    })),
  ];
}

/** Each `agy` build `AGY_PIN` names, its version the release and build its address must name. */
function agyBuilds(pins: Record<string, unknown>): HostCliPin[] {
  const pin = record(pins.AGY_PIN, "AGY_PIN");
  const version = `${text(pin.VERSION, "AGY_PIN.VERSION")}-${text(pin.BUILD, "AGY_PIN.BUILD")}`;

  return Object.entries(record(pin.BUILDS, "AGY_PIN.BUILDS")).map(([arch, build]) => {
    const name = `AGY_PIN.BUILDS.${arch}`;

    return { name, version, archive: text(record(build, name).ARCHIVE, `${name}.ARCHIVE`) };
  });
}

async function readPins(root: string): Promise<AgentPins> {
  const pins = await loadModule(root, `${RUNNER}/src/pins.ts`);
  const claude = record(pins.CLAUDE_CODE_PIN, "CLAUDE_CODE_PIN");
  const codex = record(pins.CODEX_PIN, "CODEX_PIN");
  const playwright = record(pins.PLAYWRIGHT_PIN, "PLAYWRIGHT_PIN");
  const cursor = record(pins.CURSOR_SDK_PIN, "CURSOR_SDK_PIN");
  const generated = await loadModule(root, `${RUNNER}/src/codex-protocol/generated-from.ts`);
  const manifest = readJson(root, `${RUNNER}/package.json`);
  const runner = record(manifest.dependencies, "dependencies");
  const runnerDev = record(manifest.devDependencies, "devDependencies");
  const cursorDependency = runnerDev[CURSOR_SDK];
  const sdk = installedManifest(root, RUNNER, SDK);
  const dependency = runner[SDK];
  return {
    runnerSdkDependency: typeof dependency === "string" ? dependency : undefined,
    pinnedSdk: text(claude.SDK_VERSION, "CLAUDE_CODE_PIN.SDK_VERSION"),
    pinnedClaude: text(claude.VERSION, "CLAUDE_CODE_PIN.VERSION"),
    installedSdk: text(sdk.version, `${SDK}'s version`),
    installedSdkClaude: text(sdk.claudeCodeVersion, `${SDK}'s claudeCodeVersion`),
    codexProtocol: text(generated.CODEX_PROTOCOL_VERSION, "CODEX_PROTOCOL_VERSION"),
    pinnedCodex: text(codex.VERSION, "CODEX_PIN.VERSION"),
    hostClaudePins: hostCliPins(pins, "CLAUDE_CODE_MAC_PIN", "CLAUDE_CODE_LINUX_PINS"),
    hostCodexPins: hostCliPins(pins, "CODEX_MAC_PIN", "CODEX_LINUX_PINS"),
    hostCursorPins: hostCursorPins(pins),
    runnerCursorSdkDependency: typeof cursorDependency === "string" ? cursorDependency : undefined,
    pinnedCursorSdk: text(cursor.VERSION, "CURSOR_SDK_PIN.VERSION"),
    pinnedPlaywright: text(playwright.VERSION, "PLAYWRIGHT_PIN.VERSION"),
    agyBuilds: agyBuilds(pins),
    imageArgs: dockerfileArgs(root),
  };
}

export const agentPinsGuard: RepositoryGuard = {
  holds:
    "the agents' pins agree with what is installed: move the pin and what it names in the same change",
  problems: async (root) => pinProblems(await readPins(root)),
};
