import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { loadModule, type RepositoryGuard, readJson, record, text } from "./guard.ts";

const SDK = "@anthropic-ai/claude-agent-sdk";
const CURSOR_SDK = "@cursor/sdk";
const RUNNER = "packages/agent-runner";
const HOST_DOCKERFILE = "apps/web/agent-image/host.Dockerfile";
const PROVISION = "apps/web/agent-image/provision.sh";
const CLOUD_PROVISION = "apps/web/agent-image/cloud-provision.sh";
const HOST_IMAGE_PIN = "apps/web/agent-image/host-image.json";
const HOST_IMAGE_SOURCES = [HOST_DOCKERFILE, PROVISION, "apps/web/agent-image/tmux.conf"];

const AGY_BUCKET = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";

const AGY_ARCHIVES: ReadonlyMap<string, string> = new Map([
  ["AGY_PIN.BUILDS.x64", "linux-x64/cli_linux_x64.tar.gz"],
  ["AGY_PIN.BUILDS.arm64", "linux-arm/cli_linux_arm64.tar.gz"],
]);

const IMAGE_ARGS = {
  CLAUDE_AGENT_SDK_VERSION: "CLAUDE_CODE_PIN.SDK_VERSION",
  CLAUDE_CODE_VERSION: "CLAUDE_CODE_PIN.VERSION",
  CODEX_VERSION: "CODEX_PIN.VERSION",
  CURSOR_SDK_VERSION: "CURSOR_SDK_PIN.VERSION",
  PLAYWRIGHT_VERSION: "PLAYWRIGHT_PIN.VERSION",
} as const;

interface NodeDownload {
  readonly name: string;
  readonly archive: string;
  readonly sha256: string;
}

interface HostCliPin {
  readonly name: string;
  readonly version: string;
  readonly archive: string;
}

interface AgentPins {
  readonly runnerSdkDependency: string | undefined;
  readonly pinnedSdk: string;
  readonly pinnedClaude: string;
  readonly installedSdk: string;
  readonly installedSdkClaude: string;
  readonly codexProtocol: string;
  readonly pinnedCodex: string;
  readonly hostClaudePins: readonly HostCliPin[];
  readonly hostCodexPins: readonly HostCliPin[];
  readonly hostCursorPins: readonly HostCliPin[];
  readonly runnerCursorSdkDependency: string | undefined;
  readonly pinnedCursorSdk: string;
  readonly pinnedPlaywright: string;
  readonly agyBuilds: readonly HostCliPin[];
  readonly pinnedAgy: string;
  readonly agyUsageReadAt: string;
  readonly cloudProvisionPins: Readonly<Record<string, string>>;
  readonly provisionPins: Readonly<Record<string, string>>;
  readonly hostNodeDownloads: readonly NodeDownload[];
  readonly hostDockerfile: string;
  readonly hostImageSources: string;
  readonly pinnedHostImageSources: string;
}

function pinProblems(pins: AgentPins): readonly string[] {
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
      if (!pin.archive.includes(pin.version)) {
        problems.push(`${pin.name}.ARCHIVE names no ${pin.version}: ${pin.archive}`);
      }
    }
  }
  differ(
    "AGY_PIN.USAGE_READ_AT against AGY_PIN.VERSION: check `agy usage --json`'s shape (printmode.quotaJSON) against agy-usage.ts at the new pin, then move it",
    pins.agyUsageReadAt,
    pins.pinnedAgy,
  );
  for (const build of pins.agyBuilds) {
    const file = AGY_ARCHIVES.get(build.name);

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
    differ(`${CLOUD_PROVISION}'s ${arg} against ${pin}`, pins.cloudProvisionPins[arg], pinned[arg]);
    differ(`${PROVISION}'s ${arg} against ${pin}`, pins.provisionPins[arg], pinned[arg]);
  }
  for (const node of pins.hostNodeDownloads) {
    if (
      !pins.hostDockerfile.includes(`ADD --checksum=sha256:${node.sha256} \\\n    ${node.archive} `)
    ) {
      problems.push(
        `${HOST_DOCKERFILE} downloads no ${node.name}: ${node.archive} at ${node.sha256}`,
      );
    }
  }
  differ(
    `${HOST_IMAGE_PIN}'s sources against the host image's sources: dispatch CI on main, whose Publish the host agent image job prints the pin`,
    pins.pinnedHostImageSources,
    pins.hostImageSources,
  );
  return problems;
}

function assignedValues(root: string, file: string, assignment: RegExp): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [, name = "", value = ""] of readFileSync(path.join(root, file), "utf8").matchAll(
    assignment,
  )) {
    values[name] = value;
  }
  return values;
}

function hostImageSources(root: string): string {
  const digest = createHash("sha256");
  for (const file of HOST_IMAGE_SOURCES) digest.update(readFileSync(path.join(root, file)));
  return digest.digest("hex");
}

function nodeDownloads(pins: Record<string, unknown>): NodeDownload[] {
  return Object.entries(record(pins.NODE_LINUX_PINS, "NODE_LINUX_PINS")).map(([arch, value]) => {
    const name = `NODE_LINUX_PINS.${arch}`;
    const pin = record(value, name);

    return {
      name,
      archive: text(pin.ARCHIVE, `${name}.ARCHIVE`),
      sha256: text(pin.SHA256, `${name}.SHA256`),
    };
  });
}

function installedManifest(root: string, workspace: string, name: string): Record<string, unknown> {
  const resolve = createRequire(path.join(root, workspace, "package.json")).resolve;
  const entry = resolve(name);
  const manifest = path.join(path.dirname(entry), "package.json");
  return record(JSON.parse(readFileSync(manifest, "utf8")), manifest);
}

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
  const agy = record(pins.AGY_PIN, "AGY_PIN");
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
    pinnedAgy: text(agy.VERSION, "AGY_PIN.VERSION"),
    agyUsageReadAt: text(agy.USAGE_READ_AT, "AGY_PIN.USAGE_READ_AT"),
    cloudProvisionPins: assignedValues(root, CLOUD_PROVISION, /^readonly ([A-Z_]+)=(\S+)$/gmu),
    provisionPins: assignedValues(root, PROVISION, /^readonly ([A-Z_]+)=(\S+)$/gmu),
    hostNodeDownloads: nodeDownloads(pins),
    hostDockerfile: readFileSync(path.join(root, HOST_DOCKERFILE), "utf8"),
    hostImageSources: hostImageSources(root),
    pinnedHostImageSources: text(
      readJson(root, HOST_IMAGE_PIN).sources,
      `${HOST_IMAGE_PIN}'s sources`,
    ),
  };
}

export const agentPinsGuard: RepositoryGuard = {
  holds:
    "the agents' pins agree with what is installed: move the pin and what it names in the same change",
  problems: async (root) => pinProblems(await readPins(root)),
};
