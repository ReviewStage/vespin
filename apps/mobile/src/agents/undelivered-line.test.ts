import { expect, test } from "vitest";
import { undeliveredLine } from "./undelivered-line.js";

test("an undelivered line offers its actions only while the composer stands", () => {
  const ran: string[] = [];

  const line = {
    lineId: "line-1",
    why: "Offline",
    whole: true,
    acts: {
      current: {
        retry: (id: string) => ran.push(`retry ${id}`),
        edit: (id: string) => ran.push(`edit ${id}`),
        drop: (id: string) => ran.push(`drop ${id}`),
      },
    },
  };

  expect(undeliveredLine({ ...line, composerStands: false })).toEqual({
    why: "Offline",
    newThread: false,
  });

  const standing = undeliveredLine({ ...line, composerStands: true });
  standing.onRetry?.();
  standing.onEdit?.();
  standing.onDelete?.();
  expect(ran).toEqual(["retry line-1", "edit line-1", "drop line-1"]);
});
