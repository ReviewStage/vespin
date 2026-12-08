export const AGENT_USER = "agent";

export const AGENT_HOME_FOLDERS: readonly string[] = [`/home/${AGENT_USER}/.codex`];

export const SHARED_FILES_DIRECTORY = "/tmp/shared";

const PLAYWRIGHT_CORE = "/usr/local/lib/node_modules/playwright/node_modules/playwright-core";

export const PLAYWRIGHT_PIN = {
  VERSION: "1.64.1",
  PREFIX: "/usr/local",
  CORE: PLAYWRIGHT_CORE,
  BROWSERS: `${PLAYWRIGHT_CORE}/.local-browsers`,
} as const;

export const SANDBOX_BROWSER_PIN = {
  DEVTOOLS_PORT: 9333,
  XVFB: "Xvfb",
  DISPLAY: 77,
} as const;

export const SANDBOX_TOOL_ENV = {
  NODE_PATH: `${PLAYWRIGHT_PIN.PREFIX}/lib/node_modules`,
} as const;

export const SANDBOX_TOOLS_DIRECTORY = "/opt/agent";

export const SANDBOX_TOOLS_DIRECTORY_BEFORE_RENAME = "/opt/luke";

export const RUNNER_DIRECTORY = `${SANDBOX_TOOLS_DIRECTORY}/agent-runner`;

export const LINUX_ARCH = {
  X64: "x64",
  ARM64: "arm64",
} as const;

export type LinuxArch = (typeof LINUX_ARCH)[keyof typeof LINUX_ARCH];

export const DEBIAN_ARCH = {
  [LINUX_ARCH.X64]: "amd64",
  [LINUX_ARCH.ARM64]: "arm64",
} as const;

export const RUNNER_UNIT = {
  BUNDLE: "agent-runner.mjs",
  PROFILER: {
    [LINUX_ARCH.X64]: "sentry_cpu_profiler-linux-x64-glibc-137.node",
    [LINUX_ARCH.ARM64]: "sentry_cpu_profiler-linux-arm64-glibc-137.node",
  },
} as const;

export const runnerUnitFiles = (arch: LinuxArch): readonly string[] => [
  RUNNER_UNIT.BUNDLE,
  RUNNER_UNIT.PROFILER[arch],
];

export const CLAUDE_CODE_PIN = {
  SDK_VERSION: "0.3.337",
  VERSION: "2.1.337",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/claude-agent-sdk`,
  BINARY: {
    [LINUX_ARCH.X64]: "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
    [LINUX_ARCH.ARM64]: "node_modules/@anthropic-ai/claude-agent-sdk-linux-arm64/claude",
  },
  LINK: "/usr/local/bin/claude",
} as const;

export const CLAUDE_EXECUTABLE = {
  [LINUX_ARCH.X64]: `${CLAUDE_CODE_PIN.DIRECTORY}/${CLAUDE_CODE_PIN.BINARY.x64}`,
  [LINUX_ARCH.ARM64]: `${CLAUDE_CODE_PIN.DIRECTORY}/${CLAUDE_CODE_PIN.BINARY.arm64}`,
} as const;

export const CODEX_PIN = {
  VERSION: "0.174.0",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/codex`,
  LINK: "/usr/local/bin/codex",
  HOME: `/home/${AGENT_USER}/.codex`,
} as const;

export const CURSOR_SDK_PIN = {
  VERSION: "1.5.5",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/cursor-sdk`,
  ENTRY: "node_modules/@cursor/sdk/dist/esm/index.js",
} as const;

export const CURSOR_SDK_ENTRY = `${CURSOR_SDK_PIN.DIRECTORY}/${CURSOR_SDK_PIN.ENTRY}`;

export interface AgyBuild {
  readonly ARCHIVE: string;
  readonly BYTES: number;
  readonly SHA512: string;
}

export const AGY_PIN = {
  VERSION: "1.5.25",
  BUILD: "4542227695927296",
  MANIFEST: "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests",
  MEMBER: "antigravity",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/agy`,
  BINARY: "agy",
  LINK: "/usr/local/bin/agy",
  LOGIN_FILES: {
    TOKEN: "antigravity-oauth-token",
    AUTH_STATE: "cache/acp-auth-state.json",
  },
  BUILDS: {
    x64: {
      ARCHIVE:
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.25-4542227695927296/linux-x64/cli_linux_x64.tar.gz",
      BYTES: 108_905_425,
      SHA512:
        "b14aeb6be86ba4111ed327e18c6b7b624bb17d34dbf9d72b9e3abb77af7caf1108a45fe6f480764f1e95adeb684bc4112642bc0ce4d5a7637a6eef74edf85e0a",
    },
    arm64: {
      ARCHIVE:
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.25-4542227695927296/linux-arm/cli_linux_arm64.tar.gz",
      BYTES: 99_467_579,
      SHA512:
        "dc0b974affde9623b159eec34d72fd48f0d220538a7fa60c68ff78615e65b732a3e02069f0c46c3c7d25493a19f9a6da6fe60dd71d35dc3eb1dc5718b747d446",
    },
  } satisfies Record<string, AgyBuild>,
} as const;

export const AGY_FOLDER = {
  IN_HOME: ".gemini/antigravity-cli",
  SESSIONS: ["conversations", "brain"],
} as const;

export interface AgentToolPin {
  readonly NAME: string;
  readonly VERSION: string;
  readonly ARCHIVE: string;
  readonly SHA256: string;
  readonly BYTES: number;
  readonly ROOT: string;
  readonly MEMBERS: readonly string[];
  readonly BINARY: string;
  readonly TEAM?: string;
  readonly FILES?: Readonly<Record<string, string>>;
  readonly SIGNED?: readonly string[];
  readonly PARTS?: readonly AgentToolPart[];
}

export interface AgentToolPart {
  readonly ARCHIVE: string;
  readonly SHA256: string;
  readonly BYTES: number;
  readonly ROOT: string;
  readonly INTO: string;
}

export interface LinuxToolPins {
  readonly x64: AgentToolPin;
  readonly arm64: AgentToolPin;
}

const NODE_VERSION = "24.22.1";

export const NODE_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "node",
    VERSION: NODE_VERSION,
    ARCHIVE: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.gz`,
    SHA256: "eb6728e77c576a35162c122c45ccadf224d89ff00abc8dae46cc2897c6002d7c",
    BYTES: 58_290_700,
    ROOT: `node-v${NODE_VERSION}-linux-x64`,
    MEMBERS: ["bin/node"],
    BINARY: "bin/node",
  },
  arm64: {
    NAME: "node",
    VERSION: NODE_VERSION,
    ARCHIVE: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-arm64.tar.gz`,
    SHA256: "33c37be234ba8bee041961047b19160f4d7d0f164e8e246f78bdd10feff148b3",
    BYTES: 58_021_129,
    ROOT: `node-v${NODE_VERSION}-linux-arm64`,
    MEMBERS: ["bin/node"],
    BINARY: "bin/node",
  },
};

export const NODE_MAC_PIN: AgentToolPin = {
  NAME: "node",
  VERSION: NODE_VERSION,
  ARCHIVE: `https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-darwin-arm64.tar.gz`,
  SHA256: "89c682593d76cd44233fa53b1563264e7de9cbb189cad169135c5b4fadfbc0a7",
  BYTES: 53_062_778,
  ROOT: `node-v${NODE_VERSION}-darwin-arm64`,
  MEMBERS: ["bin/node"],
  BINARY: "bin/node",
};

export const SMOLVM_VERSION = "1.40.5";

const SMOLVM_RELEASE = `https://github.com/smol-machines/smolvm/releases/download/v${SMOLVM_VERSION}`;

const SMOLVM_MEMBERS = [
  "smolvm-bin",
  "lib",
  "agent-rootfs",
  "storage-template.ext4.zst",
  "overlay-template.ext4.zst",
] as const;

export const SMOLVM_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "smolvm",
    VERSION: SMOLVM_VERSION,
    ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-linux-x86_64.tar.gz`,
    SHA256: "0e6270efcf0650bc6ead73e1e7ec745a0d2d1b53e58c957a1373654b96b6fa15",
    BYTES: 59_438_332,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-x86_64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
  arm64: {
    NAME: "smolvm",
    VERSION: SMOLVM_VERSION,
    ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-linux-arm64.tar.gz`,
    SHA256: "e6ad6ac3a6bea9ffa879082ce91531f39e4c11e2551f6fc5a15be388655a46be",
    BYTES: 56_793_733,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-arm64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
};

export const SMOLVM_MAC_PIN: AgentToolPin = {
  NAME: "smolvm",
  VERSION: SMOLVM_VERSION,
  ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-darwin-arm64.tar.gz`,
  SHA256: "ca469fcffefb8d24f63e15d0d996b49c5ad641c92d3d2c8c4228fae8d964f36a",
  BYTES: 47_946_254,
  ROOT: `smolvm-${SMOLVM_VERSION}-darwin-arm64`,
  MEMBERS: [...SMOLVM_MEMBERS, "overlay-default.ext4.zst"],
  BINARY: "smolvm-bin",
};

const HOST_CLI_VERSION = {
  CLAUDE_CODE: "0.3.337",
  CODEX: "0.174.0",
  CURSOR_SDK: "1.5.5",
  GH: "2.103.3",
} as const;

export const CLAUDE_CODE_MAC_PIN: AgentToolPin = {
  NAME: "claude",
  VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
  ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/-/claude-agent-sdk-darwin-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
  SHA256: "d85cd6c114191a9655018e6a8bbfd5a0e086a7b86029a676e73622c30dcfe8d8",
  BYTES: 186_567_869,
  ROOT: "package",
  MEMBERS: ["claude"],
  BINARY: "claude",
  TEAM: "Q6L2SF6YDW",
  FILES: { claude: "75b51a9f6ec341865954479a8ea2096e4831222816712b51bb32ace1ee45657f" },
};

export const CODEX_MAC_PIN: AgentToolPin = {
  NAME: "codex",
  VERSION: HOST_CLI_VERSION.CODEX,
  ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-darwin-arm64.tgz`,
  SHA256: "e5a1b67b210b12e19e9c4b2e6d4718900bf11c2807e893f50e18c7fec930c543",
  BYTES: 138_086_783,
  ROOT: "package/vendor/aarch64-apple-darwin",
  MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
  BINARY: "bin/codex",
  TEAM: "2DC432GLL2",
  FILES: {
    "bin/codex": "5a636cfee64f3f39399a37ba9808fdeb737c6d90c5534dfa90deab7b8b9126c7",
    "bin/codex-code-mode-host": "24a9270b23b65f641f97a07ff2c33eee455b9a3be4e5891a716f04414129c3e2",
    "codex-path/rg": "ec2f4783fe6e36050a8b466c997ebb2046ee2a8555c25c18a08cbdde1362df68",
  },
};

const npmArchive = (name: string, file: string): string =>
  `https://registry.npmjs.org/${name}/-/${file}`;

export const CURSOR_SDK_MAC_PIN: AgentToolPin = {
  NAME: "cursor-sdk",
  VERSION: HOST_CLI_VERSION.CURSOR_SDK,
  ARCHIVE: npmArchive("@cursor/sdk", `sdk-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`),
  SHA256: "a9d041aef6fd154c2ec1f9c58334767db323823838c6f881db28b8c8db302b95",
  BYTES: 5_398_578,
  ROOT: "package",
  MEMBERS: ["package.json", "dist"],
  BINARY: "dist/esm/index.js",
  TEAM: "DCNK4UB866",
  SIGNED: [
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox",
  ],
  FILES: {
    "dist/esm/index.js": "de20b3b418c56aa4d06fb5e0d4f2c1972091f726957fb7752cd228911a6e5436",
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg":
      "6eb125934d6b0803376f6cc1a107710f55fc2a4ad63f44b27d1761b4e98e8f00",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox":
      "bd30d20f385a180664ea14b343285381f533deed008f05994726d9298981a563",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter/binding.node":
      "567da2f4213b211b832d2c1c78e179111933e8da28342ad1754129f79ec72386",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter-bash/binding.node":
      "37f335d4a173b7c997c88ba21a7eea3ca55ea06b2e5b3126d3a3669ca717672c",
  },
  PARTS: [
    {
      ARCHIVE: npmArchive(
        "@cursor/sdk-darwin-arm64",
        `sdk-darwin-arm64-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`,
      ),
      SHA256: "30ddcf4c3819ef569fff0fcf923901bf32c80f18647c5ef3c05bc8e3b72e8201",
      BYTES: 3_524_327,
      ROOT: "package",
      INTO: "node_modules/@cursor/sdk-darwin-arm64",
    },
    {
      ARCHIVE: npmArchive("@statsig/js-client", "js-client-3.31.0.tgz"),
      SHA256: "21d69db8b144ea65fd283aaac108398046a32885e10b65358e66aac290e42ec7",
      BYTES: 231_613,
      ROOT: "package",
      INTO: "node_modules/@statsig/js-client",
    },
    {
      ARCHIVE: npmArchive("@statsig/client-core", "client-core-3.31.0.tgz"),
      SHA256: "7b598abbc7b16ab5f519da5b2747fa503e888b83c2d04a4eb2ae3efae7adba76",
      BYTES: 41_491,
      ROOT: "package",
      INTO: "node_modules/@statsig/client-core",
    },
    {
      ARCHIVE: npmArchive("zod", "zod-4.6.7.tgz"),
      SHA256: "84efd155bed93270286e793fc951be270b536cbd5b0eeb111f0fa3967201d698",
      BYTES: 1_141_941,
      ROOT: "package",
      INTO: "node_modules/zod",
    },
  ],
};

export const GH_MAC_PIN: AgentToolPin = {
  NAME: "gh",
  VERSION: HOST_CLI_VERSION.GH,
  ARCHIVE: `https://github.com/cli/cli/releases/download/v${HOST_CLI_VERSION.GH}/gh_${HOST_CLI_VERSION.GH}_macOS_arm64.zip`,
  SHA256: "d700207eae9ae98fe2b89535c2c087c07823d4628c56364695a5a07ef311c062",
  BYTES: 14_106_091,
  ROOT: `gh_${HOST_CLI_VERSION.GH}_macOS_arm64`,
  MEMBERS: ["bin/gh"],
  BINARY: "bin/gh",
  TEAM: "VEKTX9H2N7",
  FILES: { "bin/gh": "5f8d7527e2bdf584249b030cdd1550c91d75e8afb40aa3c11573d416817a1260" },
};

export const CLAUDE_CODE_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "claude",
    VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
    ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-x64/-/claude-agent-sdk-linux-x64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
    SHA256: "c84566f0c5b307dea0c7acb44f1a6a2d0fd6850599e723dbebb100e99754f2fb",
    BYTES: 196_161_342,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "e102f5752019657477a0f39f9c8eed2bab7bf99e6adbbe4be10f939a8990e282" },
  },
  arm64: {
    NAME: "claude",
    VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
    ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-arm64/-/claude-agent-sdk-linux-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
    SHA256: "601a0656cc6454410606a93fc905d4f9d913e487c53bdf4c3a040b1857e94850",
    BYTES: 194_088_945,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "1159d8c5981163c3c988f8f543f0314ae2decee19d9c97926bad203ce93fb5ca" },
  },
};

export const CODEX_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-x64.tgz`,
    SHA256: "8e5c8e15326c377a93e4fc713120dfe3c3bb0f29582ec89d053ac8c36fb29052",
    BYTES: 152_999_284,
    ROOT: "package/vendor/x86_64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "3ad531ae35b6619a9a6545d8d337aefb6efe9a63c7595da813a2c1e837944c1f",
      "bin/codex-code-mode-host":
        "97fccc459ee93f9592217edeb50b203165f7a30792d817afbe5759ce159c02b1",
      "codex-path/rg": "a60f4ad2206cb0234c077d9789231fd8a0f9895ff2e2dbbb3d2c944dc14b2613",
      "codex-resources/bwrap": "512b7d47b27de10e13e86525a03d43c1a85422021b013bb15dc6384ae51f6425",
    },
  },
  arm64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-arm64.tgz`,
    SHA256: "f31e3687226ad881b746dae00d8398c00883c694c69b5f8672bcf1ef0534b4f2",
    BYTES: 155_233_583,
    ROOT: "package/vendor/aarch64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "33a9518a5c8a23bb9e6706f57dae81db0dd48c2f7defd024edb3e060411806f7",
      "bin/codex-code-mode-host":
        "a3b6ddf0fd15f6d67ece389ff59d3f68813f7bb6d699c76c99cf9e297d6f7f03",
      "codex-path/rg": "f27e3e91d65cb9c31bbc607444a9d315ad5657ac4f2794991832d5d1f9e8b2f7",
      "codex-resources/bwrap": "0d784834f1674ff02aee25b42f2cbcfd27c5305863806cd6475d0eac8e33c378",
    },
  },
};

export const GH_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "gh",
    VERSION: HOST_CLI_VERSION.GH,
    ARCHIVE: `https://github.com/cli/cli/releases/download/v${HOST_CLI_VERSION.GH}/gh_${HOST_CLI_VERSION.GH}_linux_amd64.tar.gz`,
    SHA256: "4c806978ffce1cec70853302a56d70ac6da4f19bae7adca4e1a8ab00633dd91d",
    BYTES: 15_031_972,
    ROOT: `gh_${HOST_CLI_VERSION.GH}_linux_amd64`,
    MEMBERS: ["bin/gh"],
    BINARY: "bin/gh",
    FILES: { "bin/gh": "b768184570b12536be4ac1528893f6340d1c6a7b40b56ad45bca9cd0e87ad34d" },
  },
  arm64: {
    NAME: "gh",
    VERSION: HOST_CLI_VERSION.GH,
    ARCHIVE: `https://github.com/cli/cli/releases/download/v${HOST_CLI_VERSION.GH}/gh_${HOST_CLI_VERSION.GH}_linux_arm64.tar.gz`,
    SHA256: "ee32df2323c8847f5fac6cb6b4b69ca75828e9329a8f22f677021f7b3306ce63",
    BYTES: 13_661_485,
    ROOT: `gh_${HOST_CLI_VERSION.GH}_linux_arm64`,
    MEMBERS: ["bin/gh"],
    BINARY: "bin/gh",
    FILES: { "bin/gh": "a82a52e1bbe05bcd485f8cbbd5aa67e11a76fce6bdad394a2d179e1c24cfe367" },
  },
};
