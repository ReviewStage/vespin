import { PRODUCT_EVENT, type ProductEvent, productEventFromWire } from "@repo/features/analytics";
import { expect, it } from "vitest";
import { memoryWarningsOver } from "./memory-warning.js";

it("tells the host of each memory warning iOS sends before keeping and counting it", () => {
  const listeners = new Set<() => void>();
  const captured: ProductEvent[] = [];
  const heard: string[] = [];

  const stop = memoryWarningsOver(
    {
      addEventListener: (_event, listener) => {
        listeners.add(listener);

        return { remove: () => listeners.delete(listener) };
      },
    },
    {
      keep: () => heard.push("kept"),
      capture: (event) => captured.push(event),
      context: () => ({ app_build: "52", uptime_seconds: 7200 }),
    },
  )(() => heard.push("told"));

  const warn = () => {
    for (const listener of listeners) listener();
  };

  warn();
  warn();
  expect(heard).toEqual(["told", "kept", "told", "kept"]);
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
  expect([heard.length, captured.length]).toEqual([4, 2]);
});
