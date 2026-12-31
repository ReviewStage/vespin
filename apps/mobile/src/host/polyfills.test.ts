import { createRequire } from "node:module";
import { expect, it, vi } from "vitest";

const LACKED = ["Locale", "PluralRules", "ListFormat", "Segmenter"] as const;

const DEFERRED = [...LACKED, "NumberFormat", "DateTimeFormat"] as const;

const NOON = Date.UTC(2026, 11, 28, 17);

const HOUR = 3_600_000;

it("runs no Intl polyfill until its name is read, and then formats what Hermes cannot", async () => {
  vi.stubGlobal("require", createRequire(import.meta.url));

  for (const name of LACKED) Reflect.deleteProperty(Intl, name);
  Reflect.deleteProperty(Intl.DateTimeFormat.prototype, "formatRange");

  const { dateTimesInstalledOnRead } = await import("./polyfill-date-times.js");
  dateTimesInstalledOnRead(() => "America/New_York");
  const format = await import("@repo/features/time-format");
  const words = await import("@repo/features/words");
  const numbers = await import("@repo/features/number-format");
  const { readerZone } = await import("@repo/features/date-mention");

  const unread = () =>
    DEFERRED.filter((name) => Object.getOwnPropertyDescriptor(Intl, name)?.get !== undefined);

  expect(unread()).toEqual(DEFERRED);

  expect(words.andList(["a", "b", "c"])).toBe("a, b, and c");
  expect(unread()).toEqual(["PluralRules", "Segmenter", "NumberFormat", "DateTimeFormat"]);

  expect(format.runSpanText(NOON, NOON + HOUR, NOON + HOUR)).toBe("Today, 12:00 – 1:00 PM · 1h");
  expect(readerZone()).toBe("America/New_York");
  expect(numbers.formatCompact(12_345)).toBe("12.3K");
  expect(numbers.formatUsd(3.5)).toBe("$3.50");
  expect(words.countWords(1, { one: "task", many: "tasks" })).toBe("1 task");
  expect([...new Intl.Segmenter().segment("👩‍💻!")].length).toBe(2);
  expect(unread()).toEqual([]);
});
