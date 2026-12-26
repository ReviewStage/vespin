import type { Agent } from "@repo/database/models/agent-store";
import { Effect, Option, type Redacted } from "effect";
import { HostedEnvironment } from "../environment.js";
import { proxiedRepositoryNames } from "../github/workspace-repository.js";
import { refusedBy } from "./coder-host/checkout.js";
import {
  type AppCredential,
  boxRunnerEnv,
  type GitProxy,
  gitProxyUrl,
  type ProxiedRepository,
  type SandboxCredential,
} from "./github-credential.js";
import {
  type BoxClaims,
  boxGitCredential,
  boxGitCredentialKey,
  boxGitProxyToken,
  type SeedClaims,
  seedGitProxyToken,
} from "./sandbox-git-credential-token.js";

const gitProxyUnder = (signed: (key: Redacted.Redacted<string>) => Redacted.Redacted<string>) =>
  Effect.gen(function* (): Effect.fn.Return<GitProxy | undefined, never, HostedEnvironment> {
    const { deploymentOrigin: origin } = yield* HostedEnvironment;
    const key = yield* boxGitCredentialKey;

    return origin === undefined || Option.isNone(key)
      ? undefined
      : { url: gitProxyUrl(origin), token: signed(key.value) };
  });

export const boxGitProxy = (claims: BoxClaims) =>
  gitProxyUnder((key) => boxGitProxyToken(key, claims));

export const seedGitProxy = (claims: SeedClaims) =>
  gitProxyUnder((key) => seedGitProxyToken(key, claims));

export const boxProxiedRepositories = (claims: BoxClaims, agent: Agent) =>
  Effect.gen(function* () {
    const names = yield* proxiedRepositoryNames(agent);

    if (names.length === 0) return [];
    const proxy = yield* boxGitProxy(claims);

    if (proxy === undefined) {
      yield* Effect.logWarning(
        "a sandbox reaches no repository held on a member's token: the deployment has no git proxy",
      );

      return [];
    }

    return names.map((fullName): ProxiedRepository => ({ fullName, proxy }));
  });

export const withProxiedRepositories = <E, R>(
  { session, name, running }: BoxClaims,
  agent: Agent,
  credentials: Effect.Effect<readonly AppCredential[], E, R>,
) =>
  Effect.zipWith(
    credentials,
    boxProxiedRepositories({ session, name, running }, agent).pipe(Effect.mapError(refusedBy)),
    (held, proxied): readonly SandboxCredential[] => [...held, ...proxied],
  );

export const boxGitEnv = (claims: BoxClaims, agent: Agent | undefined) =>
  Effect.gen(function* () {
    const helper = yield* boxGitCredential(claims);
    const proxy = yield* boxGitProxy(claims);

    if (helper === undefined || proxy === undefined) return undefined;
    const proxied = agent === undefined ? [] : yield* boxProxiedRepositories(claims, agent);

    return boxRunnerEnv(helper, proxy, proxied);
  });
