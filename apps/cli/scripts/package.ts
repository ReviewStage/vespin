import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type AgentToolPin, NODE_LINUX_PINS, NODE_MAC_PIN } from "@repo/agent-runner/pins";
import { keepPinned, packedRelease, sha256 } from "@repo/agent-runner/release-packaging";
import { cliTarballName } from "@repo/features/cli-release";
import { HOST_TARGET, type HostTarget } from "@repo/features/host-release";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { Metafile } from "esbuild";

const APP = join(import.meta.dirname, "..");
const REPOSITORY = join(APP, "..", "..");
const DIST = join(APP, "dist");
const NPM = join(DIST, "npm");
const RELEASE = join(DIST, "release");

const NPM_NAME = "vespin";

const NODE_ENGINE = ">=24.5.0";

const ROOT_FOLDER = "vespin";

const TARGET_NODE: Readonly<Record<HostTarget, AgentToolPin>> = {
  [HOST_TARGET.LINUX_X64]: NODE_LINUX_PINS.x64,
  [HOST_TARGET.LINUX_ARM64]: NODE_LINUX_PINS.arm64,
  [HOST_TARGET.DARWIN_ARM64]: NODE_MAC_PIN,
};

const LICENSE_FILE = /^(licen[cs]e|copying)([-.][a-z0-9]+)*$/iu;

const NOTICES = {
  LICENSE: join(REPOSITORY, "LICENSE"),
  NOTICE: join(REPOSITORY, "NOTICE"),
} as const;

function version(): string {
  // SAFETY: this is the workspace's own package.json, which carries the version the release is tagged with.
  const manifest = JSON.parse(readFileSync(join(APP, "package.json"), "utf8")) as {
    version: string;
  };

  return manifest.version;
}

function shippedBundle(): string {
  return `#!/usr/bin/env node\n${readFileSync(join(DIST, "vespin.mjs"), "utf8")}`;
}

function thirdPartyNotices(): string {
  // SAFETY: esbuild writes its metafile in its own `Metafile` shape.
  const meta = JSON.parse(readFileSync(join(DIST, "meta.json"), "utf8")) as Metafile;

  const folders = new Map<string, string>();

  for (const input of Object.keys(meta.inputs)) {
    const at = input.lastIndexOf("node_modules/");

    if (at < 0) continue;
    const parts = input.slice(at + "node_modules/".length).split("/");
    const name = parts[0]?.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];

    if (name === undefined) continue;
    folders.set(name, join(APP, input.slice(0, at), "node_modules", name));
  }

  const sections = [...folders.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, folder]) => {
      // SAFETY: an installed package's package.json carries its version, and its license where it names one.
      const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
        version: string;
        license?: string;
      };

      const file = readdirSync(folder).find((each) => LICENSE_FILE.test(each));

      const words =
        file === undefined ? "" : `\n\n${readFileSync(join(folder, file), "utf8").trim()}`;

      const heading = `${name} ${manifest.version} (${manifest.license ?? "see its package"})`;

      return `${heading}\n${"-".repeat(heading.length)}${words}\n`;
    });

  return [
    "Third-party notices",
    "===================",
    "",
    "The vespin bundle includes the following third-party packages.",
    "",
    ...sections,
  ].join("\n");
}

function npmManifest(release: string): string {
  const manifest = {
    name: NPM_NAME,
    version: release,
    description: `${PRODUCT_NAME} from your terminal: tasks, their descriptions, and coding agents, for people and scripts`,
    license: "Apache-2.0",
    homepage: "https://vespin.dev",
    repository: {
      type: "git",
      url: "git+https://github.com/ReviewStage/vespin.git",
      directory: "apps/cli",
    },
    bugs: "https://github.com/ReviewStage/vespin/issues",
    type: "module",
    bin: { vespin: "vespin.mjs" },
    engines: { node: NODE_ENGINE },
    files: ["vespin.mjs", "README.md", "skills", "LICENSE", "NOTICE", "THIRD_PARTY_NOTICES"],
    keywords: ["vespin", "cli", "coding-agents"],
  };

  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function writeNotices(folder: string, notices: string): void {
  for (const [name, from] of Object.entries(NOTICES)) copyFileSync(from, join(folder, name));
  writeFileSync(join(folder, "THIRD_PARTY_NOTICES"), notices);
}

function stageNpm(release: string, bundle: string, notices: string): void {
  rmSync(NPM, { recursive: true, force: true });
  mkdirSync(NPM, { recursive: true });
  writeFileSync(join(NPM, "package.json"), npmManifest(release));
  writeFileSync(join(NPM, "vespin.mjs"), bundle, { mode: 0o755 });
  copyFileSync(join(APP, "README.md"), join(NPM, "README.md"));
  cpSync(join(APP, "skills"), join(NPM, "skills"), { recursive: true });
  writeNotices(NPM, notices);
  process.stdout.write(`${NPM_NAME}@${release} staged in ${NPM}\n`);
}

async function packageTarball(
  release: string,
  target: HostTarget,
  bundle: string,
  notices: string,
): Promise<void> {
  const staging = join(RELEASE, target);
  const root = join(staging, ROOT_FOLDER);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  mkdirSync(join(root, "lib"), { recursive: true });
  copyFileSync(join(APP, "scripts", "vespin.sh"), join(root, "bin", "vespin"));
  chmodSync(join(root, "bin", "vespin"), 0o755);
  writeFileSync(join(root, "lib", "vespin.mjs"), bundle, { mode: 0o644 });
  writeNotices(root, notices);
  const scratch = join(staging, ".scratch");
  mkdirSync(scratch);
  await keepPinned(TARGET_NODE[target], join(root, "node"), scratch);
  rmSync(scratch, { recursive: true, force: true });

  const name = cliTarballName(release, target);
  const tarball = join(RELEASE, name);
  packedRelease(staging, tarball, ROOT_FOLDER);
  rmSync(staging, { recursive: true, force: true });
  const digest = sha256(readFileSync(tarball));
  writeFileSync(`${tarball}.sha256`, `${digest}  ${name}\n`);
  process.stdout.write(`${name} ${digest}\n`);
}

async function main(): Promise<void> {
  const release = version();
  const bundle = shippedBundle();
  const notices = thirdPartyNotices();
  stageNpm(release, bundle, notices);
  rmSync(RELEASE, { recursive: true, force: true });
  mkdirSync(RELEASE, { recursive: true });

  for (const target of Object.values(HOST_TARGET)) {
    await packageTarball(release, target, bundle, notices);
  }
}

await main();
