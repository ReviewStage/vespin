import {
  PRODUCT_EVENT,
  type ProductRowKind,
  productSessionCountBucket,
  type RecordProductEvent,
} from "@repo/features/analytics";

export function droppedRowsCount(
  record: RecordProductEvent,
): (kind: ProductRowKind, count: number) => void {
  const counted = new Set<ProductRowKind>();

  return (kind, count) => {
    if (count <= 0 || counted.has(kind)) return;
    counted.add(kind);
    record(PRODUCT_EVENT.ROWS_DROPPED, {
      row_kind: kind,
      dropped: productSessionCountBucket(count),
    });
  };
}
