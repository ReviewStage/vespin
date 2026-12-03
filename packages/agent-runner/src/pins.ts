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
  VERSION: "0.173.0",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/codex`,
  LINK: "/usr/local/bin/codex",
  HOME: `/home/${AGENT_USER}/.codex`,
} as const;

export const CURSOR_SDK_PIN = {
  VERSION: "1.5.3",
  DIRECTORY: `${SANDBOX_TOOLS_DIRECTORY}/cursor-sdk`,
  ENTRY: "node_modules/@cursor/sdk/dist/esm/index.js",
} as const;

export const CURSOR_SDK_ENTRY = `${CURSOR_SDK_PIN.DIRECTORY}/${CURSOR_SDK_PIN.ENTRY}`;

export interface AgyBuild {
  readonly ARCHIVE: string;
  readonly BYTES: number;
  readonly SHA512: string;
}

// Before bumping, run by hand on a billed Gemini key and a free-tier key, never in CI:
// - Every workspace tool, `send_to_user` and `chat_send` among them, reaches the model, and a tool call lands on our server.
// - Each model accepts each effort we offer, and agy's `configOptions` still list them.
// - Compare the words and code agy gives for a free-tier key on Neon (429, limit 0), a revoked key, an unrestricted key, and a 402 with `gemini-moments.ts`'s readers.
// - `usage` is per-turn or cumulative, and thought tokens are inside output or not.
// - A cancel mid-tool-call ends with `cancelled` and settles open permission requests.
// - A tool call past 180 s: agy's timeout and its words.
// - A session loads after a restart.
// - A plan launch from a sealed login file works, and removing the file gives `-32000`.
// - A GIF and a 1.5 MB PNG in a prompt are accepted.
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
  CODEX: "0.173.0",
  CURSOR_SDK: "1.5.3",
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
  SHA256: "43c3ae2fe6a79054c6f89588653abe3c132d33ba688ac81d129d30dfbdbef9ff",
  BYTES: 142_846_956,
  ROOT: "package/vendor/aarch64-apple-darwin",
  MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
  BINARY: "bin/codex",
  TEAM: "2DC432GLL2",
  FILES: {
    "bin/codex": "c1b28ffe0db1902e6b4e0c8c7df8c028cd0f4509e248ed13e0008bd3923df6f2",
    "bin/codex-code-mode-host": "755edf56bbeae75078388b6d23bd4bf9520ae200b26a1f73116d02a98f1b3d40",
    "codex-path/rg": "f0d01b6dcf3c9999cb153cc184889dbee2f5a35600113158662ab59f343fab58",
  },
};

const npmArchive = (name: string, file: string): string =>
  `https://registry.npmjs.org/${name}/-/${file}`;

export const CURSOR_SDK_MAC_PIN: AgentToolPin = {
  NAME: "cursor-sdk",
  VERSION: HOST_CLI_VERSION.CURSOR_SDK,
  ARCHIVE: npmArchive("@cursor/sdk", `sdk-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`),
  SHA256: "27bc558a3b37d2679d75c35fc829d630403e194dbc609eac1c8640398acf86c1",
  BYTES: 5_240_268,
  ROOT: "package",
  MEMBERS: ["package.json", "dist"],
  BINARY: "dist/esm/index.js",
  TEAM: "DCNK4UB866",
  SIGNED: [
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox",
  ],
  FILES: {
    "dist/esm/index.js": "a17db93a7db8102150095f2cc7f8cfcd8c534512d84360f6af69286ce30805c3",
    "node_modules/@cursor/sdk-darwin-arm64/bin/rg":
      "6dea65bc2d5e8221c9660771aba6df18f256624149ede73fcde5c5ba416bfd55",
    "node_modules/@cursor/sdk-darwin-arm64/bin/cursorsandbox":
      "ce8d8d8a8606e1a69f194472a087c326a8763beca4ee2bc73d94515b5a16c552",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter/binding.node":
      "47ef1a0763a7d32f95a3dbe23a6d5f5d5c288a754282bbe53c46aa7db75be480",
    "node_modules/@cursor/sdk-darwin-arm64/vendor/tree-sitter-bash/binding.node":
      "bcc0a13adf2e32d9ab047aa45a7b18807720b7d504965ff82cb5786265ba0b86",
  },
  PARTS: [
    {
      ARCHIVE: npmArchive(
        "@cursor/sdk-darwin-arm64",
        `sdk-darwin-arm64-${HOST_CLI_VERSION.CURSOR_SDK}.tgz`,
      ),
      SHA256: "7c875b91946b8feaeb307742aef92d9794d456345e101a3b764fda2fa818346d",
      BYTES: 3_524_338,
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
    SHA256: "5e39afd7defd0a5b685fa2f44768a9d6df2ea758eb5e77a28acdf8e2cc465137",
    BYTES: 157_470_258,
    ROOT: "package/vendor/x86_64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "fd23df981d9e8453e0ce40dd40017ea0d171bc46d78e47dde3ce793ee31d9d63",
      "bin/codex-code-mode-host":
        "ce6427e9edfadc3bf1fbc0c60b4724eff534e4dabd1193185897c87ce5838da8",
      "codex-path/rg": "e62198eb19b136b88c330af83647b5a962cb99b6b1f066758568f12de1974849",
      "codex-resources/bwrap": "da9054d94cd60449bc998be430706ccd9d3fb8a1fcde0df86cbf134150e2848a",
    },
  },
  arm64: {
    NAME: "codex",
    VERSION: HOST_CLI_VERSION.CODEX,
    ARCHIVE: `https://registry.npmjs.org/@openai/codex/-/codex-${HOST_CLI_VERSION.CODEX}-linux-arm64.tgz`,
    SHA256: "76d632d9a13ff76b37c88ec220d8601da26f23ac6aee4ca698d87c7f92f2994c",
    BYTES: 159_893_168,
    ROOT: "package/vendor/aarch64-unknown-linux-musl",
    MEMBERS: ["bin", "codex-path", "codex-resources", "codex-package.json"],
    BINARY: "bin/codex",
    FILES: {
      "bin/codex": "873b852e63cd9f3b0fb7da3f7429c74ab5fd8a5b0fb84f8d227f517da031415a",
      "bin/codex-code-mode-host":
        "27b20a221a2a90f86771caa3d7a0856134ab7ccd8a6415a597bb78683200ac86",
      "codex-path/rg": "e36d0eb52e70696bdf1781392722e05a21bb91d3b7b762ef5ec20e5df2ec687b",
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
