import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readGitHubTokenRow, setGitHubTokenStatus } from "@repo/database/models/github-token-store";
import { openGitHubToken, parseKeyRing } from "@repo/database/models/provider-key-seal";
import type { TaskStoreEffect, TaskStoreFailure } from "@repo/database/models/task-store";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import {
  GitHubMemberTokens,
  GitHubMemberTokensUnavailable,
  MEMBER_TOKEN_ABSENCE,
  type MemberTokenAbsence,
} from "@repo/github";
import { DateTime, Effect, type Redacted, Result } from "effect";
import { HostedEnvironment } from "../environment.js";

export interface MemberGitHubToken {
  readonly token: Redacted.Redacted<string>;
  readonly githubUserId: string;
  readonly githubLogin: string;
  readonly markInvalid: TaskStoreEffect<void>;
}

export function memberGitHubToken(
  userId: string,
): Effect.Effect<
  Result.Result<MemberGitHubToken, MemberTokenAbsence>,
  TaskStoreFailure,
  DatabaseServices | HostedEnvironment
> {
  return Effect.gen(function* () {
    const environment = yield* HostedEnvironment;

    return yield* openMemberGitHubToken(environment.providerKeyEncryptionKeys, userId);
  });
}

function openMemberGitHubToken(
  configured: Redacted.Redacted | undefined,
  userId: string,
): Effect.Effect<
  Result.Result<MemberGitHubToken, MemberTokenAbsence>,
  TaskStoreFailure,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const row = yield* readGitHubTokenRow(db);

    if (row === undefined) return Result.fail(MEMBER_TOKEN_ABSENCE.NONE);

    if (row.status === GITHUB_TOKEN_STATUS.INVALID)
      return Result.fail(MEMBER_TOKEN_ABSENCE.INVALID);
    const ring = parseKeyRing(configured);

    if (Result.isFailure(ring)) {
      return Result.fail(MEMBER_TOKEN_ABSENCE.UNREADABLE);
    }

    const opened = openGitHubToken(ring.success, userId, row);

    if (Result.isFailure(opened)) return Result.fail(MEMBER_TOKEN_ABSENCE.UNREADABLE);

    return Result.succeed({
      token: opened.success,
      githubUserId: row.githubUserId,
      githubLogin: row.githubLogin,
      markInvalid: Effect.flatMap(DateTime.nowAsDate, (now) =>
        setGitHubTokenStatus(db, row.sealedToken, GITHUB_TOKEN_STATUS.INVALID, now),
      ),
    });
  });
}

export function memberTokensOver(configured: Redacted.Redacted | undefined) {
  return Effect.map(Effect.context<DatabaseServices>(), (store) => {
    const unavailable = <A>(effect: Effect.Effect<A, TaskStoreFailure, DatabaseServices>) =>
      effect.pipe(
        Effect.provideContext(store),
        Effect.mapError((cause) => new GitHubMemberTokensUnavailable({ cause })),
      );

    return GitHubMemberTokens.of({
      token: (member) =>
        unavailable(
          Effect.map(
            openMemberGitHubToken(configured, member),
            Result.map((held) => ({ ...held, markInvalid: unavailable(held.markInvalid) })),
          ),
        ),
    });
  });
}
