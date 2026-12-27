import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { slackConfigToken } from "../../schemas/slack-config-token.js";
import {
  asMember,
  getTestDB,
  joinWorkspace,
  openAccount,
  openWorkspace,
} from "../../testing/index.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  removeSlackConfigToken,
  type SlackConfigToken,
  saveSlackConfigToken,
  slackConfigTokenOf,
} from "../slack-config-token-store.js";
import { linkSlackInstallation } from "../slack-installation-store.js";

const ACCESS_TOKEN = "config-access-token-fixture";
const REFRESH_TOKEN = "config-refresh-token-fixture";
const EXPIRES_AT = new Date("2026-12-08T12:00:00.000Z");

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
);

const openSlackWorkspace = (teamId: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const organizationId = yield* openWorkspace(userId);
    yield* linkSlackInstallation({
      organizationId,
      teamId,
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId,
    });

    return { userId, organizationId };
  });

const tokenOf = (workspaceId: string, access: string, refresh: string) => ({
  workspaceId,
  accessToken: Redacted.make(access),
  refreshToken: Redacted.make(refresh),
  accessTokenExpiresAt: EXPIRES_AT,
});

function plainOf(token: Option.Option<SlackConfigToken>) {
  return Option.map(token, ({ accessToken, refreshToken, ...rest }) => ({
    ...rest,
    accessToken: Redacted.value(accessToken),
    refreshToken: Redacted.value(refreshToken),
  }));
}

it.layer(getTestDB())("a member's Slack config token", (it) => {
  it.effect("is saved under the workspace's Slack team, replaced, read back, and removed", () =>
    Effect.gen(function* () {
      const { userId, organizationId } = yield* openSlackWorkspace("T0001");

      assert.equal(
        yield* saveSlackConfigToken(
          ring,
          yield* memberDb(userId),
          tokenOf(organizationId, "first", "first"),
        ),
        true,
      );
      assert.equal(
        yield* saveSlackConfigToken(
          ring,
          yield* memberDb(userId),
          tokenOf(organizationId, ACCESS_TOKEN, REFRESH_TOKEN),
        ),
        true,
      );

      assert.deepEqual(
        plainOf(yield* slackConfigTokenOf(ring, yield* memberDb(userId), organizationId)),
        Option.some({
          organizationId,
          userId,
          teamId: "T0001",
          accessToken: ACCESS_TOKEN,
          refreshToken: REFRESH_TOKEN,
          accessTokenExpiresAt: EXPIRES_AT,
        }),
      );

      const db = yield* Database;

      const stored = yield* db
        .select()
        .from(slackConfigToken)
        .where(eq(slackConfigToken.userId, userId));

      const atRest = JSON.stringify(stored);

      for (const token of [ACCESS_TOKEN, REFRESH_TOKEN]) {
        assert.equal(atRest.includes(token), false);
      }

      assert.equal(yield* removeSlackConfigToken(yield* memberDb(userId), organizationId), true);
      assert.equal(
        Option.isNone(yield* slackConfigTokenOf(ring, yield* memberDb(userId), organizationId)),
        true,
      );
    }),
  );

  it.effect("is kept only for a member of a workspace with Slack, and read only by its own", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0002");
      const theirs = yield* openSlackWorkspace("T0003");
      const colleague = yield* openAccount;
      yield* joinWorkspace(ours.organizationId, colleague);

      const unlinkedOwner = yield* openAccount;
      const unlinked = yield* openWorkspace(unlinkedOwner);

      const save = (organizationId: string, userId: string) =>
        asMember(userId, (db) =>
          saveSlackConfigToken(ring, db, tokenOf(organizationId, ACCESS_TOKEN, REFRESH_TOKEN)),
        );

      assert.equal(yield* save(unlinked, unlinkedOwner), false);
      assert.equal(yield* save(theirs.organizationId, ours.userId), false);
      assert.equal(yield* save(ours.organizationId, ours.userId), true);

      assert.equal(
        Option.isNone(
          yield* slackConfigTokenOf(ring, yield* memberDb(colleague), ours.organizationId),
        ),
        true,
      );
      assert.equal(
        Option.isNone(
          yield* slackConfigTokenOf(ring, yield* memberDb(ours.userId), theirs.organizationId),
        ),
        true,
      );
      assert.equal(
        yield* removeSlackConfigToken(yield* memberDb(colleague), ours.organizationId),
        false,
      );
      assert.equal(
        yield* removeSlackConfigToken(yield* memberDb(ours.userId), theirs.organizationId),
        false,
      );

      assert.equal(
        Option.isSome(
          yield* slackConfigTokenOf(ring, yield* memberDb(ours.userId), ours.organizationId),
        ),
        true,
      );
    }),
  );
});
