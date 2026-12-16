import { expect, it } from "@effect/vitest";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../core/query.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { task } from "../schemas/task.js";
import { searchDocument, searchTrigram, taskSearchDocument } from "../search-expressions.js";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  planOf,
  startTask,
} from "../testing/index.js";

const matches = (document: SQL, query: string) =>
  sql`${document} @@ websearch_to_tsquery('english', ${query})`;

const resembles = (text: SQL, query: string) => sql`${query} <% ${text}`;

it.layer(getTestDB())("the message search expressions", (it) => {
  it.effect("find a task by its words' stems and a typo, through its indexes", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const created = yield* startTask(owner, { name: "Stabilize the preview pipeline" });

      yield* db
        .update(task)
        .set({ description: "The deploy job is flaky when two previews start at once." })
        .where(eq(task.id, created.id));

      const conditions = {
        task_search: matches(taskSearchDocument(task), "deploying previews"),
        task_name_search_trigram: resembles(searchTrigram(task.name), "pipelin"),
        task_description_search_trigram: resembles(searchTrigram(task.description), "previws"),
      };

      for (const [index, condition] of Object.entries(conditions)) {
        const found = db.select({ id: task.id }).from(task);

        expect(yield* found.where(and(eq(task.id, created.id), condition))).toEqual([
          { id: created.id },
        ]);
        expect(yield* planOf(found.where(condition).toSQL().sql)).toMatch(
          new RegExp(`\\b${index}\\b`),
        );
      }

      expect(
        yield* db
          .select({ id: task.id })
          .from(task)
          .where(and(eq(task.id, created.id), matches(taskSearchDocument(task), "rollback"))),
      ).toEqual([]);
    }),
  );

  it.effect("find an Inbox item and its message by stems and a typo, through their indexes", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, false);

      yield* db
        .update(inboxItem)
        .set({ title: "Pin the runner image" })
        .where(eq(inboxItem.id, itemId));

      yield* db
        .update(inboxMessage)
        .set({ text: "Retrying the deployment passed on the second attempt." })
        .where(eq(inboxMessage.itemId, itemId));

      const items = {
        inbox_item_search: matches(searchDocument(inboxItem.title), "runners"),
        inbox_item_search_trigram: resembles(searchTrigram(inboxItem.title), "runer"),
      };

      for (const [index, condition] of Object.entries(items)) {
        const found = db.select({ id: inboxItem.id }).from(inboxItem);

        expect(yield* found.where(and(eq(inboxItem.id, itemId), condition))).toEqual([
          { id: itemId },
        ]);
        expect(yield* planOf(found.where(condition).toSQL().sql)).toMatch(
          new RegExp(`\\b${index}\\b`),
        );
      }

      const messages = {
        inbox_message_search: matches(searchDocument(inboxMessage.text), "retry deployments"),
        inbox_message_search_trigram: resembles(searchTrigram(inboxMessage.text), "deploymnet"),
      };

      for (const [index, condition] of Object.entries(messages)) {
        const found = db.select({ itemId: inboxMessage.itemId }).from(inboxMessage);

        expect(yield* found.where(and(eq(inboxMessage.itemId, itemId), condition))).toEqual([
          { itemId },
        ]);
        expect(yield* planOf(found.where(condition).toSQL().sql)).toMatch(
          new RegExp(`\\b${index}\\b`),
        );
      }

      expect(
        yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(
            and(
              eq(inboxMessage.itemId, itemId),
              matches(searchDocument(inboxMessage.text), "rollback"),
            ),
          ),
      ).toEqual([]);
    }),
  );
});
