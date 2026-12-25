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
} as const;

export const LINUX_ARCH = {
  X64: "x64",
  ARM64: "arm64",
} as const;

export const DEBIAN_ARCH = {
  [LINUX_ARCH.X64]: "amd64",
  [LINUX_ARCH.ARM64]: "arm64",
} as const;

export const CLAUDE_CODE_PIN = {
  SDK_VERSION: "0.3.358",
  VERSION: "2.1.358",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/claude-agent-sdk`,
  BINARY: "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
  LINK: "/usr/local/bin/claude",
} as const;

export const CLAUDE_EXECUTABLE = `${CLAUDE_CODE_PIN.DIRECTORY}/${CLAUDE_CODE_PIN.BINARY}`;

export const CODEX_PIN = {
  VERSION: "0.180.0",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/codex`,
  LINK: "/usr/local/bin/codex",
  HOME: `/home/${AGENT_USER}/.codex`,
} as const;

export const CURSOR_SDK_PIN = {
  VERSION: "1.7.0",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/cursor-sdk`,
  ENTRY: "node_modules/@cursor/sdk/dist/esm/index.js",
} as const;

export const CURSOR_SDK_ENTRY = `${CURSOR_SDK_PIN.DIRECTORY}/${CURSOR_SDK_PIN.ENTRY}`;

export interface PinnedBuild {
  readonly ARCHIVE: string;
  readonly BYTES: number;
  readonly SHA512: string;
}

export const AGY_PIN = {
  VERSION: "1.6.1",
  BUILD: "5833254750781440",
  USAGE_READ_AT: "1.6.1",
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
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.1-5833254750781440/linux-x64/cli_linux_x64.tar.gz",
      BYTES: 130_971_707,
      SHA512:
        "30b9f46b8d3574f6b264ea4599d98ef026e32b46e0bcb1605221d8e2796968adf7ab5e5fafefde73719bca5fc3cc481fdc2716061d0463c76961533e3ebcf2c0",
    },
    arm64: {
      ARCHIVE:
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.1-5833254750781440/linux-arm/cli_linux_arm64.tar.gz",
      BYTES: 120_072_918,
      SHA512:
        "285b61051acd1d6ff45caf837e7ec8c967fd19ebaae3f9f497f1e1518d90c7eed0cff59a5d210d59f52488655868e405f4fef4cd3d9c9908cd7288edf75cd474",
    },
  } satisfies Record<string, PinnedBuild>,
} as const;

export const AGY_FOLDER = {
  GEMINI: ".gemini",
  IN_HOME: ".gemini/antigravity-cli",
  SESSIONS: ["conversations", "brain"],
} as const;

export const GROK_PIN = {
  VERSION: "1.0.116",
  MEMBER: "package/bin/grok.br",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/grok`,
  BINARY: "grok",
  LINK: "/usr/local/bin/grok",
  BUILDS: {
    x64: {
      ARCHIVE:
        "https://registry.npmjs.org/@xai-official/grok-linux-x64/-/grok-linux-x64-1.0.116.tgz",
      BYTES: 61_684_411,
      SHA512:
        "f2968603156b096951e795bb8562a5fae31a6e5ec19b6c58cd86977e1c85d7e98ff2fa08c971ed14503bf2d6028afa6eefc4c170f75bf47d4baf50520b3143d9",
    },
    arm64: {
      ARCHIVE:
        "https://registry.npmjs.org/@xai-official/grok-linux-arm64/-/grok-linux-arm64-1.0.116.tgz",
      BYTES: 56_155_719,
      SHA512:
        "f1c0a7b4da191d7e688879c5387f0a932972846a4a7a7e71b2f7c2b0bd29e0b27cf27bc68d9aecd109ad482ad3242bea95714eb7ec368d48857efe9095bd59e2",
    },
  } satisfies Record<string, PinnedBuild>,
  MAC_BUILDS: {
    arm64: {
      ARCHIVE:
        "https://registry.npmjs.org/@xai-official/grok-darwin-arm64/-/grok-darwin-arm64-1.0.116.tgz",
      BYTES: 54_811_316,
      SHA512:
        "8ac0d8ab53f87796b6095e930e8a4e98c81981d89d16e89a5c10e5dc545ea9a9ad6fe86fb9850afb2e893346e34f4a2c70239db5a8d4861f5f1576124d771470",
    },
    x64: {
      ARCHIVE:
        "https://registry.npmjs.org/@xai-official/grok-darwin-x64/-/grok-darwin-x64-1.0.116.tgz",
      BYTES: 61_568_279,
      SHA512:
        "7612f0ce0dc73856001e18c52fff52b8318d09489f50e850d08f64087ec90bcd1bff9dc301cfe66d083c1d5afbf7bdb86e0785946fde3f4d65ea39268bca003c",
    },
  } satisfies Record<string, PinnedBuild>,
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

export const SMOLVM_VERSION = "1.41.3";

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
    SHA256: "a53803f076b7b434661fcb21fce01c73f57b45a6a66b0a90da163ab705ec2a48",
    BYTES: 59_661_678,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-x86_64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
  arm64: {
    NAME: "smolvm",
    VERSION: SMOLVM_VERSION,
    ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-linux-arm64.tar.gz`,
    SHA256: "fb0cae7ece5a4824a918eaf6b777df7b8899e46fa4414e47b2aa71cb46e1b6b7",
    BYTES: 56_986_632,
    ROOT: `smolvm-${SMOLVM_VERSION}-linux-arm64`,
    MEMBERS: SMOLVM_MEMBERS,
    BINARY: "smolvm-bin",
  },
};

export const SMOLVM_MAC_PIN: AgentToolPin = {
  NAME: "smolvm",
  VERSION: SMOLVM_VERSION,
  ARCHIVE: `${SMOLVM_RELEASE}/smolvm-${SMOLVM_VERSION}-darwin-arm64.tar.gz`,
  SHA256: "04221cb14632c9f7685d2ee3ed3ec31029a4a4684b86e0444bd11d7edb535226",
  BYTES: 48_238_097,
  ROOT: `smolvm-${SMOLVM_VERSION}-darwin-arm64`,
  MEMBERS: [...SMOLVM_MEMBERS, "overlay-default.ext4.zst"],
  BINARY: "smolvm-bin",
};

const HOST_CLI_VERSION = {
  CLAUDE_CODE: "0.3.358",
  CODEX: "0.180.0",
  CURSOR_SDK: "1.7.0",
  GH: "2.103.3",
} as const;

export const CLAUDE_CODE_MAC_PIN: AgentToolPin = {
  NAME: "claude",
  VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
  ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/-/claude-agent-sdk-darwin-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
  SHA256: "06375a25979831f5f7e7c55174856a2370bbc6d8a830302b94e0e3cc64f3c511",
  BYTES: 160_566_731,
  ROOT: "package",
  MEMBERS: ["claude"],
  BINARY: "claude",
  TEAM: "Q6L2SF6YDW",
  FILES: { claude: "82c0947e258f28cc8531d6d37fb367f06f2731c9bc06368a54038250c34b8d89" },
};

export const CODEX_MAC_PIN: AgentToolPin = {
  NAME: "codex",
  VERSION: HOST_CLI_VERSION.CODEX,
  ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-darwin-arm64.tgz`,
  SHA256: "d1aceda1320d5ef95be559d97745e5d3c9034989377f0840efa3bd6b3c5c0e94",
  BYTES: 147_801_584,
  ROOT: "package/vendor/aarch64-apple-darwin",
  MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
  BINARY: "bin/codex",
  TEAM: "2DC432GLL2",
  FILES: {
    "bin/codex": "80203a1d83c9e8ec14ae4089f33adc3cd0d9df1007498cb129f14b2fe811316c",
    "bin/codex-code-mode-host": "00038cc642d3e9ffe1d0418f984aa3c2947639db734116958d767293149fecad",
    "codex-path/rg": "0ae3c100a34a2038f67ea4d9d28c7a4c545b35f64f3d3cb7446398b5dc1c7d71",
  },
};

const npmArchive = (name: string, file: string): string =>
  `https://registry.npmjs.org/${name}/-/${file}`;

export const CURSOR_SDK_MAC_PIN: AgentToolPin = {
  NAME: "cursor-sdk",
  VERSION: HOST_CLI_VERSION.CURSOR_SDK,
  ARCHIVE: npmArchive("@cursor/sdk", `sdk-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`),
  SHA256: "b40a25c18372e3e4564797aa428b177285df61779ce28ee4938ce34aa6817bb6",
  BYTES: 6_205_234,
  ROOT: "package",
  MEMBERS: ["package.json", "dist"],
  BINARY: "dist/esm/index.js",
  TEAM: "DCNK4UB866",
  SIGNED: [
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox",
  ],
  FILES: {
    "dist/esm/index.js": "f94261592a8aae5531d0d1cc2ef01b8f33c0bd93b93b6782afd0bf8acbb3a43a",
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg":
      "c20af22edbff64d57fa92ba92cbad33c85e5d5891107967ddd3dbb1470c78385",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox":
      "e33638c680c3ecab3d0478f8448fc403cb710d57771a5dedc7694e0fb257385b",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter/binding.node":
      "ec0834d1ddae901b6e851c47c3ed636393f06a3d9ee0a7208283e59f6e2bcfaf",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter-bash/binding.node":
      "74f91469d2e489a0c169f119e97e1e2de932053b0812df4c589593d0f68ab4d0",
  },
  PARTS: [
    {
      ARCHIVE: npmArchive(
        "@cursor/sdk-darwin-arm64",
        `sdk-darwin-arm64-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`,
      ),
      SHA256: "332c5b2caa05cb85ec1671f7a70a3c2ef00cabf983c9c3561b913d2c6f1f31c6",
      BYTES: 4_004_166,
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
    SHA256: "7c4b2d2b363cd57517499f36001d998478debaeb0b23dd71499332da51f428ed",
    BYTES: 165_747_352,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "b4867406bbf4053e627d466a46dde08b509962e4f0cd240deefc08ed440617d5" },
  },
  arm64: {
    NAME: "claude",
    VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
    ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-arm64/-/claude-agent-sdk-linux-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
    SHA256: "98802e739a1675271fca524acc032678132ae1f16fe1afc433e6b6b66626aa19",
    BYTES: 170_289_350,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "8e28298e689f84b8fbe66f09ecf9acade601a50383a2bf4631bb33dd1c21c401" },
  },
};

export const CODEX_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-x64.tgz`,
    SHA256: "237ce4730665925c4d49d870daf3a26605a24fdc60987abc939c47085ab44571",
    BYTES: 163_489_578,
    ROOT: "package/vendor/x86_64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "046cfe6da4cb02263537141873d63f8a7b457062aabc4a47d99a08c37ccec51b",
      "bin/codex-code-mode-host":
        "9bfdaf2e6b076332cef23bc463e7546688400a5cb2ea9ccce45d31c0be907012",
      "codex-path/rg": "a60f4ad2206cb0234c077d9789231fd8a0f9895ff2e2dbbb3d2c944dc14b2613",
      "codex-resources/bwrap": "91a245ea678a7ae642f383a22576c3c476d0d6d3e2321a553f3ed8d4d487ed74",
    },
  },
  arm64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-arm64.tgz`,
    SHA256: "c023b0091a4ecbd300f3dccdda38c65b325149569afd3b23878a151ee6372c12",
    BYTES: 165_824_016,
    ROOT: "package/vendor/aarch64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "d18547f82cd1c96d6610efd397cf313a64da3803bc2ee037fe20002ff65d624e",
      "bin/codex-code-mode-host":
        "5b04ca9d454276596cfe9eae0b86122f6ce48cf999162dd72de374df59745773",
      "codex-path/rg": "f2d163ba909715818890c754b4faef6cff0d67025b503577a4700f8177b8dc12",
      "codex-resources/bwrap": "57eb29cd8959f47ebf021e5fce49f1a154f60e8a8470f6f17a7226d32d044115",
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
