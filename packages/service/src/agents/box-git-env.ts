import type { Agent } from "@repo/database/models/agent-store";
import { Effect, Option } from "effect";
import { memberTokenRepositories } from "../github/workspace-repository.js";
import { boxRunnerEnv } from "./github-credential.js";
import {
  type BoxClaims,
  boxGitCredential,
  boxGitCredentialKey,
  boxGitProxyToken,
} from "./sandbox-git-credential-token.js";

export const boxGitEnv = (claims: BoxClaims, agent: Agent | undefined) =>
  Effect.gen(function* () {
    const helper = yield* boxGitCredential(claims);
    const key = yield* boxGitCredentialKey;

    if (helper === undefined || Option.isNone(key)) return undefined;
    const proxied = agent === undefined ? [] : yield* memberTokenRepositories(agent);

    return boxRunnerEnv(helper, boxGitProxyToken(key.value, claims), proxied);
  });
