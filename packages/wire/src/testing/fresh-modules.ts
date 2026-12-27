import { afterAll, vi } from "vitest";

afterAll(async () => {
  await vi.dynamicImportSettled();
  vi.resetModules();
});
