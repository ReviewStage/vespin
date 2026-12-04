import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Redacted } from "effect";
import type { GitHubTokenAccess } from "../github/github-app.js";

const GITHUB_ORIGIN = "https://github.com/";

const APP_USERNAME = "x-access-token";

const GIT_CONFIG_ENV = {
  COUNT: "GIT_CONFIG_COUNT",
  KEY: "GIT_CONFIG_KEY_",
  VALUE: "GIT_CONFIG_VALUE_",
} as const;

const GH_TOKEN_ENV = "GH_TOKEN";

const INCLUDE_PATH = "include.path";

const GITHUB_HOME_FILE = {
  TOKEN: ".config/vespin/github-token",
  GIT_CONFIG: ".config/vespin/github.gitconfig",
} as const;

export interface RepositoryCredential {
  readonly token: Redacted.Redacted;
  readonly fullName: string;
  readonly access: GitHubTokenAccess;
}

interface GitHubCredentialFile {
  readonly path: string;
  readonly contents: Redacted.Redacted<string> | undefined;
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

  return Object.fromEntries([
    [GIT_CONFIG_ENV.COUNT, String(entries.length)],
    ...entries.flatMap(([key, value], at) => [
      [`${GIT_CONFIG_ENV.KEY}${at}`, key],
      [`${GIT_CONFIG_ENV.VALUE}${at}`, value],
    ]),
  ]);
}

export function cloneCommandEnv(
  credentials: readonly RepositoryCredential[],
): Record<string, string> {
  return gitConfigEnv(credentials.map(heldToRepository));
}

export function cloneConfigFile(
  credentials: readonly RepositoryCredential[],
): Redacted.Redacted<string> {
  return Redacted.make(
    credentials
      .map(heldToRepository)
      .map(({ url, header }) => `[http "${url}"]\n\textraheader =\n\textraheader = ${header}\n`)
      .join(""),
  );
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

export function githubSecrets(credential: RepositoryCredential): readonly string[] {
  return [Redacted.value(credential.token), gitHeader(credential)];
}

export function githubCredentialFiles(
  credential: RepositoryCredential | undefined,
): readonly GitHubCredentialFile[] {
  if (credential === undefined) {
    return [
      { path: GITHUB_HOME_FILE.TOKEN, contents: undefined },
      { path: GITHUB_HOME_FILE.GIT_CONFIG, contents: undefined },
    ];
  }

  const { url, header } = agentScope(credential);

  return [
    { path: GITHUB_HOME_FILE.TOKEN, contents: Redacted.make(Redacted.value(credential.token)) },
    {
      path: GITHUB_HOME_FILE.GIT_CONFIG,
      contents: Redacted.make(`[http "${url}"]\n\textraheader = ${header}\n`),
    },
  ];
}
