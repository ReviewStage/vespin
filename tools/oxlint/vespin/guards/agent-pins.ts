import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { loadModule, type RepositoryGuard, readJson, record, text } from "./guard.ts";

const SDK = "@anthropic-ai/claude-agent-sdk";
const CURSOR_SDK = "@cursor/sdk";
const RUNNER = "packages/agent-runner";
const HOST_DOCKERFILE = "apps/web/agent-image/host.Dockerfile";
const PROVISION_COMMON = "apps/web/agent-image/provision-common.sh";
const HOST_IMAGE_PIN = "apps/web/agent-image/host-image.json";
const HOST_IMAGE_DIGEST = /^ghcr\.io\/[a-z0-9-]+\/agent-image@sha256:[0-9a-f]{64}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;

const AGY_BUCKET = "https://storage.googleapis.com/antigravity-public/antigravity-cli/";

const AGY_ARCHIVES: ReadonlyMap<string, string> = new Map([
  ["AGY_PIN.BUILDS.x64", "linux-x64/cli_linux_x64.tar.gz"],
  ["AGY_PIN.BUILDS.arm64", "linux-arm/cli_linux_arm64.tar.gz"],
]);

const GROK_PACKAGES: ReadonlyMap<string, string> = new Map([
  ["GROK_PIN.BUILDS.x64", "grok-linux-x64"],
  ["GROK_PIN.BUILDS.arm64", "grok-linux-arm64"],
  ["GROK_PIN.MAC_BUILDS.arm64", "grok-darwin-arm64"],
  ["GROK_PIN.MAC_BUILDS.x64", "grok-darwin-x64"],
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
  readonly grokBuilds: readonly HostCliPin[];
  readonly agyUsageReadAt: string;
  readonly provisionPins: Readonly<Record<string, string>>;
  readonly hostNodeDownloads: readonly NodeDownload[];
  readonly hostDockerfile: string;
  readonly pinnedHostImage: string;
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
  for (const build of pins.grokBuilds) {
    const name = GROK_PACKAGES.get(build.name);

    if (
      name === undefined ||
      build.archive !==
        `https://registry.npmjs.org/@xai-official/${name}/-/${name}-${build.version}.tgz`
    ) {
      problems.push(
        `${build.name}.ARCHIVE is not npm's build of ${build.version}: ${build.archive}`,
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
    differ(`${PROVISION_COMMON}'s ${arg} against ${pin}`, pins.provisionPins[arg], pinned[arg]);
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
  if (!HOST_IMAGE_DIGEST.test(pins.pinnedHostImage)) {
    problems.push(
      `${HOST_IMAGE_PIN}'s image is not a pinned ghcr.io agent-image digest: ${pins.pinnedHostImage}`,
    );
  }
  if (!SHA256_HEX.test(pins.pinnedHostImageSources)) {
    problems.push(
      `${HOST_IMAGE_PIN}'s sources is not a sha256 hex digest: ${pins.pinnedHostImageSources}`,
    );
  }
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

function grokBuilds(pins: Record<string, unknown>): HostCliPin[] {
  const pin = record(pins.GROK_PIN, "GROK_PIN");
  const version = text(pin.VERSION, "GROK_PIN.VERSION");

  return ["BUILDS", "MAC_BUILDS"].flatMap((group) =>
    Object.entries(record(pin[group], `GROK_PIN.${group}`)).map(([arch, build]) => {
      const name = `GROK_PIN.${group}.${arch}`;

      return { name, version, archive: text(record(build, name).ARCHIVE, `${name}.ARCHIVE`) };
    }),
  );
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
  const hostImagePin = readJson(root, HOST_IMAGE_PIN);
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
    grokBuilds: grokBuilds(pins),
    pinnedAgy: text(agy.VERSION, "AGY_PIN.VERSION"),
    agyUsageReadAt: text(agy.USAGE_READ_AT, "AGY_PIN.USAGE_READ_AT"),
    provisionPins: assignedValues(root, PROVISION_COMMON, /^readonly ([A-Z_]+)=(\S+)$/gmu),
    hostNodeDownloads: nodeDownloads(pins),
    hostDockerfile: readFileSync(path.join(root, HOST_DOCKERFILE), "utf8"),
    pinnedHostImage: text(hostImagePin.image, `${HOST_IMAGE_PIN}'s image`),
    pinnedHostImageSources: text(hostImagePin.sources, `${HOST_IMAGE_PIN}'s sources`),
  };
}

export const agentPinsGuard: RepositoryGuard = {
  holds:
    "the agents' pins agree with what is installed: move the pin and what it names in the same change",
  problems: async (root) => pinProblems(await readPins(root)),
};
