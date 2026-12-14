import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { Database } from "../../core/query.js";
import { slackMember } from "../../schemas/slack-installation.js";
import { getTestDB, joinWorkspace, openAccount, openWorkspace } from "../../testing/index.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  heldSlackMemberToken,
  linkSlackInstallation,
  recordSlackMemberLookup,
  removeSlackMemberToken,
  saveSlackMemberToken,
  slackMemberTokenSaved,
} from "../slack-installation-store.js";

const MEMBER_TOKEN = "member-user-token-fixture";

const SCOPES = ["chat:write", "files:write", "reactions:write"];

const ring = Result.getOrThrow(
  parseKeyRing(Redacted.make(`1:${randomBytes(32).toString("base64")}`)),
);

const openSlackWorkspace = (teamId: string) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const organizationId = yield* openWorkspace(userId);
    yield* linkSlackInstallation({ organizationId, teamId, teamName: "Team", userId });

    return { userId, organizationId, teamId };
  });

const tokenOf = (
  place: { readonly organizationId: string; readonly teamId: string },
  userId: string,
  slackUserId = "UMEMBER",
) => ({
  ...place,
  userId,
  slackUserId,
  token: Redacted.make(MEMBER_TOKEN),
  scopes: SCOPES,
});

it.layer(getTestDB())("a member's own Slack token", (it) => {
  it.effect("is sealed at rest, opened for its member, keeps their Slack id, and is removed", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0001");
      const { organizationId, userId } = ours;

      assert.equal(yield* saveSlackMemberToken(ring, tokenOf(ours, userId)), true);
      yield* recordSlackMemberLookup(organizationId, userId, "UOTHER");

      const held = yield* heldSlackMemberToken(ring, organizationId, userId);

      assert.deepEqual(
        Option.map(held, ({ token, ...rest }) => ({ ...rest, token: Redacted.value(token) })),
        Option.some({ slackUserId: "UMEMBER", scopes: SCOPES, token: MEMBER_TOKEN }),
        "a later lookup does not move the Slack id the member granted",
      );

      const stored = yield* (yield* Database)
        .select()
        .from(slackMember)
        .where(eq(slackMember.userId, userId));

      assert.equal(JSON.stringify(stored).includes(MEMBER_TOKEN), false);

      assert.equal(yield* removeSlackMemberToken(organizationId, userId), true);
      assert.equal(yield* slackMemberTokenSaved(organizationId, userId), false);
      assert.equal(Option.isNone(yield* heldSlackMemberToken(ring, organizationId, userId)), true);
    }),
  );

  it.effect("is kept only for a member of a workspace with Slack, and read only by its own", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0002");
      const theirs = yield* openSlackWorkspace("T0003");
      const colleague = yield* openAccount;
      yield* joinWorkspace(ours.organizationId, colleague);

      assert.equal(yield* saveSlackMemberToken(ring, tokenOf(theirs, ours.userId)), false);
      assert.equal(
        yield* saveSlackMemberToken(ring, tokenOf({ ...ours, teamId: "T0003" }, ours.userId)),
        false,
      );
      assert.equal(yield* saveSlackMemberToken(ring, tokenOf(ours, ours.userId)), true);

      assert.equal(yield* slackMemberTokenSaved(ours.organizationId, colleague), false);
      assert.equal(
        Option.isNone(yield* heldSlackMemberToken(ring, ours.organizationId, colleague)),
        true,
      );
      assert.equal(yield* slackMemberTokenSaved(theirs.organizationId, ours.userId), false);
    }),
  );
});
