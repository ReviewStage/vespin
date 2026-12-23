import { boolean, index, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { user } from "./auth.js";
import { work } from "./domains.js";
import { task } from "./task.js";

export const taskFollower = work.table(
  "task_follower",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    machines: boolean("machines").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.taskId, table.userId] }),
    index("task_follower_user").on(table.userId),
  ],
);
