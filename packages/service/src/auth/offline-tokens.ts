import { createHash } from "node:crypto";
import type { AuthContext, BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { Schema } from "effect";

const TOKEN_PATH = "/oauth2/token";

const REFRESH_GRANT = "refresh_token";

const OFFLINE_ACCESS = "offline_access";

const isRefreshAnswer = Schema.is(
  Schema.Struct({ refresh_token: Schema.NonEmptyString, scope: Schema.String }),
);

const isRefreshRow = Schema.is(Schema.Struct({ id: Schema.NonEmptyString }));

function storedRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

async function unbindFromSession(context: AuthContext, storedToken: string): Promise<void> {
  const refresh = await context.adapter.findOne({
    model: "oauthRefreshToken",
    where: [{ field: "token", value: storedToken }],
  });

  if (!isRefreshRow(refresh)) return;

  await context.adapter.update({
    model: "oauthRefreshToken",
    where: [{ field: "id", value: refresh.id }],
    update: { sessionId: null },
  });

  await context.adapter.updateMany({
    model: "oauthAccessToken",
    where: [{ field: "refreshId", value: refresh.id }],
    update: { sessionId: null },
  });
}

const unbindRefreshedTokens = createAuthMiddleware(async (ctx) => {
  const answered = ctx.context.returned;

  if (ctx.body?.grant_type !== REFRESH_GRANT || !isRefreshAnswer(answered)) return;

  if (!answered.scope.split(" ").includes(OFFLINE_ACCESS)) return;
  await unbindFromSession(ctx.context, storedRefreshToken(answered.refresh_token));
});

export const OFFLINE_TOKEN_ROTATION = { refreshTokenReuseInterval: 60 } as const;

export const offlineTokensOutliveSession = () =>
  ({
    id: "offline-tokens-outlive-session",
    hooks: {
      after: [
        {
          matcher: (context) => context.path === TOKEN_PATH,
          handler: unbindRefreshedTokens,
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
