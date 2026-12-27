import { expect, it } from "vitest";
import { cameraRefusal } from "./camera-refusal.js";

it("refuses the camera on a device without one, even with permission granted", async () => {
  const refusal = await cameraRefusal(
    async () => false,
    async () => ({ granted: true }),
  );

  expect(refusal).toBe("No camera is available on this device.");
});
