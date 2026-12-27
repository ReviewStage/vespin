import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Redacted } from "effect";
import type { GitHubTokenAccess } from "../github/github-app.js";
import { CREDENTIAL_BARRIER, SEAL_LIFTED, sealHonored } from "./credential-barrier.js";
import { type SecretEnv, secretEnv } from "./credential-folder.js";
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

const GH_LOGIN_FAILED_EXIT = 3;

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

export interface GitProxy {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

const PROXIED = "proxied";

export interface SandboxCredential extends Omit<RepositoryCredential, "access"> {
  readonly access:
    | { readonly kind: typeof GITHUB_ACCESS.APP }
    | { readonly kind: typeof PROXIED; readonly url: string };
}

export function sandboxCredentialOf(
  { token, fullName, access }: RepositoryCredential,
  proxy?: GitProxy,
): SandboxCredential | undefined {
  if (access.kind === GITHUB_ACCESS.APP) return { token, fullName, access };

  return proxy === undefined
    ? undefined
    : { token: proxy.token, fullName, access: { kind: PROXIED, url: proxy.url } };
}

export interface GitHubCredentialFile {
  readonly path: string;
  readonly contents: Redacted.Redacted<string> | undefined;
}

export interface BoxHelper {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

interface GitHubCredentialSetup {
  readonly files: readonly GitHubCredentialFile[];
  readonly mode: GitHubSetupMode;
}

interface HeaderScope {
  readonly url: string;
  readonly header: string;
  readonly insteadOf?: string;
}

function gitHeader({ token }: SandboxCredential): string {
  const basic = Buffer.from(`${APP_USERNAME}:${Redacted.value(token)}`).toString("base64");

  return `Authorization: Basic ${basic}`;
}

function repositoryUrl(fullName: string): string {
  return `${GITHUB_ORIGIN}${fullName}.git`;
}

function heldToRepository(credential: SandboxCredential): HeaderScope {
  const { access, fullName, token } = credential;
  const url = repositoryUrl(fullName);

  return access.kind === PROXIED
    ? {
        url: `${access.url}${fullName}.git`,
        header: `Authorization: Bearer ${Redacted.value(token)}`,
        insteadOf: url,
      }
    : { url, header: gitHeader(credential) };
}

function heldToOwner(credential: SandboxCredential): HeaderScope {
  if (credential.access.kind === PROXIED) return heldToRepository(credential);
  const [owner] = credential.fullName.split("/");

  return { url: `${GITHUB_ORIGIN}${owner}/`, header: gitHeader(credential) };
}

function agentScope(credential: SandboxCredential): HeaderScope {
  return credential.access.kind === PROXIED
    ? heldToRepository(credential)
    : { url: GITHUB_ORIGIN, header: gitHeader(credential) };
}

function gitConfigEnv(scopes: readonly HeaderScope[]): Record<string, string> {
  const entries = scopes.flatMap(({ url, header, insteadOf }) => {
    const key = `http.${url}.extraheader`;

    return [
      [key, ""],
      [key, header],
      ...(insteadOf === undefined ? [] : [[`url.${url}.insteadOf`, insteadOf] as const]),
    ] as const;
  });

  return configEnv(entries);
}

export function cloneCommandEnv(credentials: readonly SandboxCredential[]): SecretEnv {
  return secretEnv(gitConfigEnv(credentials.map(heldToRepository)));
}

function configFile(scopes: readonly HeaderScope[]): Redacted.Redacted<string> {
  return Redacted.make(
    scopes
      .map(({ url, header, insteadOf }) =>
        [
          `[http "${url}"]\n\textraheader =\n\textraheader = ${header}\n`,
          insteadOf === undefined ? "" : `[url "${url}"]\n\tinsteadOf = ${insteadOf}\n`,
        ].join(""),
      )
      .join(""),
  );
}

export function cloneConfigFile(
  credentials: readonly SandboxCredential[],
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

export function githubCommandEnv(credential: SandboxCredential | undefined): SecretEnv {
  if (credential === undefined) return secretEnv({});

  return secretEnv({
    ...gitConfigEnv([agentScope(credential)]),
    ...(credential.access.kind === PROXIED
      ? undefined
      : { [GH_TOKEN_ENV]: Redacted.value(credential.token) }),
  });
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

export function gitProxyUrl(origin: string): string {
  return new URL(GIT_PROXY_PATH, origin).href;
}

export function boxRunnerEnv(
  helper: BoxHelper,
  proxyToken: Redacted.Redacted<string>,
  proxied: readonly string[] = [],
): SecretEnv {
  const proxy = gitProxyUrl(helper.url);

  return secretEnv({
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
  });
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
  credential: SandboxCredential | undefined,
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
  credentials: readonly SandboxCredential[],
): readonly GitHubCredentialFile[] {
  const [first, ...others] = credentials;

  if (first === undefined) return RETIRED_HOME_FILES.map(removed);
  const app = credentials.find(({ access }) => access.kind === GITHUB_ACCESS.APP);

  return [
    {
      path: HEADER_HOME_FILE.TOKEN,
      contents: app === undefined ? undefined : Redacted.make(Redacted.value(app.token)),
    },
    {
      path: HEADER_HOME_FILE.GIT_CONFIG,
      contents: configFile([agentScope(first), ...others.map(heldToOwner)]),
    },
  ];
}

export function githubCredentialAnswer({ token }: SandboxCredential): string {
  return `username=${APP_USERNAME}\npassword=${Redacted.value(token)}\n`;
}
