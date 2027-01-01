import { PRODUCT_KEPT_OPENED } from "@repo/features/analytics";
import {
  type AccountDatabase,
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
  const idle: (() => void)[] = [];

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
      account: {
        chosen: async () => false,
        open: async () => {
          steps.push("account opened");

          // SAFETY: the wrapper hands the opened database back untouched, so no method of it is read.
          return {} as AccountDatabase;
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
    (work) => idle.push(work),
  );

  const settle = () => {
    steps.push("idle");

    for (const work of idle.splice(0)) work();
  };

  return { driver, steps, settle };
}

it("protects each kept store's files once, when the app is idle after its open", async () => {
  // SAFETY: the wrapper hands the opened database back untouched, so no method of it is read.
  const { driver, steps, settle } = protectedDriver(async () => ({}) as KeptCollectionsDatabase);

  await driver.collections?.open(FILE);
  await driver.account?.open(FILE);
  await driver.words?.(FILE);
  settle();

  expect(steps).toEqual([
    `began ${FILE}`,
    "collections opening",
    `told ${PRODUCT_KEPT_OPENED.OPENED}`,
    `began ${FILE}`,
    "account opened",
    `told ${PRODUCT_KEPT_OPENED.OPENED}`,
    "words opened",
    "idle",
    PLACE,
    PLACE,
    PLACE,
  ]);
});

it("tells a kept collections open that failed as failed, and still fails it", async () => {
  const refused = new Error("unable to open database file");

  const { driver, steps, settle } = protectedDriver(() => Promise.reject(refused));

  await expect(driver.collections?.open(FILE)).rejects.toBe(refused);
  settle();
  expect(steps).toEqual([
    `began ${FILE}`,
    "collections opening",
    `told ${PRODUCT_KEPT_OPENED.FAILED}`,
    "idle",
  ]);
});
