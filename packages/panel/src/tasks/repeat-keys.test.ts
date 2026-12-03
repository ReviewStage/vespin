import { expect, it } from "vitest";
import { repeatKeys } from "./repeat-keys.js";

it("keys a row by its words, so a row before it going leaves its key alone, and tells rows sharing words apart", () => {
  const checks = [
    { app: "GitHub Actions", name: "build" },
    { app: "Vercel", name: "build" },
    { app: "Vercel", name: "build" },
  ];

  const keyOf = (check: { app: string; name: string }) => [check.app, check.name];
  const whole = repeatKeys(checks, keyOf);
  const without = repeatKeys(checks.slice(1), keyOf);

  expect(new Set(whole).size).toBe(3);
  expect(without).toEqual(whole.slice(1));
});
