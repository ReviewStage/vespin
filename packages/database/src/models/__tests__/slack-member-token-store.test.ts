import { randomBytes } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option, Redacted, Result } from "effect";
import { Database } from "../../core/query.js";
import { slackMember } from "../../schemas/slack-installation.js";
import { getTestDB, joinWorkspace, openAccount, openWorkspace } from "../../testing/index.js";
import { parseKeyRing } from "../provider-key-seal.js";
import {
  heldSlackMemberToken,
  linkSlackInstallation,
  lockSlackMemberAs,
  recordSlackMemberLookup,
  removeSlackMemberToken,
  saveSlackMemberToken,
  slackMemberTokenSaved,
} from "../slack-installation-store.js";

const MEMBER_TOKEN = "member-user-token-fixture";

const SCOPES = ["chat:write", "reactions:write"];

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

const grantOf = (organizationId: string, userId: string) =>
  Effect.map(
    heldSlackMemberToken(ring, organizationId, userId),
    (held) => Option.getOrThrow(held).grant,
  );

it.layer(getTestDB())("a member's own Slack token", (it) => {
  it.effect("is sealed at rest, opened for its member, keeps their Slack id, and is removed", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0001");
      const { organizationId, userId } = ours;

      expect(yield* saveSlackMemberToken(ring, tokenOf(ours, userId))).toBe(true);
      yield* recordSlackMemberLookup(organizationId, userId, "UOTHER");

      const held = yield* heldSlackMemberToken(ring, organizationId, userId);

      expect(
        Option.map(held, ({ token, slackUserId, scopes }) => ({
          slackUserId,
          scopes,
          token: Redacted.value(token),
        })),
      ).toEqual(Option.some({ slackUserId: "UMEMBER", scopes: SCOPES, token: MEMBER_TOKEN }));

      const stored = yield* (yield* Database)
        .select()
        .from(slackMember)
        .where(eq(slackMember.userId, userId));

      expect(JSON.stringify(stored)).not.toContain(MEMBER_TOKEN);

      const replaced = yield* grantOf(organizationId, userId);
      expect(yield* saveSlackMemberToken(ring, tokenOf(ours, userId))).toBe(true);

      expect(yield* removeSlackMemberToken(organizationId, userId, replaced)).toBe(false);
      expect(yield* slackMemberTokenSaved(organizationId, userId)).toBe(true);

      const current = yield* grantOf(organizationId, userId);
      expect(yield* removeSlackMemberToken(organizationId, userId, current)).toBe(true);
      expect(yield* slackMemberTokenSaved(organizationId, userId)).toBe(false);
      expect(Option.isNone(yield* heldSlackMemberToken(ring, organizationId, userId))).toBe(true);
    }),
  );

  it.effect("is kept only for a member of a workspace with Slack, and read only by its own", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0002");
      const theirs = yield* openSlackWorkspace("T0003");
      const colleague = yield* openAccount;
      yield* joinWorkspace(ours.organizationId, colleague);

      expect(yield* saveSlackMemberToken(ring, tokenOf(theirs, ours.userId))).toBe(false);

      expect(
        yield* saveSlackMemberToken(ring, tokenOf({ ...ours, teamId: "T0003" }, ours.userId)),
      ).toBe(false);

      expect(yield* saveSlackMemberToken(ring, tokenOf(ours, ours.userId))).toBe(true);

      expect(yield* slackMemberTokenSaved(ours.organizationId, colleague)).toBe(false);
      expect(Option.isNone(yield* heldSlackMemberToken(ring, ours.organizationId, colleague))).toBe(
        true,
      );
      expect(yield* slackMemberTokenSaved(theirs.organizationId, ours.userId)).toBe(false);
    }),
  );

  it.effect("is refused for a Slack account another member of the workspace already holds", () =>
    Effect.gen(function* () {
      const ours = yield* openSlackWorkspace("T0004");
      const colleague = yield* openAccount;
      yield* joinWorkspace(ours.organizationId, colleague);
      yield* recordSlackMemberLookup(ours.organizationId, colleague, "UCOLLEAGUE");

      expect(yield* saveSlackMemberToken(ring, tokenOf(ours, ours.userId, "UCOLLEAGUE"))).toBe(
        false,
      );
      expect(yield* slackMemberTokenSaved(ours.organizationId, ours.userId)).toBe(false);
      expect(yield* lockSlackMemberAs(ours.organizationId, ours.userId, "UCOLLEAGUE")).toBe(false);
      expect(yield* lockSlackMemberAs(ours.organizationId, colleague, "UCOLLEAGUE")).toBe(true);
      expect(yield* saveSlackMemberToken(ring, tokenOf(ours, colleague, "UCOLLEAGUE"))).toBe(true);
    }),
  );
});
