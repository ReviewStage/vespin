import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { eq } from "drizzle-orm";
import { Effect, Exit } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { inboxItem } from "../../schemas/inbox.js";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "../../testing/index.js";
import { closedItem } from "../inbox-lifecycle.js";

const AT = new Date("2026-12-23T09:00:00Z");

const openedItem = Effect.gen(function* () {
  const owner = yield* openAccount;
  const organizationId = yield* openWorkspace(owner);
  const manager = yield* openManagerAgent(owner, organizationId);

  return yield* openInboxItem(owner, organizationId, null, manager.id, true);
});

it.layer(getTestDB())("an Inbox item's lifecycle", (it) => {
  it.effect(
    "refuses a settled item with no settle time, an open one with a settle time or a closer, and a status outside the set",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const itemId = yield* openedItem;

        const refused = (columns: Partial<typeof inboxItem.$inferInsert>) =>
          Effect.map(
            Effect.exit(db.update(inboxItem).set(columns).where(eq(inboxItem.id, itemId))),
            Exit.isFailure,
          );

        expect(yield* refused({ status: INBOX_STATUS.CLOSED })).toBe(true);
        expect(yield* refused({ settledAt: AT })).toBe(true);
        expect(yield* refused({ closedReason: "Overtaken on main." })).toBe(true);
        expect(
          yield* Effect.map(
            Effect.exit(
              db.execute(
                `update inbox_item set status = 'done', settled_at = now() where id = '${itemId}'`,
              ),
            ),
            Exit.isFailure,
          ),
        ).toBe(true);
        expect(yield* refused(closedItem({ reason: "Overtaken on main.", at: AT }))).toBe(false);
      }),
  );

  it.effect("keeps a teammate's item closed once the member who closed it is deleted", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const itemId = yield* openedItem;
      const teammate = yield* openAccount;

      yield* db
        .update(inboxItem)
        .set(closedItem({ by: teammate, key: randomUUID(), at: AT }))
        .where(eq(inboxItem.id, itemId));
      yield* db.delete(user).where(eq(user.id, teammate));

      const [row] = yield* db
        .select({ status: inboxItem.status, closedBy: inboxItem.closedBy })
        .from(inboxItem)
        .where(eq(inboxItem.id, itemId));

      expect(row).toEqual({ status: INBOX_STATUS.CLOSED, closedBy: null });
    }),
  );
});
