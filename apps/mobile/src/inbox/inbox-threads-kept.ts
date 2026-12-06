import { PRODUCT_KEPT_STORE, type ProductKeptStore } from "@repo/features/analytics";

let threadsKept: number | undefined;

let keptStore: ProductKeptStore | undefined;

export function noteInboxThreadsKept(count: number): void {
  threadsKept = count;
}

export function inboxThreadsKept(): number | undefined {
  return threadsKept;
}

export function noteInboxKeptStore(onDisk: boolean): void {
  if (keptStore === PRODUCT_KEPT_STORE.MEMORY) return;
  keptStore = onDisk ? PRODUCT_KEPT_STORE.DISK : PRODUCT_KEPT_STORE.MEMORY;
}

export function inboxKeptStore(): ProductKeptStore | undefined {
  return keptStore;
}

export function forgetInboxKept(): void {
  threadsKept = undefined;
  keptStore = undefined;
}
