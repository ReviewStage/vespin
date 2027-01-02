import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  type GitHubTokenRow,
  readGitHubTokenRow,
  removeGitHubToken,
  saveGitHubToken,
} from "@repo/database/models/github-token-store";
import {
  githubTokenOpens,
  type KeyRing,
  sealGitHubToken,
} from "@repo/database/models/provider-key-seal";
import { hostedOperations } from "@repo/features/contract";
import {
  GITHUB_TOKEN_REJECTION,
  GITHUB_TOKEN_STATUS,
  type GitHubTokenAnswer,
  type GitHubTokenRejection,
  type GitHubTokenSummary,
} from "@repo/features/github-token-wire";
import { CLASSIC_TOKEN_PREFIX, formatRefusal } from "@repo/github";
import { DateTime, Duration, Effect, Redacted, Result } from "effect";
import { recordServerEvent, SERVER_EVENT } from "../events/server-events.js";
import { hostedStoreOrUnavailable, type UserIdResolver } from "../http/http-effect.js";
import { createRateBrake } from "../http/rate-brake.js";
import { RATE_LIMIT_SCOPE } from "../observability/rejections.js";
import { accountMiddleware, hosted, hostedKeyRing } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
import { GitHubApp } from "./github-app.js";

const SAVE_BRAKE = {
  scope: RATE_LIMIT_SCOPE.GITHUB_TOKEN_SAVE,
  windowMs: Duration.toMillis(Duration.hours(1)),
  maxRequestsPerWindow: 10,
  maxTrackedUsers: 10_000,
} as const;

const CHECK_TIMEOUT = Duration.seconds(10);

const HINT_TAIL_CHARS = 4;

export interface GitHubTokenProcedureSeams {
  resolveUserId: UserIdResolver;
}

function tokenHint(token: Redacted.Redacted<string>): string {
  const revealed = Redacted.value(token);
  const prefix = revealed.startsWith(CLASSIC_TOKEN_PREFIX) ? CLASSIC_TOKEN_PREFIX : "";

  return `${prefix}…${revealed.slice(-HINT_TAIL_CHARS)}`;
}

const checkGitHubToken = (token: Redacted.Redacted<string>) => {
  const unkept = formatRefusal(token);

  if (unkept !== undefined) return Effect.succeed(Result.fail<GitHubTokenRejection>(unkept));

  return Effect.flatMap(GitHubApp, (app) =>
    app.checkMemberToken(token).pipe(
      Effect.timeout(CHECK_TIMEOUT),
      Effect.orElseSucceed(() =>
        Result.fail<GitHubTokenRejection>(GITHUB_TOKEN_REJECTION.UNREACHABLE),
      ),
    ),
  );
};

function summaryOf(userId: string, ring: KeyRing, row: GitHubTokenRow): GitHubTokenSummary {
  const readable = githubTokenOpens(ring, userId, row);

  return {
    login: row.githubLogin,
    hint: row.hint,
    status: readable ? row.status : GITHUB_TOKEN_STATUS.UNREADABLE,
    statusAt: row.statusAt.getTime(),
    addedAt: row.createdAt.getTime(),
    expiresAt: row.expiresAt?.getTime() ?? null,
  };
}

const tokenAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  ring: KeyRing,
  rejected?: GitHubTokenRejection,
) {
  const row = yield* hostedStoreOrUnavailable(readGitHubTokenRow(db));

  return {
    token: row === undefined ? null : summaryOf(db.userId, ring, row),
    ...(rejected === undefined ? undefined : { rejected }),
  } satisfies GitHubTokenAnswer;
});

const rejectedToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  ring: KeyRing,
  rejection: GitHubTokenRejection,
) {
  yield* Effect.logWarning("a GitHub token was rejected", { rejection });
  yield* recordServerEvent(SERVER_EVENT.GITHUB_TOKEN_REJECT, { userId: db.userId }, { rejection });

  return yield* tokenAnswer(db, ring, rejection);
});

export function githubTokenProcedures(seams: GitHubTokenProcedureSeams) {
  const brake = createRateBrake(SAVE_BRAKE);

  const resource = hosted.githubToken.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    read: handle(hostedOperations["githubToken.read"], function* ({ db }) {
      const ring = yield* hostedKeyRing;

      return yield* tokenAnswer(db, ring);
    }),

    save: handle(hostedOperations["githubToken.save"], function* ({ input, userId, db }) {
      const ring = yield* hostedKeyRing;
      const token = Redacted.make(input.token);

      if (!(yield* brake.check(userId))) {
        return yield* rejectedToken(db, ring, GITHUB_TOKEN_REJECTION.TOO_MANY_TRIES);
      }

      const checked = yield* checkGitHubToken(token);

      if (Result.isFailure(checked)) return yield* rejectedToken(db, ring, checked.failure);
      const now = yield* DateTime.nowAsDate;
      const facts = { hint: tokenHint(token), ...checked.success };
      yield* hostedStoreOrUnavailable(
        saveGitHubToken(db, sealGitHubToken(ring, userId, token), facts, now),
      );
      yield* recordServerEvent(SERVER_EVENT.GITHUB_TOKEN_SAVE, { userId }, {});

      return yield* tokenAnswer(db, ring);
    }),

    remove: handle(hostedOperations["githubToken.remove"], function* ({ db }) {
      const ring = yield* hostedKeyRing;
      yield* hostedStoreOrUnavailable(removeGitHubToken(db));

      return yield* tokenAnswer(db, ring);
    }),
  });
}
