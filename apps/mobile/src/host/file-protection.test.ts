import {
  KEPT_KINDS,
  type KeptCollectionsDatabase,
  type KeptWordsDatabase,
} from "@repo/host/local-database";
import { expect, it } from "vitest";
import { keptFilesProtected } from "./file-protection.js";

const FILE = "/state/accounts/account-1/kept.sqlite";

it("protects each kept store's files before its open is asked and again once it opened", async () => {
  const steps: string[] = [];

  const driver = keptFilesProtected(
    {
      open: () => {
        throw new Error("no plain open here");
      },
      collections: {
        kept: KEPT_KINDS.EVERY,
        open: async () => {
          steps.push("collections opened");

          // SAFETY: the wrapper hands the opened database back untouched, so no method of it is read.
          return {} as KeptCollectionsDatabase;
        },
      },
      words: async () => {
        steps.push("words opened");

        // SAFETY: the wrapper hands the opened database back untouched, so no method of it is read.
        return {} as KeptWordsDatabase;
      },
    },
    (paths) => {
      steps.push(`protected ${paths.join(" ")}`);

      return paths.length;
    },
  );

  await driver.collections?.open(FILE);
  await driver.words?.(FILE);

  const place = `protected /state/accounts/account-1 ${FILE} ${FILE}-wal ${FILE}-shm`;
  expect(steps).toEqual([place, "collections opened", place, place, "words opened", place]);
});
