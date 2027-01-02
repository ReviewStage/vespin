import { PRODUCT_KEPT_OPENED, type ProductKeptOpened } from "@repo/features/analytics";
import type { LocalDatabaseDriverSeam } from "@repo/host/local-database";
import { KEPT_FILE_SUFFIX } from "./kept-files.js";

type ProtectUntilFirstUnlock = (paths: readonly string[]) => number;

type WhenIdle = (work: () => void) => void;

type KeptOpenTold = (file: string) => (opened: ProductKeptOpened) => void;

function placeOf(file: string): readonly string[] {
  const folder = file.slice(0, file.lastIndexOf("/"));

  return [folder, ...Object.values(KEPT_FILE_SUFFIX).map((suffix) => `${file}${suffix}`)];
}

export function keptFilesProtected(
  driver: LocalDatabaseDriverSeam,
  protect: ProtectUntilFirstUnlock,
  told: KeptOpenTold,
  whenIdle: WhenIdle,
): LocalDatabaseDriverSeam {
  const opened = async <Opened>(file: string, opening: () => Promise<Opened>) => {
    const database = await opening();
    whenIdle(() => protect(placeOf(file)));

    return database;
  };

  const keptOpened = async <Opened>(file: string, opening: () => Promise<Opened>) => {
    const settled = told(file);

    try {
      const database = await opened(file, opening);
      settled(PRODUCT_KEPT_OPENED.OPENED);

      return database;
    } catch (cause) {
      settled(PRODUCT_KEPT_OPENED.FAILED);
      throw cause;
    }
  };

  const { collections, words, account } = driver;

  return {
    ...driver,
    ...(collections === undefined
      ? undefined
      : {
          collections: {
            ...collections,
            open: (file) => keptOpened(file, () => collections.open(file)),
          },
        }),
    ...(account === undefined
      ? undefined
      : { account: { ...account, open: (file) => keptOpened(file, () => account.open(file)) } }),
    ...(words === undefined ? undefined : { words: (file) => opened(file, () => words(file)) }),
  };
}
