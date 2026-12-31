import type { AppHostRead } from "@repo/host/app-state";
import type { LiveReadSource } from "@repo/host/read-transport";
import { expect, test, vi } from "vitest";
import { followRows, readDrawn, readServed } from "./source-reads.js";

type Paths = readonly string[];

function standing(first: AppHostRead<Paths> | undefined, retried?: AppHostRead<Paths>) {
  let read = first;
  const listeners = new Set<() => void>();

  const write = (next: AppHostRead<Paths> | undefined) => {
    read = next;

    for (const heard of [...listeners]) heard();
  };

  const retry = vi.fn(async () => {
    if (retried !== undefined) write(retried);
  });

  const source: LiveReadSource<Paths> = {
    snapshot: () => read,
    subscribe: (heard) => {
      listeners.add(heard);

      return () => void listeners.delete(heard);
    },
    retry,
  };

  return { source, write, retry, listeners };
}

test("a callback's read of rows kept from an earlier launch answers the host's rows once they land, then lets its follow go", async () => {
  const { source, write, listeners } = standing({ rows: ["README.md"], kept: true });
  const answered = vi.fn<(rows: Paths) => void>();
  const reading = readServed(source).then(answered);

  for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
  expect(answered).not.toHaveBeenCalled();
  expect(listeners.size).toBeGreaterThan(0);

  write({ rows: ["README.md", "src/seats.ts"] });
  await reading;

  expect(answered).toHaveBeenCalledExactlyOnceWith(["README.md", "src/seats.ts"]);
  expect(listeners.size).toBe(0);
});

test.each([
  ["kept rows", { rows: ["README.md"], kept: true, failed: true }],
  ["no rows", { failed: true }],
] as const)("a callback's read that last failed with %s asks again", async (_, failed) => {
  const { source, retry } = standing(failed, { rows: ["src/seats.ts"] });

  await expect(readServed(source)).resolves.toEqual(["src/seats.ts"]);
  expect(retry).toHaveBeenCalledOnce();
});

test("a callback's read rejects with the host's failure when asking again fails too", async () => {
  const { source, listeners } = standing({ failed: true });

  await expect(readServed(source)).rejects.toThrow("The host could not answer a read.");
  expect(listeners.size).toBe(0);
});

test("a drawn read answers the kept rows at once, and a follow tells only the rows that move", async () => {
  const kept = ["README.md"];
  const { source, write } = standing({ rows: kept, kept: true });
  const told = vi.fn<(rows: Paths) => void>();
  const release = followRows(source, told);

  await expect(readDrawn(source)).resolves.toBe(kept);
  write({ rows: kept });
  expect(told).not.toHaveBeenCalled();

  write({ rows: ["README.md", "src/seats.ts"] });
  release();
  write({ rows: [] });
  expect(told).toHaveBeenCalledExactlyOnceWith(["README.md", "src/seats.ts"]);
});
