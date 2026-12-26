import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Redacted } from "effect";
import type { GitHubTokenAccess } from "../github/github-app.js";
import { CREDENTIAL_BARRIER, SEAL_LIFTED, sealHonored } from "./credential-barrier.js";
import { PROXY_POST_BUFFER_BYTES } from "./sandbox-git-push-size.js";

const GITHUB_ORIGIN = "https://github.com/";

const GIT_PROXY_PATH = "/api/sandbox/git-proxy/";

const APP_USERNAME = "x-access-token";

const GIT_CONFIG_ENV = {
  COUNT: "GIT_CONFIG_COUNT",
  KEY: "GIT_CONFIG_KEY_",
  VALUE: "GIT_CONFIG_VALUE_",
} as const;

const GH_TOKEN_ENV = "GH_TOKEN";

export const GIT_CREDENTIAL_ACCESS = {
  READ: "read",
  WRITE: "write",
} as const;

export type GitCredentialAccess =
  (typeof GIT_CREDENTIAL_ACCESS)[keyof typeof GIT_CREDENTIAL_ACCESS];

export const GIT_CREDENTIAL_ACCESS_PARAM = "access";

const INCLUDE_PATH = "include.path";

const GITHUB_HOME_FILE = {
  HELPER: ".config/vespin/git-credential",
  BOX_TOKEN: ".config/vespin/git-credential-token",
  GH_LOGIN: ".config/vespin/gh-login",
} as const;

const HEADER_HOME_FILE = {
  TOKEN: ".config/vespin/github-token",
  GIT_CONFIG: ".config/vespin/github.gitconfig",
} as const;

const RETIRED_HOME_FILES = Object.values(HEADER_HOME_FILE);

export const GITHUB_CREDENTIAL_HOME_FILES: readonly string[] = [
  GITHUB_HOME_FILE.BOX_TOKEN,
  GITHUB_HOME_FILE.GH_LOGIN,
  ...RETIRED_HOME_FILES,
];

const GITHUB_HOST = "github.com";

const CACHE_SECONDS = 1800;

const READ_CACHE_SECONDS = 300;

export const GITHUB_SETUP_MODE = {
  HELPER: "helper",
  LOGIN: "login",
  NONE: "none",
} as const;

type GitHubSetupMode = (typeof GITHUB_SETUP_MODE)[keyof typeof GITHUB_SETUP_MODE];

export const GH_LOGIN_FAILED_EXIT = 3;

const HELPER_KEY = `credential.https://${GITHUB_HOST}.helper`;

const HTTP_PATH_KEY = `credential.https://${GITHUB_HOST}.useHttpPath`;

export const GITHUB_SETUP_SCRIPT = [
  "set -u",
  'mode="$1"',
  "shift",
  `login="$HOME/${GITHUB_HOME_FILE.GH_LOGIN}"`,
  `${SEAL_LIFTED} || exit 1`,
  'for gone in "$@"; do rm -f -- "$HOME/$gone" || exit 1; done',
  `git config --global --unset-all '${HELPER_KEY}' 2>/dev/null`,
  `git config --global --unset-all '${HTTP_PATH_KEY}' 2>/dev/null`,
  `if [ "$mode" = ${GITHUB_SETUP_MODE.HELPER} ]; then`,
  `  git config --global --add '${HELPER_KEY}' '' &&`,
  `    git config --global --add '${HELPER_KEY}' 'cache --timeout=${CACHE_SECONDS}' &&`,
  `    git config --global --add '${HELPER_KEY}' '!sh ~/${GITHUB_HOME_FILE.HELPER}' &&`,
  `    git config --global '${HTTP_PATH_KEY}' true || exit 1`,
  "fi",
  `if [ "$mode" = ${GITHUB_SETUP_MODE.LOGIN} ]; then`,
  `  git config --global --add '${HELPER_KEY}' '' &&`,
  `    git config --global --add '${HELPER_KEY}' '!gh auth git-credential' || exit 1`,
  "fi",
  'if [ -s "$login" ]; then',
  `  gh auth login --hostname ${GITHUB_HOST} --git-protocol https --with-token < "$login" > /dev/null 2>&1`,
  "  status=$?",
  '  rm -f -- "$login"',
  `  [ "$status" -eq 0 ] || exit ${GH_LOGIN_FAILED_EXIT}`,
  "  exit 0",
  "fi",
  `gh auth logout --hostname ${GITHUB_HOST} > /dev/null 2>&1`,
  "exit 0",
].join("\n");

export interface RepositoryCredential {
  readonly token: Redacted.Redacted;
  readonly fullName: string;
  readonly access: GitHubTokenAccess;
}

export interface GitHubCredentialFile {
  readonly path: string;
  readonly contents: Redacted.Redacted<string> | undefined;
}

export interface BoxHelper {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

export interface GitHubCredentialSetup {
  readonly files: readonly GitHubCredentialFile[];
  readonly mode: GitHubSetupMode;
}

interface HeaderScope {
  readonly url: string;
  readonly header: string;
}

function gitUsername(access: GitHubTokenAccess): string {
  return access.kind === GITHUB_ACCESS.TOKEN ? access.githubLogin : APP_USERNAME;
}

function gitHeader({ token, access }: RepositoryCredential): string {
  const basic = Buffer.from(`${gitUsername(access)}:${Redacted.value(token)}`).toString("base64");

  return `Authorization: Basic ${basic}`;
}

function repositoryUrl(fullName: string): string {
  return `${GITHUB_ORIGIN}${fullName}.git`;
}

function heldToRepository(credential: RepositoryCredential): HeaderScope {
  return { url: repositoryUrl(credential.fullName), header: gitHeader(credential) };
}

function heldToOwner(credential: RepositoryCredential): HeaderScope {
  const [owner] = credential.fullName.split("/");

  return { url: `${GITHUB_ORIGIN}${owner}/`, header: gitHeader(credential) };
}

function agentScope(credential: RepositoryCredential): HeaderScope {
  return credential.access.kind === GITHUB_ACCESS.TOKEN
    ? heldToRepository(credential)
    : { url: GITHUB_ORIGIN, header: gitHeader(credential) };
}

function gitConfigEnv(scopes: readonly HeaderScope[]): Record<string, string> {
  const entries = scopes.flatMap(({ url, header }) => {
    const key = `http.${url}.extraheader`;

    return [
      [key, ""],
      [key, header],
    ] as const;
  });

  return configEnv(entries);
}

export function cloneCommandEnv(
  credentials: readonly RepositoryCredential[],
): Record<string, string> {
  return gitConfigEnv(credentials.map(heldToRepository));
}

function configFile(scopes: readonly HeaderScope[]): Redacted.Redacted<string> {
  return Redacted.make(
    scopes
      .map(({ url, header }) => `[http "${url}"]\n\textraheader =\n\textraheader = ${header}\n`)
      .join(""),
  );
}

export function cloneConfigFile(
  credentials: readonly RepositoryCredential[],
): Redacted.Redacted<string> {
  return configFile(credentials.map(heldToRepository));
}

export function includedConfigEnv(path: string) {
  return {
    [GIT_CONFIG_ENV.COUNT]: "1",
    [`${GIT_CONFIG_ENV.KEY}0`]: INCLUDE_PATH,
    [`${GIT_CONFIG_ENV.VALUE}0`]: path,
  };
}

export function githubCommandEnv(credential: RepositoryCredential) {
  return {
    ...gitConfigEnv([agentScope(credential)]),
    [GH_TOKEN_ENV]: Redacted.value(credential.token),
  };
}

export function gitCredentialUrl(url: string, access: GitCredentialAccess): string {
  const asked = new URL(url);
  asked.searchParams.set(GIT_CREDENTIAL_ACCESS_PARAM, access);

  return asked.href;
}

function readHelperCommand(url: string): string {
  const asked = gitCredentialUrl(url, GIT_CREDENTIAL_ACCESS.READ);

  return [
    "!f() {",
    '[ "$1" = get ] || return 0;',
    'ask="$(cat)";',
    `printf 'header = "Authorization: Bearer %s"\\n' "$${RUNNER_ENV.GIT_CREDENTIAL_TOKEN}" | curl -q --fail --silent --max-time 30 -X POST --data-raw "$ask" -K - '${asked}' || true;`,
    "}; f",
  ].join(" ");
}

function configEnv(entries: readonly (readonly [string, string])[]): Record<string, string> {
  return Object.fromEntries([
    [GIT_CONFIG_ENV.COUNT, String(entries.length)],
    ...entries.flatMap(([key, value], at) => [
      [`${GIT_CONFIG_ENV.KEY}${at}`, key],
      [`${GIT_CONFIG_ENV.VALUE}${at}`, value],
    ]),
  ]);
}

export function boxRunnerEnv(
  helper: BoxHelper,
  proxyToken: Redacted.Redacted<string>,
  proxied: readonly string[] = [],
) {
  const proxy = new URL(GIT_PROXY_PATH, helper.url).href;

  return {
    ...configEnv([
      [`url.${proxy}.pushInsteadOf`, GITHUB_ORIGIN],
      [`http.${proxy}.extraHeader`, `Authorization: Bearer ${Redacted.value(proxyToken)}`],
      [HELPER_KEY, ""],
      [HELPER_KEY, `cache --timeout=${READ_CACHE_SECONDS}`],
      [HELPER_KEY, readHelperCommand(helper.url)],
      [HTTP_PATH_KEY, "true"],
      ["push.negotiate", "true"],
      [`http.${proxy}.postBuffer`, String(PROXY_POST_BUFFER_BYTES)],
      ...proxied.map(
        (repository) =>
          [`url.${proxy}${repository}.insteadOf`, `${GITHUB_ORIGIN}${repository}`] as const,
      ),
    ]),
    [RUNNER_ENV.GIT_CREDENTIAL_URL]: helper.url,
    [RUNNER_ENV.GIT_CREDENTIAL_TOKEN]: Redacted.value(helper.token),
  };
}

function helperScript(url: string): string {
  return [
    '[ "$1" = get ] || exit 0',
    `answer="$(curl --fail --silent --max-time 30 --header @"$HOME/${GITHUB_HOME_FILE.BOX_TOKEN}" --data-binary @- '${url}')" || exit 0`,
    "printf '%s\\n' \"$answer\"",
    sealHonored(
      `printf '%s\\n' "$answer" | sed -n 's/^password=//p' | timeout ${CREDENTIAL_BARRIER.WRITER_SECONDS} gh auth login --hostname ${GITHUB_HOST} --git-protocol https --with-token > /dev/null 2>&1`,
    ),
    "exit 0",
    "",
  ].join("\n");
}

function removed(path: string): GitHubCredentialFile {
  return { path, contents: undefined };
}

export function githubCredentialSetup(
  credential: RepositoryCredential | undefined,
  helper: BoxHelper | undefined,
): GitHubCredentialSetup {
  const retired = RETIRED_HOME_FILES.map(removed);

  if (credential === undefined) {
    return {
      files: [...Object.values(GITHUB_HOME_FILE).map(removed), ...retired],
      mode: GITHUB_SETUP_MODE.NONE,
    };
  }

  const login = {
    path: GITHUB_HOME_FILE.GH_LOGIN,
    contents: Redacted.make(String(Redacted.value(credential.token))),
  };

  if (helper === undefined) {
    return {
      files: [
        removed(GITHUB_HOME_FILE.HELPER),
        removed(GITHUB_HOME_FILE.BOX_TOKEN),
        login,
        ...retired,
      ],
      mode: GITHUB_SETUP_MODE.LOGIN,
    };
  }

  return {
    files: [
      { path: GITHUB_HOME_FILE.HELPER, contents: Redacted.make(helperScript(helper.url)) },
      {
        path: GITHUB_HOME_FILE.BOX_TOKEN,
        contents: Redacted.make(`Authorization: Bearer ${Redacted.value(helper.token)}\n`),
      },
      login,
      ...retired,
    ],
    mode: GITHUB_SETUP_MODE.HELPER,
  };
}

export function githubHeaderFiles(
  credentials: readonly RepositoryCredential[],
): readonly GitHubCredentialFile[] {
  const [first, ...others] = credentials;

  if (first === undefined) return RETIRED_HOME_FILES.map(removed);

  return [
    { path: HEADER_HOME_FILE.TOKEN, contents: Redacted.make(Redacted.value(first.token)) },
    {
      path: HEADER_HOME_FILE.GIT_CONFIG,
      contents: configFile([agentScope(first), ...others.map(heldToOwner)]),
    },
  ];
}

export function githubCredentialAnswer(
  credential: RepositoryCredential,
  path: string | undefined,
): string | undefined {
  if (credential.access.kind === GITHUB_ACCESS.TOKEN) {
    const held = `${credential.fullName}.git`.toLowerCase();

    if (path?.toLowerCase() !== held) return undefined;
  }

  return `username=${gitUsername(credential.access)}\npassword=${Redacted.value(credential.token)}\n`;
}
