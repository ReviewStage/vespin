import { FILES_KEY, memoryStorage } from "../web-store/local-storage-file-system.js";
import { KEPT_MEMORY_KEYS } from "../web-store/web-kept-collections.js";

export type StoredItem = readonly [key: string, value: string | null];

const HOST_KEYS = [FILES_KEY, ...KEPT_MEMORY_KEYS];

export function hostItemsIn(storage: Storage): readonly StoredItem[] {
  return HOST_KEYS.map((key) => [key, storage.getItem(key)]);
}

export function putItem(storage: Storage, [key, value]: StoredItem): void {
  if (value === null) storage.removeItem(key);
  else storage.setItem(key, value);
}

interface MirroredStorage {
  readonly storage: Storage;
  readonly take: (item: StoredItem) => void;
  readonly landed: () => Promise<void>;
}

export function mirroredStorage(
  items: readonly StoredItem[],
  written: (item: StoredItem) => Promise<void>,
): MirroredStorage {
  const mirror = memoryStorage();
  const take = (item: StoredItem) => putItem(mirror, item);

  let landing = Promise.resolve();

  const put = (item: StoredItem) => {
    const [key, value] = item;
    const before = mirror.getItem(key);
    take(item);
    landing = written(item).catch((cause: unknown) => {
      if (mirror.getItem(key) === value) take([key, before]);
      throw cause;
    });
    landing.catch(() => undefined);
  };

  for (const item of items) take(item);

  return {
    storage: {
      get length() {
        return mirror.length;
      },
      clear: () => {
        for (const key of HOST_KEYS) put([key, null]);
      },
      getItem: mirror.getItem,
      key: mirror.key,
      removeItem: (key) => put([key, null]),
      setItem: (key, value) => put([key, value]),
    },
    take,
    landed: () => landing,
  };
}
