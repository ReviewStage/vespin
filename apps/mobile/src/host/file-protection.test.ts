import { PRODUCT_KEPT_OPENED } from "@repo/features/analytics";
import {
  KEPT_KINDS,
  type KeptCollectionsDatabase,
  type KeptWordsDatabase,
} from "@repo/host/local-database";
import { expect, it } from "vitest";
import { keptFilesProtected } from "./file-protection.js";

const FILE = "/state/accounts/account-1/kept.sqlite";

const PLACE = `protected /state/accounts/account-1 ${FILE} ${FILE}-wal ${FILE}-shm`;

function protectedDriver(collectionsOpen: () => Promise<KeptCollectionsDatabase>) {
  const steps: string[] = [];

  const driver = keptFilesProtected(
    {
      open: () => {
        throw new Error("no plain open here");
      },
      collections: {
        kept: KEPT_KINDS.EVERY,
        open: async () => {
          steps.push("collections opening");

          return collectionsOpen();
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
    (file) => {
      steps.push(`began ${file}`);

      return (opened) => steps.push(`told ${opened}`);
    },
  );

  return { driver, steps };
}

it("protects each kept store's files before its open is asked and again once it opened", async () => {
  // SAFETY: the wrapper hands the opened database back untouched, so no method of it is read.
  const { driver, steps } = protectedDriver(async () => ({}) as KeptCollectionsDatabase);

  await driver.collections?.open(FILE);
  await driver.words?.(FILE);

  expect(steps).toEqual([
    `began ${FILE}`,
    PLACE,
    "collections opening",
    PLACE,
    `told ${PRODUCT_KEPT_OPENED.OPENED}`,
    PLACE,
    "words opened",
    PLACE,
  ]);
});

it("tells a kept collections open that failed as failed, and still fails it", async () => {
  const refused = new Error("unable to open database file");

  const { driver, steps } = protectedDriver(() => Promise.reject(refused));

  await expect(driver.collections?.open(FILE)).rejects.toBe(refused);
  expect(steps).toEqual([
    `began ${FILE}`,
    PLACE,
    "collections opening",
    `told ${PRODUCT_KEPT_OPENED.FAILED}`,
  ]);
});
