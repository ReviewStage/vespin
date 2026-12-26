import type { Agent } from "@repo/database/models/agent-store";
import { Effect, Option, type Redacted } from "effect";
import { HostedEnvironment } from "../environment.js";
import { agentMember, memberTokenRepositories } from "../github/workspace-repository.js";
import {
  boxRunnerEnv,
  gitProxyUrl,
  type RepositoryCredential,
  sandboxCredentialOf,
} from "./github-credential.js";
import {
  type BoxClaims,
  boxGitCredential,
  boxGitCredentialKey,
  boxGitProxyToken,
  seedGitProxyToken,
} from "./sandbox-git-credential-token.js";

const sandboxCredentials =
  <Claims>(sign: (key: Redacted.Redacted<string>, claims: Claims) => Redacted.Redacted<string>) =>
  (claims: Claims, credentials: readonly RepositoryCredential[]) =>
    Effect.gen(function* () {
      const { deploymentOrigin: origin } = yield* HostedEnvironment;
      const key = yield* boxGitCredentialKey;

      const proxy =
        origin === undefined || Option.isNone(key)
          ? undefined
          : { url: gitProxyUrl(origin), token: sign(key.value, claims) };

      return credentials.flatMap((each) => sandboxCredentialOf(each, proxy) ?? []);
    });

export const boxCredentials = sandboxCredentials(boxGitProxyToken);

export const seedCredentials = sandboxCredentials(seedGitProxyToken);

export const boxGitEnv = (claims: BoxClaims, agent: Agent | undefined) =>
  Effect.gen(function* () {
    const helper = yield* boxGitCredential(claims);
    const key = yield* boxGitCredentialKey;

    if (helper === undefined || Option.isNone(key)) return undefined;
    const listed = agent === undefined ? [] : yield* memberTokenRepositories(agent);

    const own =
      agent?.repository != null && agentMember(agent) !== undefined ? [agent.repository] : [];

    return boxRunnerEnv(helper, boxGitProxyToken(key.value, claims), [...own, ...listed]);
  });
