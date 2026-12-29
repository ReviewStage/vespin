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
}

export function mirroredStorage(
  items: readonly StoredItem[],
  written: (item: StoredItem) => void,
): MirroredStorage {
  const mirror = memoryStorage();
  const take = (item: StoredItem) => putItem(mirror, item);

  const put = (item: StoredItem) => {
    take(item);
    written(item);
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
  };
}
