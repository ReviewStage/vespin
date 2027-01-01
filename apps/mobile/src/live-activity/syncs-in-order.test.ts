import { expect, it, vi } from "vitest";
import { syncsInOrder } from "./syncs-in-order.js";

it("starts a sync only once the one before it ended, even where that one failed", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const first = Promise.withResolvers<void>();
  const started: string[] = [];

  const sync = syncsInOrder((content) => {
    started.push(content);

    return content === "first" ? first.promise : Promise.resolve();
  });

  sync("first");
  sync("second");
  await vi.waitFor(() => expect(started).toEqual(["first"]));
  await new Promise((resolve) => setTimeout(resolve));
  expect(started).toEqual(["first"]);

  first.reject(new Error("refused"));
  await vi.waitFor(() => expect(started).toEqual(["first", "second"]));
  expect(logged).toHaveBeenCalledOnce();
  logged.mockRestore();
});
