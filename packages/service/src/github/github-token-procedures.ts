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
import { createRateBrake, RATE_BRAKE_BUCKET } from "../http/rate-brake.js";
import { accountMiddleware, hosted, keyRingMiddleware } from "../orpc/base.js";
import { GitHubApp } from "./github-app.js";

const SAVE_BRAKE = {
  bucket: RATE_BRAKE_BUCKET.GITHUB_TOKEN_SAVE,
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
  userId: string,
  ring: KeyRing,
  rejected?: GitHubTokenRejection,
) {
  const row = yield* hostedStoreOrUnavailable(readGitHubTokenRow(userId));

  return {
    token: row === undefined ? null : summaryOf(userId, ring, row),
    ...(rejected === undefined ? undefined : { rejected }),
  } satisfies GitHubTokenAnswer;
});

const rejectedToken = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  ring: KeyRing,
  rejection: GitHubTokenRejection,
) {
  yield* Effect.logWarning("a GitHub token was rejected", { rejection });
  yield* recordServerEvent(SERVER_EVENT.GITHUB_TOKEN_REJECT, { userId }, { rejection });

  return yield* tokenAnswer(userId, ring, rejection);
});

export function githubTokenProcedures(seams: GitHubTokenProcedureSeams) {
  const brake = createRateBrake(SAVE_BRAKE);

  const held = hosted.githubToken
    .use(accountMiddleware(seams.resolveUserId))
    .use(keyRingMiddleware);

  return {
    read: held.read.effect(function* ({ context }) {
      return yield* tokenAnswer(context.userId, context.ring);
    }),

    save: held.save.effect(function* ({ context, input }) {
      const { userId, ring } = context;
      const token = Redacted.make(input.token);

      if (!(yield* brake.check(userId))) {
        return yield* rejectedToken(userId, ring, GITHUB_TOKEN_REJECTION.TOO_MANY_TRIES);
      }

      const checked = yield* checkGitHubToken(token);

      if (Result.isFailure(checked)) return yield* rejectedToken(userId, ring, checked.failure);
      const now = yield* DateTime.nowAsDate;
      const facts = { hint: tokenHint(token), ...checked.success };
      yield* hostedStoreOrUnavailable(
        saveGitHubToken(userId, sealGitHubToken(ring, userId, token), facts, now),
      );
      yield* recordServerEvent(SERVER_EVENT.GITHUB_TOKEN_SAVE, { userId }, {});

      return yield* tokenAnswer(userId, ring);
    }),

    remove: held.remove.effect(function* ({ context }) {
      yield* hostedStoreOrUnavailable(removeGitHubToken(context.userId));

      return yield* tokenAnswer(context.userId, context.ring);
    }),
  };
}
