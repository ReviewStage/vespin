import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { MAC_APP_ICON_STANDING } from "../../schemas/mac-app-icon.js";
import { getTestDB } from "../../testing/index.js";
import {
  keepMacAppIcon,
  keepMacAppIconUnlessMoved,
  readMacAppIcon,
} from "../mac-app-icon-store.js";

/**
 * An app's icon as the account's own Macs last answered for it, over a real
 * dialect: a keep is read back by the caller's own account alone, a later
 * answer replaces it, and the rows leave with the account. Synthetic
 * accounts and icons throughout.
 */

const SAFARI = "com.apple.Safari";

const ICON = "iVBORw0KGgo=";

const openAccounts = Effect.gen(function* () {
  const db = yield* Database;
  const [owner, other] = [`user-${randomUUID()}`, `user-${randomUUID()}`];

  for (const id of [owner, other]) {
    yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });
  }

  return { owner, other };
});

/** What a read answers, without the instant it was kept at. */
function standingOf(read: Option.Option<{ readonly standing: string }>) {
  return Option.map(read, (kept) => ({
    standing: kept.standing,
    iconPng: "iconPng" in kept ? kept.iconPng : undefined,
  }));
}

it.layer(getTestDB())("the account's Mac app icons", (it) => {
  it.effect(
    "a keep is the caller's own account's alone, a later answer replaces it, and it leaves with the account",
    () =>
      Effect.gen(function* () {
        const { owner, other } = yield* openAccounts;

        yield* keepMacAppIcon(owner, SAFARI, {
          standing: MAC_APP_ICON_STANDING.DRAWN,
          iconPng: ICON,
        });

        assert.deepEqual(
          standingOf(yield* readMacAppIcon(owner, SAFARI)),
          Option.some({ standing: MAC_APP_ICON_STANDING.DRAWN, iconPng: ICON }),
        );
        assert.ok(Option.isNone(yield* readMacAppIcon(other, SAFARI)));

        yield* keepMacAppIcon(owner, SAFARI, { standing: MAC_APP_ICON_STANDING.MISSING });

        assert.deepEqual(
          standingOf(yield* readMacAppIcon(owner, SAFARI)),
          Option.some({ standing: MAC_APP_ICON_STANDING.MISSING, iconPng: undefined }),
        );

        const db = yield* Database;
        yield* db.delete(user).where(eq(user.id, owner));
        assert.ok(Option.isNone(yield* readMacAppIcon(owner, SAFARI)));
      }),
  );

  // Note that the regression this catches is a read whose Mac never answered undoing the icon another read's Mac answered meanwhile.
  it.effect(
    "a read's own word is kept only over the row it found, never over an answer kept since",
    () =>
      Effect.gen(function* () {
        const { owner } = yield* openAccounts;
        // The icon is kept an hour after a read that found the row kept at the epoch.
        yield* TestClock.adjust("1 hour");

        yield* keepMacAppIcon(owner, SAFARI, {
          standing: MAC_APP_ICON_STANDING.DRAWN,
          iconPng: ICON,
        });

        // A read that found nothing, and one that found an older row, both leave the icon kept since.
        yield* keepMacAppIconUnlessMoved(
          owner,
          SAFARI,
          { standing: MAC_APP_ICON_STANDING.UNHEARD },
          undefined,
        );
        yield* keepMacAppIconUnlessMoved(
          owner,
          SAFARI,
          { standing: MAC_APP_ICON_STANDING.UNHEARD },
          new Date(0),
        );

        assert.deepEqual(
          standingOf(yield* readMacAppIcon(owner, SAFARI)),
          Option.some({ standing: MAC_APP_ICON_STANDING.DRAWN, iconPng: ICON }),
        );

        // A read that found the row as it stands keeps its word over it.
        const found = Option.getOrThrow(yield* readMacAppIcon(owner, SAFARI)).readAt;
        yield* keepMacAppIconUnlessMoved(
          owner,
          SAFARI,
          { standing: MAC_APP_ICON_STANDING.UNHEARD },
          found,
        );

        assert.deepEqual(
          standingOf(yield* readMacAppIcon(owner, SAFARI)),
          Option.some({ standing: MAC_APP_ICON_STANDING.UNHEARD, iconPng: undefined }),
        );
      }),
  );
});
