import { expect, it } from "vitest";
import type { DroppedPictures } from "./interactions.js";
import { takeDropped } from "./take-dropped.js";

function pastedInto(take: (pictures: DroppedPictures) => Promise<void>) {
  const pasted = Promise.withResolvers<DroppedPictures>();
  let reads = 0;

  const taken = takeDropped(
    pasted.promise,
    (change) => {
      reads = change(reads);
    },
    take,
  );

  return { ...pasted, taken, reading: () => reads > 0 };
}

it("counts a pasted picture as reading from the paste until it is taken", async () => {
  const stored = Promise.withResolvers<void>();
  const paste = pastedInto(() => stored.promise);

  expect(paste.reading()).toBe(true);
  paste.resolve({ uris: ["file:///tmp/pasted.png"], unreadable: 0 });
  await Promise.resolve();
  expect(paste.reading()).toBe(true);
  stored.resolve();
  await paste.taken;
  expect(paste.reading()).toBe(false);
});

it("stops counting a pasted picture as reading once its paste fails", async () => {
  const paste = pastedInto(() => Promise.resolve());

  paste.reject(new Error("The field is gone."));
  await expect(paste.taken).rejects.toThrow("The field is gone.");
  expect(paste.reading()).toBe(false);
});
