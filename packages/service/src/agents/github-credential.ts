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

export interface GitHubCredentialFile {
  readonly path: string;
  readonly contents: Redacted.Redacted<string> | undefined;
}

export interface BoxHelper {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

export interface AppCredential extends RepositoryCredential {
  readonly access: Extract<GitHubTokenAccess, { readonly kind: typeof GITHUB_ACCESS.APP }>;
}

export interface GitProxy {
  readonly url: string;
  readonly token: Redacted.Redacted<string>;
}

export interface ProxiedRepository {
  readonly fullName: string;
  readonly proxy: GitProxy;
}

export type SandboxCredential = AppCredential | ProxiedRepository;

function isProxied(credential: SandboxCredential): credential is ProxiedRepository {
  return "proxy" in credential;
}

function isApp(credential: SandboxCredential): credential is AppCredential {
  return !isProxied(credential);
}

export function appCredentialOf({
  token,
  fullName,
  access,
}: RepositoryCredential): AppCredential | undefined {
  return access.kind === GITHUB_ACCESS.APP ? { token, fullName, access } : undefined;
}

export function sandboxCredentialOf(
  credential: RepositoryCredential,
  proxy: GitProxy | undefined,
): SandboxCredential | undefined {
  const { fullName } = credential;

  return appCredentialOf(credential) ?? (proxy === undefined ? undefined : { fullName, proxy });
}

interface GitHubCredentialSetup {
  readonly files: readonly GitHubCredentialFile[];
  readonly mode: GitHubSetupMode;
}

interface ConfigSection {
  readonly name: "http" | "url";
  readonly url: string;
  readonly values: readonly (readonly [string, string])[];
}

function headerSection(url: string, header: string): ConfigSection {
  return {
    name: "http",
    url,
    values: [
      ["extraheader", ""],
      ["extraheader", header],
    ],
  };
}

function gitHeader({ token }: AppCredential): string {
  const basic = Buffer.from(`${APP_USERNAME}:${Redacted.value(token)}`).toString("base64");

  return `Authorization: Basic ${basic}`;
}

function proxySections({ fullName, proxy }: ProxiedRepository): readonly ConfigSection[] {
  const header = headerSection(proxy.url, `Authorization: Bearer ${Redacted.value(proxy.token)}`);

  return [
    {
      ...header,
      values: [...header.values, ["postBuffer", String(PROXY_POST_BUFFER_BYTES)]],
    },
    {
      name: "url",
      url: `${proxy.url}${fullName}`,
      values: [["insteadOf", `${GITHUB_ORIGIN}${fullName}`]],
    },
  ];
}

function keptOnGitHub({ fullName }: AppCredential): ConfigSection {
  const url = `${GITHUB_ORIGIN}${fullName}.git`;

  return { name: "url", url, values: [["insteadOf", url]] };
}

function heldToRepository(credential: SandboxCredential): readonly ConfigSection[] {
  return isProxied(credential)
    ? proxySections(credential)
    : [headerSection(`${GITHUB_ORIGIN}${credential.fullName}.git`, gitHeader(credential))];
}

function heldToOwner(credential: AppCredential): ConfigSection {
  const [owner] = credential.fullName.split("/");

  return headerSection(`${GITHUB_ORIGIN}${owner}/`, gitHeader(credential));
}

function heldToGitHub(credential: AppCredential): ConfigSection {
  return headerSection(GITHUB_ORIGIN, gitHeader(credential));
}

function sectionsEnv(sections: readonly ConfigSection[]): Record<string, string> {
  return configEnv(
    sections.flatMap(({ name, url, values }) =>
      values.map(([key, value]) => [`${name}.${url}.${key}`, value] as const),
    ),
  );
}

export function cloneCommandEnv(credential: SandboxCredential): Record<string, string> {
  return sectionsEnv(heldToRepository(credential));
}

function configFile(sections: readonly ConfigSection[]): Redacted.Redacted<string> {
  return Redacted.make(
    sections
      .map(({ name, url, values }) =>
        [
          `[${name} "${url}"]\n`,
          ...values.map(([key, value]) => `\t${key} =${value === "" ? "" : ` ${value}`}\n`),
        ].join(""),
      )
      .join(""),
  );
}

export function cloneConfigFile(
  credentials: readonly SandboxCredential[],
): Redacted.Redacted<string> {
  return configFile([
    ...credentials.flatMap(heldToRepository),
    ...credentials.flatMap((each) => (isApp(each) ? [keptOnGitHub(each)] : [])),
  ]);
}

export function includedConfigEnv(path: string) {
  return {
    [GIT_CONFIG_ENV.COUNT]: "1",
    [`${GIT_CONFIG_ENV.KEY}0`]: INCLUDE_PATH,
    [`${GIT_CONFIG_ENV.VALUE}0`]: path,
  };
}

export function githubCommandEnv(credentials: readonly SandboxCredential[]) {
  const app = credentials.find(isApp);

  return {
    ...sectionsEnv([
      ...(app === undefined ? [] : [heldToGitHub(app)]),
      ...credentials.filter(isProxied).flatMap(proxySections),
    ]),
    ...(app === undefined ? undefined : { [GH_TOKEN_ENV]: Redacted.value(app.token) }),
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

export function gitProxyUrl(origin: string): string {
  return new URL(GIT_PROXY_PATH, origin).href;
}

export function boxRunnerEnv(
  helper: BoxHelper,
  proxy: GitProxy,
  proxied: readonly ProxiedRepository[] = [],
) {
  return {
    ...configEnv([
      [`url.${proxy.url}.pushInsteadOf`, GITHUB_ORIGIN],
      [`http.${proxy.url}.extraHeader`, `Authorization: Bearer ${Redacted.value(proxy.token)}`],
      [HELPER_KEY, ""],
      [HELPER_KEY, `cache --timeout=${READ_CACHE_SECONDS}`],
      [HELPER_KEY, readHelperCommand(helper.url)],
      [HTTP_PATH_KEY, "true"],
      ["push.negotiate", "true"],
      [`http.${proxy.url}.postBuffer`, String(PROXY_POST_BUFFER_BYTES)],
      ...proxied.map(
        ({ fullName }) =>
          [`url.${proxy.url}${fullName}.insteadOf`, `${GITHUB_ORIGIN}${fullName}`] as const,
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
  credential: AppCredential | undefined,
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
  if (credentials.length === 0) return RETIRED_HOME_FILES.map(removed);
  const [first, ...others] = credentials.filter(isApp);

  return [
    {
      path: HEADER_HOME_FILE.TOKEN,
      contents: first === undefined ? undefined : Redacted.make(Redacted.value(first.token)),
    },
    {
      path: HEADER_HOME_FILE.GIT_CONFIG,
      contents: configFile([
        ...(first === undefined ? [] : [heldToGitHub(first)]),
        ...others.map(heldToOwner),
        ...credentials.filter(isProxied).flatMap(proxySections),
      ]),
    },
  ];
}

export function githubCredentialAnswer({ token }: AppCredential): string {
  return `username=${APP_USERNAME}\npassword=${Redacted.value(token)}\n`;
}
