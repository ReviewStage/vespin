import { PRODUCT_EVENT, type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { expect, it } from "vitest";
import { memoryWarningsOver } from "./memory-warning.js";

it("keeps and counts each memory warning iOS sends, and still tells the host", () => {
  const listeners = new Set<() => void>();
  const captured: ProductEvent[] = [];
  let kept = 0;
  let told = 0;

  const stop = memoryWarningsOver(
    {
      addEventListener: (_event, listener) => {
        listeners.add(listener);

        return { remove: () => listeners.delete(listener) };
      },
    },
    {
      keep: () => {
        kept += 1;
      },
      capture: (event) => captured.push(event),
      context: () => ({ app_build: "52", uptime_seconds: 7200 }),
    },
  )(() => {
    told += 1;
  });

  const warn = () => {
    for (const listener of listeners) listener();
  };

  warn();
  warn();
  expect([kept, told]).toEqual([2, 2]);
  expect(captured).toHaveLength(2);

  for (const event of captured) {
    expect(event).toMatchObject({
      name: PRODUCT_EVENT.APP_MEMORY_WARNING,
      properties: { app_build: "52", uptime_seconds: 7200 },
    });
    expect(productEventFromWire({ ...event })).toEqual(event);
  }

  stop();
  warn();
  expect([kept, told, captured.length]).toEqual([2, 2, 2]);
});
