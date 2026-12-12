export const AGENT_USER = "agent";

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

export const RUNNER_UNIT = {
  BUNDLE: "agent-runner.mjs",
  PROFILER: "sentry_cpu_profiler-linux-x64-glibc-137.node",
} as const;

export const LINUX_ARCH = {
  X64: "x64",
  ARM64: "arm64",
} as const;

export type LinuxArch = (typeof LINUX_ARCH)[keyof typeof LINUX_ARCH];

export const DEBIAN_ARCH = {
  [LINUX_ARCH.X64]: "amd64",
  [LINUX_ARCH.ARM64]: "arm64",
} as const;

export const HOST_RUNNER_PROFILER = {
  [LINUX_ARCH.X64]: RUNNER_UNIT.PROFILER,
  [LINUX_ARCH.ARM64]: "sentry_cpu_profiler-linux-arm64-glibc-137.node",
} as const;

export const hostRunnerUnitFiles = (arch: LinuxArch): readonly string[] => [
  RUNNER_UNIT.BUNDLE,
  HOST_RUNNER_PROFILER[arch],
];

export const CLAUDE_CODE_PIN = {
  SDK_VERSION: "0.3.345",
  VERSION: "2.1.345",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/claude-agent-sdk`,
  BINARY: "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
  LINK: "/usr/local/bin/claude",
} as const;

export const CLAUDE_EXECUTABLE = `${CLAUDE_CODE_PIN.DIRECTORY}/${CLAUDE_CODE_PIN.BINARY}`;

export const CODEX_PIN = {
  VERSION: "0.177.1",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/codex`,
  LINK: "/usr/local/bin/codex",
  HOME: `/home/${AGENT_USER}/.codex`,
} as const;

export const CURSOR_SDK_PIN = {
  VERSION: "1.5.6",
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
  VERSION: "1.5.27",
  BUILD: "6126849739325440",
  USAGE_READ_AT: "1.5.27",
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
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.27-6126849739325440/linux-x64/cli_linux_x64.tar.gz",
      BYTES: 110_165_050,
      SHA512:
        "10e4b681c388e020d56f25e07c1838d5dee2a23a57b2cd36bc354c02a58d212b6cbc3b0b7e713c8acd697ac1e74317abbd60aeebb6351ae21c3a158c7ecef8be",
    },
    arm64: {
      ARCHIVE:
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.27-6126849739325440/linux-arm/cli_linux_arm64.tar.gz",
      BYTES: 100_618_040,
      SHA512:
        "a3fd0c0844122e9c49471dca97064a34767291243466465be87ade0a258c2f3f36b206b3d0b3c4d281464a8541f56f8675c179952bb258b75d018b95e4d2bf23",
    },
  } satisfies Record<string, AgyBuild>,
} as const;

export const AGY_FOLDER = {
  GEMINI: ".gemini",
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

export const SMOLVM_VERSION = "1.40.14";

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
    SHA256: "01809ff86c722bf92d5403e11e9ea1925cc92d023cb81b4f40ce9c932808ed9e",
    BYTES: 59_612_630,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-x86_64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
  arm64: {
    NAME: "smolvm",
    VERSION: SMOLVM_VERSION,
    ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-linux-arm64.tar.gz`,
    SHA256: "cc0779d31649f01cd67b2b5190e6d108236e03b4c211eac33f4a3271d7872c21",
    BYTES: 56_952_269,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-arm64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
};

export const SMOLVM_MAC_PIN: AgentToolPin = {
  NAME: "smolvm",
  VERSION: SMOLVM_VERSION,
  ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-darwin-arm64.tar.gz`,
  SHA256: "3d4cfd9c79562cec6a554585182f4acdc91f5cc2bf69da1cb6c053d88a76f5ac",
  BYTES: 48_146_728,
  ROOT: `smolvm-${SMOLVM_VERSION}-darwin-arm64`,
  MEMBERS: [...SMOLVM_MEMBERS, "overlay-default.ext4.zst"],
  BINARY: "smolvm-bin",
};

const HOST_CLI_VERSION = {
  CLAUDE_CODE: "0.3.345",
  CODEX: "0.177.1",
  CURSOR_SDK: "1.5.6",
  GH: "2.103.3",
} as const;

export const CLAUDE_CODE_MAC_PIN: AgentToolPin = {
  NAME: "claude",
  VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
  ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/-/claude-agent-sdk-darwin-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
  SHA256: "484386f97d33ce96926b85cd8ac37ca8d68b89aa73d259c28aa965a0f7a79ac8",
  BYTES: 149_017_311,
  ROOT: "package",
  MEMBERS: ["claude"],
  BINARY: "claude",
  TEAM: "Q6L2SF6YDW",
  FILES: { claude: "5aa4a299fe6fc9d03003c1e98684b2f27ccb9ebf0f29fd0467e98eacd5ab737c" },
};

export const CODEX_MAC_PIN: AgentToolPin = {
  NAME: "codex",
  VERSION: HOST_CLI_VERSION.CODEX,
  ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-darwin-arm64.tgz`,
  SHA256: "7005e10cf41dde67993db63053be3c791be5ae1eb4bc09b5bf13b7d6bb49705b",
  BYTES: 141_246_582,
  ROOT: "package/vendor/aarch64-apple-darwin",
  MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
  BINARY: "bin/codex",
  TEAM: "2DC432GLL2",
  FILES: {
    "bin/codex": "fc5f968354111f6318ab7efacac8562c464e9bbf0ea5610a10a88b71a56b2989",
    "bin/codex-code-mode-host": "7b8a39001b59bf3f841420526b0ea403571ee00be43b600a06b7af9e914f4f5c",
    "codex-path/rg": "3dfa6d5f21014529a88ce574b423ddeb96d9bfa3710d252213d9e9aae939af80",
  },
};

const npmArchive = (name: string, file: string): string =>
  `https://registry.npmjs.org/${name}/-/${file}`;

export const CURSOR_SDK_MAC_PIN: AgentToolPin = {
  NAME: "cursor-sdk",
  VERSION: HOST_CLI_VERSION.CURSOR_SDK,
  ARCHIVE: npmArchive("@cursor/sdk", `sdk-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`),
  SHA256: "a7ccf3a776e6b1647e5c4a1b9551d1389576bf0f6ed2b2bef7c24baf6a681a0d",
  BYTES: 5_580_890,
  ROOT: "package",
  MEMBERS: ["package.json", "dist"],
  BINARY: "dist/esm/index.js",
  TEAM: "DCNK4UB866",
  SIGNED: [
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox",
  ],
  FILES: {
    "dist/esm/index.js": "2138d82fc6ad2e080ac306d2e97e7f9df5d1e3efced1ae822d0c292599bd3da9",
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg":
      "738e0d24b8c3233a48c82a7449662f0dc92f1770a99ac182a6aabcc82f33196c",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox":
      "02d80985de6e6183fd6710aff959a4be6dc097f94b956a1393b422b2e0afe6bf",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter/binding.node":
      "03dd26237662997d70eda7893f7bd0d8c4ee4c64c5f516a91def60b0a841a237",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter-bash/binding.node":
      "4df32dbfd5e0e88140962b76962e93b4808ee5143f05f791ce0f548926c20fe3",
  },
  PARTS: [
    {
      ARCHIVE: npmArchive(
        "@cursor/sdk-darwin-arm64",
        `sdk-darwin-arm64-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`,
      ),
      SHA256: "a6790ace7ffb56591215a8888081b7cf5627c73b7c03354bff9dddbbfa16eff6",
      BYTES: 3_406_010,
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
    SHA256: "2587a72fb6df915aa17e72a529c0f207371d67af60baa1e9f6009a66bc43590e",
    BYTES: 154_357_799,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "ae700e8ead0ca546017716bb07d708b13647de63e0cb9218eed14f3ec59139d6" },
  },
  arm64: {
    NAME: "claude",
    VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
    ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-arm64/-/claude-agent-sdk-linux-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
    SHA256: "27a54b077a3e87a2a12c3dc57ef2ac7b033b460b09cd243e5e8c985e268e4e68",
    BYTES: 158_509_135,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "15c947b38f057fae24a172a02f236e5d08dab8377f2c7b152c41905f59975ac1" },
  },
};

export const CODEX_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-x64.tgz`,
    SHA256: "26b4b7fdce1219ec28debee321fa1472d18272c08a2ca1c8d041f81dd9c23eb1",
    BYTES: 156_468_311,
    ROOT: "package/vendor/x86_64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "601d7a778446c76f8d1df3521d5a72b4a302fd758785f07d533e6ae185230b40",
      "bin/codex-code-mode-host":
        "c44160dedf11941afb996a4d320058faf6eb5635d62ac74421f2ca1fb6286871",
      "codex-path/rg": "a60f4ad2206cb0234c077d9789231fd8a0f9895ff2e2dbbb3d2c944dc14b2613",
      "codex-resources/bwrap": "512b7d47b27de10e13e86525a03d43c1a85422021b013bb15dc6384ae51f6425",
    },
  },
  arm64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-arm64.tgz`,
    SHA256: "b2bbde9e66367ec499d9b59dbeac1757f5634ac2f1c68f40c52a9dcb1a832756",
    BYTES: 158_898_875,
    ROOT: "package/vendor/aarch64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "c8d97fa26b48408d81bf4ec6b942010de8e0eedd6f6827426ad42d28d334cafb",
      "bin/codex-code-mode-host":
        "416e39c521e448107f21d1c8c6264f95dd746faee868260dff133989f9fc430b",
      "codex-path/rg": "f27e3e91d65cb9c31bbc607444a9d315ad5657ac4f2794991832d5d1f9e8b2f7",
      "codex-resources/bwrap": "63fa49a6599f55609c7af004362d1da6d30dddeda992445e0f69f7269b6c78e3",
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
