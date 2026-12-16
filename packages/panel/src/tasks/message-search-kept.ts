import { MESSAGE_SEARCH_SORT, type MessageSearchSort } from "@repo/features/message-search-query";
import type { VirtualRowMeasurements } from "@repo/ui/virtual-rows";

export interface MessageSearchKept {
  readonly typed: string;
  readonly sort: MessageSearchSort;
  readonly top: number;
  readonly measurements: VirtualRowMeasurements | undefined;
}

export const NO_MESSAGE_SEARCH_KEPT: MessageSearchKept = {
  typed: "",
  sort: MESSAGE_SEARCH_SORT.BEST,
  top: 0,
  measurements: undefined,
};

export function keptForOpening(kept: MessageSearchKept, typed: string): MessageSearchKept {
  return typed.trim() === kept.typed.trim()
    ? kept
    : { ...kept, typed, top: 0, measurements: undefined };
}

export function keptForTyping(kept: MessageSearchKept, typed: string): MessageSearchKept {
  return typed === kept.typed ? kept : { ...kept, typed, top: 0, measurements: undefined };
}

export function keptForSort(kept: MessageSearchKept, sort: MessageSearchSort): MessageSearchKept {
  return sort === kept.sort ? kept : { ...kept, sort, top: 0, measurements: undefined };
}
