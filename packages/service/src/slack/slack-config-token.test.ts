import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import {
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "@repo/database/models/slack-config-token-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Option, Redacted, Result } from "effect";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import {
  SLACK_CONFIG_TOKEN_UNUSABLE,
  SlackConfigTokenUnusable,
  usableConfigToken,
} from "./slack-config-token.js";

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${Buffer.alloc(32, 5).toString("base64")}`)),
);

const STORED_ACCESS = "config-access-fixture";
const STORED_REFRESH = "config-refresh-fixture";
const ROTATED_ACCESS = "config-access-rotated-fixture";
const ROTATED_REFRESH = "config-refresh-rotated-fixture";
const ROTATED_EXP_SECONDS = 43_200;

function slackApi(refusal?: string) {
  const heard: Record<string, string>[] = [];

  const layer = fakeHttpClientLayer(async (url, init) => {
    assert.equal(url, "https://slack.com/api/tooling.tokens.rotate");
    const form = Object.fromEntries(new URLSearchParams(await new Response(init.body).text()));
    heard.push(form);

    if (refusal !== undefined) return Response.json({ ok: false, error: refusal });

    return Response.json({
      ok: true,
      token: ROTATED_ACCESS,
      refresh_token: ROTATED_REFRESH,
      team_id: "T0001",
      user_id: "U0001",
      iat: 0,
      exp: ROTATED_EXP_SECONDS,
    });
  });

  return { layer, heard };
}

const memberWithToken = (accessTokenExpiresAt: Date) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const organizationId = yield* openWorkspace(userId);
    yield* linkSlackInstallation({
      organizationId,
      teamId: "T0001",
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId,
    });

    yield* saveSlackConfigToken(ring, yield* memberDb(userId), {
      workspaceId: organizationId,
      accessToken: Redacted.make(STORED_ACCESS),
      refreshToken: Redacted.make(STORED_REFRESH),
      accessTokenExpiresAt,
    });

    return { organizationId, userId };
  });

it.layer(getTestDB())("a member's usable Slack config token", (it) => {
  it.effect("rotates a token about to expire once, keeps both new tokens, then reuses it", () =>
    Effect.gen(function* () {
      const { organizationId, userId } = yield* memberWithToken(new Date(60_000));
      const slack = slackApi();

      const first = yield* usableConfigToken(ring, yield* memberDb(userId), organizationId).pipe(
        Effect.provide(slack.layer),
      );

      const second = yield* usableConfigToken(ring, yield* memberDb(userId), organizationId).pipe(
        Effect.provide(slack.layer),
      );

      assert.deepEqual(slack.heard, [{ refresh_token: STORED_REFRESH }]);
      assert.equal(Redacted.value(first), ROTATED_ACCESS);
      assert.equal(Redacted.value(second), ROTATED_ACCESS);

      const stored = Option.getOrThrow(
        yield* slackConfigTokenOf(ring, yield* memberDb(userId), organizationId),
      );

      assert.equal(Redacted.value(stored.refreshToken), ROTATED_REFRESH);
      assert.deepEqual(stored.accessTokenExpiresAt, new Date(ROTATED_EXP_SECONDS * 1000));
    }),
  );

  it.effect.each([
    ["invalid_refresh_token", SLACK_CONFIG_TOKEN_UNUSABLE.REFUSED],
    ["ratelimited", SLACK_CONFIG_TOKEN_UNUSABLE.UNANSWERED],
  ] as const)("answers Slack's %s as %s", ([refusal, reason]) =>
    Effect.gen(function* () {
      const { organizationId, userId } = yield* memberWithToken(new Date(60_000));

      const db = yield* memberDb(userId);
      let failure: unknown;

      const seen = yield* sentTelemetry(
        usableConfigToken(ring, db, organizationId).pipe(
          Effect.provide(slackApi(refusal).layer),
          Effect.flip,
          Effect.flatMap((failed) =>
            Effect.sync(() => {
              failure = failed;
            }),
          ),
        ),
      );

      assert.deepEqual(failure, new SlackConfigTokenUnusable({ reason }));
      assert.deepEqual(
        seen.metrics("app.rate_limit.rejected"),
        refusal === "ratelimited" ? [{ value: 1, attributes: { scope: "slack" } }] : [],
      );
      assert.ok(!seen.text.includes(STORED_REFRESH));
    }),
  );
});
