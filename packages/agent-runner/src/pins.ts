export const AGENT_USER = "agent";

export const SHARED_FILES_DIRECTORY = "/tmp/shared";

export const PLAYWRIGHT_PIN = {
  VERSION: "1.64.1",
  PREFIX: "/usr/local",
  BROWSERS: "/usr/local/lib/node_modules/playwright/node_modules/playwright-core/.local-browsers",
} as const;

export const SANDBOX_BROWSER_PIN = {
  DEVTOOLS_PORT: 9333,
  XVFB: "Xvfb",
  DISPLAY: 77,
} as const;

export const SANDBOX_TOOL_ENV = {
  PLAYWRIGHT_BROWSERS_PATH: "0",
  NODE_PATH: `${PLAYWRIGHT_PIN.PREFIX}/lib/node_modules`,
} as const;

export const SANDBOX_TOOLS_DIRECTORY = "/opt/agent";

export const SANDBOX_TOOLS_DIRECTORY_BEFORE_RENAME = "/opt/luke";

export const RUNNER_DIRECTORY = `${SANDBOX_TOOLS_DIRECTORY}/agent-runner`;

export const RUNNER_UNIT = {
  BUNDLE: "agent-runner.mjs",
  PROFILER: "sentry_cpu_profiler-linux-x64-glibc-137.node",
} as const;

export const CLAUDE_CODE_PIN = {
  SDK_VERSION: "0.3.332",
  VERSION: "2.1.332",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/claude-agent-sdk`,
  BINARY: "node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude",
  LINK: "/usr/local/bin/claude",
} as const;

export const CLAUDE_EXECUTABLE = `${CLAUDE_CODE_PIN.DIRECTORY}/${CLAUDE_CODE_PIN.BINARY}`;

export const CODEX_PIN = {
  VERSION: "0.172.0",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/codex`,
  LINK: "/usr/local/bin/codex",
  HOME: `/home/${AGENT_USER}/.codex`,
} as const;

export const CURSOR_SDK_PIN = {
  VERSION: "1.5.2",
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
  VERSION: "1.5.21",
  BUILD: "6662629461196800",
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
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-x64/cli_linux_x64.tar.gz",
      BYTES: 104_333_765,
      SHA512:
        "bc704c0539f15dcf6f9b0661a68a2a5c18d63ef5e87061b677200e0c2f44cb93ab8920fd3db609cd54b061559620734955112fdc64900ddaa7c48ad621dc06ae",
    },
    arm64: {
      ARCHIVE:
        "https://storage.googleapis.com/antigravity-public/antigravity-cli/1.5.21-6662629461196800/linux-arm/cli_linux_arm64.tar.gz",
      BYTES: 95_026_676,
      SHA512:
        "1a8bba2c2a1397b614be1df2101c5dad3f238a56332831ff464079ddafa1e893f6b5a68fb05a0f316e50ae4b5297acba93c1ddef230bcfe1192d23c14c49623d",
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

const HOST_CLI_VERSION = {
  CLAUDE_CODE: "0.3.332",
  CODEX: "0.172.0",
  CURSOR_SDK: "1.5.2",
  GH: "2.103.3",
} as const;

export const CLAUDE_CODE_MAC_PIN: AgentToolPin = {
  NAME: "claude",
  VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
  ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-darwin-arm64/-/claude-agent-sdk-darwin-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
  SHA256: "27db5fdcf7e8e121d3604262f067d3e181d07e6d623d6c380e1dbb2bc1d5d801",
  BYTES: 174_555_311,
  ROOT: "package",
  MEMBERS: ["claude"],
  BINARY: "claude",
  TEAM: "Q6L2SF6YDW",
  FILES: { claude: "5b8214f8f082f3187420b27b4063b9b4f4d9412cd66ea436d6d1966ad582700f" },
};

export const CODEX_MAC_PIN: AgentToolPin = {
  NAME: "codex",
  VERSION: HOST_CLI_VERSION.CODEX,
  ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-darwin-arm64.tgz`,
  SHA256: "49db4f169ecb69222b4bc20748e3b71eb8d8310dc497560b4ee3262cb076de51",
  BYTES: 160_466_396,
  ROOT: "package/vendor/aarch64-apple-darwin",
  MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
  BINARY: "bin/codex",
  TEAM: "2DC432GLL2",
  FILES: {
    "bin/codex": "f30a99714dc984876864239ef60563949b1e21421a7c9180422f51fd39186bc6",
    "bin/codex-code-mode-host": "0694f0e5c606a0015786cb94fb527b9526b4d892574cf5ba0e6bc7618cbc0d9d",
    "codex-path/rg": "80a40205d7e4bf50a9ea1d533972e175f0b9a81d7a411d0401ea6a9271251551",
  },
};

const npmArchive = (name: string, file: string): string =>
  `https://registry.npmjs.org/${name}/-/${file}`;

export const CURSOR_SDK_MAC_PIN: AgentToolPin = {
  NAME: "cursor-sdk",
  VERSION: HOST_CLI_VERSION.CURSOR_SDK,
  ARCHIVE: npmArchive("@cursor/sdk", `sdk-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`),
  SHA256: "9decca492a2cfa1974670501dd3716174c1090ab7a01d047f1ebc37abf98ff57",
  BYTES: 5_229_143,
  ROOT: "package",
  MEMBERS: ["package.json", "dist"],
  BINARY: "dist/esm/index.js",
  TEAM: "DCNK4UB866",
  SIGNED: [
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox",
  ],
  FILES: {
    "dist/esm/index.js": "74e1ba15c22c39672ca8ffd272cbab651d84feceb047dd49b802c57259331ea5",
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg":
      "2542d784f76324d63635e9aeaea9955bf367e9ae6f2cef4fb8adfae93793d6d9",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox":
      "feff659dbefbe674cdf2a26b7680ac42bb9d001fefef12999bce418801266ba2",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter/binding.node":
      "231acbae51eae85b67f42eaeb26dba3367e935581a77e6c876f8555a1a657348",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter-bash/binding.node":
      "5eed390dd90de22ea88292a17ab4b4ddf2021ef0c54d58bc1f87f9b8010682ed",
  },
  PARTS: [
    {
      ARCHIVE: npmArchive(
        "@cursor/sdk-darwin-arm64",
        `sdk-darwin-arm64-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`,
      ),
      SHA256: "86e713a37a83c1dda5348d1010724206e87eea9de489765974071c9f17bbdb48",
      BYTES: 3_524_335,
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
    SHA256: "e56d25934eb652425f593f784b949c9d6ae0817b9b0cb1b495acbfa934fb99ee",
    BYTES: 186_117_264,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "a2df1f41bb00250992926420d0063f89b127cb81abdd284dbefb80c50ff1d026" },
  },
  arm64: {
    NAME: "claude",
    VERSION: HOST_CLI_VERSION.CLAUDE_CODE,
    ARCHIVE: `https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk-linux-arm64/-/claude-agent-sdk-linux-arm64-${HOST_CLI_VERSION.CLAUDE_CODE}.tgz`,
    SHA256: "782142beeb81833d6d9af3c1b7914c2efa02d77fb84a01e4ec953e76d0724984",
    BYTES: 183_973_223,
    ROOT: "package",
    MEMBERS: ["claude"],
    BINARY: "claude",
    FILES: { claude: "50c305fcb8912851ce774429131d94ed6f84edbe3d8d0ed7a59dade5d893acc0" },
  },
};

export const CODEX_LINUX_PINS: LinuxToolPins = {
  x64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-x64.tgz`,
    SHA256: "48a5ee5dba98c7745a48b8d72af84f91880fec5856269627328fd564f60d41a7",
    BYTES: 174_429_086,
    ROOT: "package/vendor/x86_64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "ad83b94c093f0cdd8176a6bc8005a461bdf23a759863e157d40f562b8a9d664d",
      "bin/codex-code-mode-host":
        "1800682c85429ff546b23a1aa96b5c1405fe74ac6743690d89d6dc5cfaf3b4f1",
      "codex-path/rg": "e62198eb19b136b88c330af83647b5a962cb99b6b1f066758568f12de1974849",
      "codex-resources/bwrap": "512b7d47b27de10e13e86525a03d43c1a85422021b013bb15dc6384ae51f6425",
    },
  },
  arm64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-arm64.tgz`,
    SHA256: "426f39a5b6200ae6706a137a141912c8ebbdbdfc62021999d681c1fd39928a2a",
    BYTES: 178_904_250,
    ROOT: "package/vendor/aarch64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "28c24ad7fb3bf29c95cd66a12e72d2219f06170efefae8b02002ceb50e2866b9",
      "bin/codex-code-mode-host":
        "1d3fe18a94191af82b5d58af3441b04016f8256501f309388f2a05a011b90bd7",
      "codex-path/rg": "e36d0eb52e70696bdf1781392722e05a21bb91d3b7b762ef5ec20e5df2ec687b",
      "codex-resources/bwrap": "f5065eb8b9ddd9c89cac0ce79ed1aafab5841c7d9c3e73674c94724d6bf8f7c0",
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
