import fs from "node:fs";
import path from "node:path";
import { temporaryDirectory } from "@repo/wire/testing";
import { expect, test, vi } from "vitest";
import { CallWindowPlacement } from "./call-window-placement";

test("a drag saves one position at a time and closing waits for the last", async (t) => {
  const file = path.join(await temporaryDirectory(t), "call-window.json");
  const write = vi.spyOn(fs.promises, "writeFile");
  t.onTestFinished(() => write.mockRestore());
  const placement = new CallWindowPlacement(file);

  for (let x = 0; x <= 50; x += 1) placement.keep({ x, y: 10 });

  expect(placement.read()).toEqual({ x: 50, y: 10 });
  await placement.saved();
  expect(write).toHaveBeenCalledTimes(2);
  expect(new CallWindowPlacement(file).read()).toEqual({ x: 50, y: 10 });

  placement.keep({ x: 7, y: 8 });
  await placement.saved();
  expect(new CallWindowPlacement(file).read()).toEqual({ x: 7, y: 8 });
});

test("a position that cannot be saved still holds until the app quits", async (t) => {
  const file = path.join(await temporaryDirectory(t), "missing", "call-window.json");
  const placement = new CallWindowPlacement(file);
  placement.keep({ x: 1, y: 2 });
  await placement.saved();
  expect(placement.read()).toEqual({ x: 1, y: 2 });
  expect(new CallWindowPlacement(file).read()).toBeUndefined();
});
