import { expect, it } from "vitest";
import { SYNC_TABLES } from "../tables.js";

const SECRET_COLUMN = /(?:^|_)sealed_|_(?:hash|token)$/u;

it("no synced table watches a sealed, hashed, or token column", () => {
  const watched = SYNC_TABLES.flatMap((table) =>
    table.watched
      .filter((column) => SECRET_COLUMN.test(column))
      .map((column) => `${table.name}.${column}`),
  );

  expect(watched, "name each column in its table's ignore in src/sync/tables.ts").toEqual([]);
});
