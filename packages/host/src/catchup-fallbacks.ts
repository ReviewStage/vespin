import {
  PRODUCT_EVENT,
  type ProductCatchupFallbackReason,
  type RecordProductEvent,
} from "@repo/features/analytics";
import { Context } from "effect";

export type CountCatchupFallback = (reason: ProductCatchupFallbackReason) => void;

export const CatchupFallbacks = Context.Reference<CountCatchupFallback>(
  "@repo/host/CatchupFallbacks",
  { defaultValue: () => () => undefined },
);

export function catchupFallbackCount(record: RecordProductEvent): CountCatchupFallback {
  const counted = new Set<ProductCatchupFallbackReason>();

  return (reason) => {
    if (counted.has(reason)) return;
    counted.add(reason);
    record(PRODUCT_EVENT.SYNC_CATCHUP_FALLBACK, { catchup_fallback_reason: reason });
  };
}
